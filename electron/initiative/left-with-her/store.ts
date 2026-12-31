// 寄放她这, on disk (docs/claude/2026-12-25-night-left-with-her.md): `<profile>/left-with-her.json`, { version: 1, characters: { <card id>: { letters, untold } } },
// plain text on this computer (the page says so). The rules:
//  - A change is on the disk before anyone is told it happened: a letter that could not be written is not sealed (the page keeps what was typed).
//  - Full is full: a new letter never pushes an old one out.
//  - A file that could not be opened is not an empty one: nothing is written, and the next call reads again. One that is read and makes no sense (or some of
//    whose rows do not) is set aside as `.unreadable-<time>` before anything is written.
//  - A letter leaves only through the recycle bin's copy (`copy`, `remove`, `putBack`); deleting her with her memories takes her row (`recyclable`).
// No Electron import.
import { randomUUID } from 'node:crypto';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { stepQueue, type HeldFile } from '../../foundation/held-file';
import { ofVersion, readKept, setUnreadableAside } from '../../foundation/unreadable-file';
import { LEFT_EVENTS, LEFT_WITH_HER_KNOBS, type LeftEvent, type LeftLetter, type LeftMet, type LeftPart, type LeftRow } from '../../../shared/initiative/left-with-her';

export const LEFT_NOT_READY = '放着的信现在读不出来，这次什么都没改。稍后再试。';
export const LEFT_FULL = '已经放满了，先扔掉一封再放。';

const CHARACTER = /^[A-Za-z0-9_-]{1,200}$/u, ID = /^[A-Za-z0-9-]{1,64}$/u, EMPTY: LeftRow = Object.freeze({ letters: [], untold: [] });
/** At most so many of `LeftRow.met`: an entry of the bin may be gone for good without this row being told. */
const MET_KEPT = 100;
const holds = (row: LeftRow): boolean => row.letters.length > 0 || row.untold.length > 0 || (row.met?.length ?? 0) > 0;
/** Whole, not negative, and no later than a date can show. */
const time = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 8.64e15;
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

function readLetter(value: unknown): LeftLetter | null {
  if (!value || typeof value !== 'object') return null;
  const { id, at, text, hers, asked, seen, known } = value as Record<keyof LeftLetter, unknown>;
  if (!isId(id) || !time(at) || typeof text !== 'string' || !text || typeof hers !== 'boolean' || (asked !== undefined && !time(asked))) return null;
  return { id, at, text, hers, ...(asked === undefined ? {} : { asked }), ...(seen === true ? { seen } : {}), ...(known === true ? { known } : {}) };
}
function readEvent(value: unknown): LeftEvent | null {
  if (!value || typeof value !== 'object') return null;
  const { id, kind, letter, at, sealedAt, seen, unsure } = value as Record<keyof LeftEvent, unknown>;
  if (!isId(id) || !isId(letter) || !time(at) || !time(sealedAt) || !(LEFT_EVENTS as readonly unknown[]).includes(kind)) return null;
  return { id, kind: kind as LeftEvent['kind'], letter, at, sealedAt, ...(seen === true ? { seen } : {}), ...(unsure === true ? { unsure } : {}) };
}
/** A character's row; `lost`: some of it did not read. */
function readRow(value: unknown): { row: LeftRow; lost: boolean } {
  const { letters, untold, met } = (value && typeof value === 'object' ? value : {}) as { letters?: unknown; untold?: unknown; met?: unknown };
  if (!Array.isArray(letters) || !Array.isArray(untold)) return { row: EMPTY, lost: true };
  const kept = letters.map(readLetter).filter((one): one is LeftLetter => one !== null), events = untold.map(readEvent).filter((one): one is LeftEvent => one !== null);
  const finished = (Array.isArray(met) ? met as Partial<LeftMet>[] : []).filter(one => isId(one?.id)).slice(-MET_KEPT).map(({ id, seen }): LeftMet => ({ id: id!, ...(seen === true ? { seen } : {}) }));
  return { row: { letters: kept, untold: events, ...(finished.length ? { met: finished } : {}) }, lost: kept.length !== letters.length || events.length !== untold.length };
}

export interface LeftStoreDeps { /** A letter came back from the recycle bin, or a character's row did: the page is to be read again. */ returned?(): void; write?: AtomicFileWriter; read?(file: string): Promise<string>; newId?(): string }

export class LeftWithHerStore {
  private rows = new Map<string, LeftRow>();
  private read = false;
  private readonly queued = stepQueue();
  constructor(private readonly file: () => string | null, private readonly deps: LeftStoreDeps = {}) {}

  get ready(): boolean { return this.read; }
  newId(): string { return (this.deps.newId ?? randomUUID)(); }

