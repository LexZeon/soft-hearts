import type { ForgetAround } from '../../foundation/keyed-part';
import { createHash } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { makeFolder } from '../../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { KeptFields, splitUnknownFields, type KnownFields } from '../../foundation/unknown-fields';
import {
  RELATIONSHIP_LIMITS, cleanNickname, emptyRelationship, isDateKey, type ObjectNote, type RelationshipData,
} from '../../../shared/memory/relationship';
import { cleanHerNicknames } from '../../../shared/memory/nickname-table';
import { readRenamed } from './name-news';
import { NOTE_LIMITS, NOTE_PAGE_MAX, cleanNoteText } from '../../../shared/cards';

const MAX_FILE_BYTES = 400_000;
/**
 * What this version knows in a relationship file (docs/claude/2026-11-04-keep-unknown-fields.md). Anything else a newer
 * version wrote is kept aside and written back with the next change, never read; before, such a file was refused and the
 * character worked from an empty relationship (as if they had just met) until a newer version ran again. `today` is one
 * whole value: it starts over every day, so a newer version's part of it must not move on to another day.
 */
const RELATIONSHIP_KNOWN_FIELDS: KnownFields = { version: true, metDate: true, days: true, qualityDays: true, today: true,
  backfilled: true, nickname: true, herNickname: true, herNicknames: true, nicknameAsked: true, milestones: true, cardMilestone: true, objectNotes: true, renamed: true, heard: true, sawScreen: true };

/** A file name for any character id: the id itself when it is a plain token, a hash of it otherwise. */
export function relationshipFileName(characterId: string): string {
  if (typeof characterId !== 'string' || !characterId || characterId.length > 256 || characterId.includes('\0')) throw Error('角色编号不正确。');
  return (/^[A-Za-z0-9_-]{1,64}$/.test(characterId) ? characterId : createHash('sha256').update(characterId).digest('hex')) + '.json';
}

function dates(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit) throw Error('关系数据格式不正确。');
  const out: string[] = [];
  for (const item of value) {
    if (!isDateKey(item)) throw Error('关系数据格式不正确。');
    if (!out.includes(item)) out.push(item);
  }
  return out.sort();
}

/** I-208: her margin notes as stored: each one's words are already clean (a hand-edited file cannot put a line break or a marker bracket into her prompt); the rest is left out. */
export function readObjectNotes(value: unknown): ObjectNote[] {
  if (!Array.isArray(value)) return [];
  const out: ObjectNote[] = [], ids = new Set<string>();
  for (const item of value.slice(0, NOTE_LIMITS.stored)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const note = item as Record<string, unknown>;
    const page = note.page === null ? null : typeof note.page === 'number' && Number.isInteger(note.page) && note.page >= 1 && note.page <= NOTE_PAGE_MAX ? note.page : undefined;
    if (typeof note.id !== 'string' || !/^[\w-]{1,64}$/u.test(note.id) || ids.has(note.id) || !isDateKey(note.date) || page === undefined || typeof note.text !== 'string' || cleanNoteText(note.text) !== note.text || !note.text) continue;
    if (note.own !== undefined && (note.own !== true || page === null)) continue;
    ids.add(note.id); out.push({ id: note.id, date: note.date, page, text: note.text, ...(note.own === true ? { own: true as const } : {}) });
  }
  return out;
}

/** Throws on anything this file must not contain; the caller then leaves the file alone. */
export function validateRelationship(value: unknown): RelationshipData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('关系数据格式不正确。');
  const input = value as Record<string, unknown>;
  const keys = ['version', 'metDate', 'days', 'qualityDays', 'today', 'backfilled', 'nickname', 'herNickname', 'herNicknames', 'nicknameAsked', 'milestones', 'cardMilestone', 'objectNotes', 'renamed', 'heard', 'sawScreen'];
  if (input.version !== 1 || Object.keys(input).some(key => !keys.includes(key)) || !isDateKey(input.metDate)) throw Error('关系数据格式不正确。');
  const today = input.today as Record<string, unknown> | undefined;
  if (!today || typeof today !== 'object' || !isDateKey(today.date) || !Number.isSafeInteger(today.rounds) || (today.rounds as number) < 0
    || typeof today.touched !== 'boolean') throw Error('关系数据格式不正确。');
  const nickname = input.nickname === null || input.nickname === undefined ? null : cleanNickname(input.nickname);
  if (input.nickname !== null && input.nickname !== undefined && nickname === null) throw Error('关系数据格式不正确。');
  // Absent in files written before the user could give her a nickname.
  const herNickname = input.herNickname === null || input.herNickname === undefined ? null : cleanNickname(input.herNickname);
  if (input.herNickname !== null && input.herNickname !== undefined && herNickname === null) throw Error('关系数据格式不正确。');
  // Unbound v1 step 3: the nickname table (absent in older files).
  const herNicknames = input.herNicknames === undefined ? undefined : cleanHerNicknames(input.herNicknames);
  if (herNicknames === null) throw Error('关系数据格式不正确。');
  if (typeof input.nicknameAsked !== 'boolean') throw Error('关系数据格式不正确。');
  const backfilled = input.backfilled, milestones = input.milestones;
  if (!Array.isArray(backfilled) || backfilled.length > RELATIONSHIP_LIMITS.backfilledScopes || !backfilled.every(item => typeof item === 'string' && item.length <= 128)
    || !Array.isArray(milestones) || milestones.length > RELATIONSHIP_LIMITS.milestones || !milestones.every(item => typeof item === 'string' && item.length <= 64))
    throw Error('关系数据格式不正确。');
  const cardMilestone = input.cardMilestone as Record<string, unknown> | undefined; // I-207: absent = not yet
  if (cardMilestone !== undefined && (!cardMilestone || typeof cardMilestone !== 'object' || Array.isArray(cardMilestone) || Object.keys(cardMilestone).some(key => key !== 'date') || !isDateKey(cardMilestone.date)))
    throw Error('关系数据格式不正确。');
  const renamed = readRenamed(input.renamed); // I-303: tolerant too
  const objectNotes = readObjectNotes(input.objectNotes); // I-208: tolerant (a damaged note is left out; it never refuses the whole file)
  return {
    version: 1, metDate: input.metDate, days: dates(input.days, RELATIONSHIP_LIMITS.days), qualityDays: dates(input.qualityDays, RELATIONSHIP_LIMITS.days),
    today: { date: today.date as string, rounds: today.rounds as number, touched: today.touched as boolean },
    backfilled: [...backfilled] as string[], nickname, herNickname, ...(herNicknames ? { herNicknames } : {}), nicknameAsked: input.nicknameAsked, milestones: [...milestones] as string[],
    ...(cardMilestone ? { cardMilestone: { date: cardMilestone.date as string } } : {}),
    ...(objectNotes.length ? { objectNotes } : {}), ...(renamed ? { renamed } : {}), ...(input.heard === true ? { heard: true as const } : {}),
    ...(typeof input.sawScreen === 'number' && Number.isFinite(input.sawScreen) && input.sawScreen > 0 ? { sawScreen: input.sawScreen } : {}),
  };
}