  /** Reads the file until it once succeeded. Never throws; `ready` says whether what `row` returns is what there is. */
  load(): Promise<void> { return this.read ? Promise.resolve() : this.queued(() => this.open()).catch(() => { /* asked again by the next call */ }); }
  private async open(): Promise<void> {
    const file = this.file();
    if (this.read || !file) return;
    const found = await readKept(file, value => { const doc = ofVersion(value, 'version'), map = doc?.characters; return map && typeof map === 'object' && !Array.isArray(map) ? map as Record<string, unknown> : null; }, this.deps.read);
    if (found.held) return;
    const rows = new Map<string, LeftRow>();
    let lost = false;
    for (const [id, value] of Object.entries(found.value ?? {})) {
      const read = readRow(value);
      lost ||= read.lost || !CHARACTER.test(id);
      if (CHARACTER.test(id) && holds(read.row)) rows.set(id, read.row);
    }
    if (lost) { await setUnreadableAside(file); await this.write(rows); } // cannot be moved: thrown, it stays as it is, and nothing is read or written
    this.rows = rows;
    this.read = true;
  }

  row(characterId: string): LeftRow { return this.rows.get(characterId) ?? EMPTY; }

  /** One change of one character's row, from what there is at its turn: written first, then true. Throws (and nothing changed) when it cannot be. */
  change(characterId: string, next: (row: LeftRow) => LeftRow): Promise<void> {
    return this.queued(async () => {
      await this.open();
      if (!this.read || !CHARACTER.test(characterId)) throw new Error(LEFT_NOT_READY);
      const before = this.row(characterId), made = next(before);
      if (made === before) return;
      const met = made.met ?? before.met, after: LeftRow = met ? { ...made, met: met.slice(-MET_KEPT) } : made; // a change that says nothing of it leaves it
      const rows = new Map(this.rows);
      if (holds(after)) rows.set(characterId, after); else rows.delete(characterId);
      await this.write(rows);
      this.rows = rows;
    });
  }
  private async write(rows: ReadonlyMap<string, LeftRow>): Promise<void> {
    const file = this.file();
    if (!file) throw new Error(LEFT_NOT_READY);
    await (this.deps.write ?? atomicWriteFile)(file, JSON.stringify({ version: 1, characters: Object.fromEntries(rows) }));
  }

  /** For the recycle bin: one letter as it is, with what she had not been told about it; null when it is not there. */
  copy(characterId: string, id: string): LeftPart | null {
    const row = this.row(characterId), letter = row.letters.find(one => one.id === id);
    return letter ? structuredClone({ letter, untold: row.untold.filter(event => event.letter === id) }) : null;
  }
  /**
   * Found in the recycle bin: she has not been told it was thrown away: it lies where it lay. She has: for her it is gone, so it comes back to the user's own
   * hands (nothing new is told). Pressed 让她也看 before it was thrown away: not shown to her any more. A full page refuses (the entry stays in the bin).
   */
  async putBack(characterId: string, value: unknown): Promise<void> {
    const part = value as { letter?: unknown; untold?: unknown } | null, letter = readLetter(part?.letter), untold = Array.isArray(part?.untold) ? part.untold.map(readEvent) : [null];
    if (!letter || untold.some(event => event === null || event.letter !== letter.id)) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    await this.change(characterId, row => {
      if (row.letters.some(one => one.id === letter.id)) return row;
      if (row.letters.length >= LEFT_WITH_HER_KNOBS.perCharacter) throw new Error(LEFT_FULL);
      const met = row.met?.find(one => one.id === letter.id), known = letter.known === true || met !== undefined;
      const heard = known && !row.untold.some(event => event.kind === 'gone' && event.letter === letter.id), { asked: _asked, ...rest } = letter;
      const back = heard ? [] : (untold as LeftEvent[]).filter(event => event.kind !== 'shown' && !(met && event.kind === 'left')), lies = letter.hers && !heard;
      if (lies && !known && !back.length) back.push({ id: this.newId(), kind: 'left', letter: letter.id, at: letter.at, sealedAt: letter.at }); // 让她也看 had taken its place
      return { letters: [...row.letters, { ...rest, hers: lies, ...(met ? { known: true as const } : {}), ...(met?.seen ? { seen: true as const } : {}) }].sort((a, b) => a.at - b.at), untold: [...row.untold.filter(event => event.letter !== letter.id), ...back], ...(met ? { met: row.met!.filter(one => one !== met) } : {}) };
    });
    this.deps.returned?.();
  }

  /** Deleting her with her memories, and finding her again: her row leaves the file and comes back with her. */
  readonly recyclable: HeldFile & { copy(characterId: string, id: string): LeftPart | null; putBack(characterId: string, part: unknown): Promise<void> } = {
    hold: run => this.queued(run),
    held: (id, value) => { if (value === undefined) this.rows.delete(id); else this.rows.set(id, readRow(value).row); },
    copy: (id, letter) => this.copy(id, letter), putBack: (id, part) => this.putBack(id, part),
  };
  /** Waits for what is queued (tests, quitting). */
  idle(): Promise<void> { return this.queued(() => undefined); }
}