/** A change that had to reach the disk and did not; nothing was changed. */
export class RelationshipNotSaved extends Error {}
export class RelationshipUnreadable extends RelationshipNotSaved {}

/**
 * One small file per character (`<profile>/relationship/<id>.json`): how long they have known each
 * other. Per character on purpose, so a different chat model never starts it over; it is not part of
 * the exported character card. A file it cannot read is left untouched and the character simply
 * works from memory until the next start.
 */
export class RelationshipStore {
  private readonly cache = new Map<string, RelationshipData>();
  private readonly readOnly = new Set<string>();
  /** Per character: the unknown fields of its file (unknown-fields.ts). */
  private readonly kept = new Map<string, KeptFields>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly directory: string;
  constructor(profileDirectory: string, private readonly options: { write?: AtomicFileWriter; today(): string; log?: (line: string) => void }) {
    this.directory = path.join(profileDirectory, 'relationship');
  }

  private file(characterId: string): string { return path.join(this.directory, relationshipFileName(characterId)); }

  /** The cached data, or null before `load` (or `update`) has run for this character. */
  peek(characterId: string): RelationshipData | null {
    const data = this.cache.get(characterId);
    return data ? structuredClone(data) : null;
  }

  /** Reads the file once; a missing file starts empty (today is the day they met), a broken one is left alone. */
  load(characterId: string): Promise<RelationshipData> {
    return this.serialize(async () => this.read(characterId));
  }

  /**
   * Applies a pure change, caches it, and writes the file. Resolves to the new data. `must`: 'write' (the user deletes something: when the file cannot be
   * written nothing changes and it throws), 'file' (something comes back from the bin: also when this file is one we do not touch, so it could never be kept).
   */
  update(characterId: string, change: (data: RelationshipData) => RelationshipData, must?: 'write' | 'file'): Promise<RelationshipData> {
    return this.serialize(async () => {
      const before = await this.read(characterId);
      if (must === 'file' && this.readOnly.has(characterId)) throw new RelationshipUnreadable('the file does not read and is left alone');
      const after = change(structuredClone(before));
      this.cache.set(characterId, after);
      if ((must || JSON.stringify(after) !== JSON.stringify(before)) && !this.readOnly.has(characterId)) {
        try {
          await makeFolder(this.directory);
          const stored = (this.kept.get(characterId) ?? KeptFields.none).writeInto(after);
          await (this.options.write ?? atomicWriteFile)(this.file(characterId), JSON.stringify(stored, null, 2));
        } catch (cause) {
          if (must) { this.cache.set(characterId, before); throw new RelationshipNotSaved('not written', { cause }); }
          /* Counting goes on from memory; the next change tries the file again. */
        }
      }
      return structuredClone(after);
    });
  }

  private async read(characterId: string): Promise<RelationshipData> {
    const cached = this.cache.get(characterId);
    if (cached) return structuredClone(cached);
    let data: RelationshipData;
    const file = this.file(characterId);
    try {
      if ((await stat(file)).size > MAX_FILE_BYTES) throw Error('too large');
      const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
      const split = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? splitUnknownFields(raw as Record<string, unknown>, RELATIONSHIP_KNOWN_FIELDS,
          { label: `relationship/${path.basename(file)}`, ...(this.options.log ? { log: this.options.log } : {}) })
        : null;
      data = validateRelationship(split ? split.known : raw);
      if (split && !split.kept.empty) this.kept.set(characterId, split.kept);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.readOnly.add(characterId);
      data = emptyRelationship(this.options.today());
    }
    this.cache.set(characterId, data);
    return structuredClone(data);
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => {});
    return result;
  }

  /** C2 删除角色时"同时删除她的记忆": this character's file (days, nickname, milestones) goes. */
  forget(characterId: string, around?: ForgetAround): Promise<void> {
    const drop = () => { this.cache.delete(characterId); this.readOnly.delete(characterId); this.kept.delete(characterId); };
    return this.serialize(async () => {
      const file = this.file(characterId);
      await around?.before?.();
      drop();
      await rm(file, { force: true });
      if (around?.after) { await around.after(); drop(); }
    });
  }

  /** Until nothing is queued any more: a change that has to read the file first queues its write only once that read is back, and quitting then lost it. */
  async flush(): Promise<void> {
    for (let last: Promise<unknown> | null = null; last !== this.queue;) { last = this.queue; await last; }
  }
}
