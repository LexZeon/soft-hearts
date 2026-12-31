// I-309 状态原话, on disk (docs/claude/2026-12-24-own-words-core.md): per character, where in the chat archive the words are that she keeps. Pointers only, never
// a word of what was said: a copy of the file says when and in which turn, not what. One small file ({ version: 1, characters: { <card id>: [...] } }).
//  - A file that could not be read (in use, denied) is not an empty one: nothing is written until a read succeeds; every `load` tries again.
//  - A file that is read and makes no sense is renamed `.unreadable-<time>` first, never written over; when it cannot be renamed, nothing is written. One
//    with some rows that make no sense is kept beside it the same way, and the rows that do go on.
//  - Deleting her with her memories takes her row into the recycle bin (`recyclable`, electron/foundation/held-file.ts).
import { randomUUID } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { stepQueue, type HeldFile } from '../../foundation/held-file';
import { asideName } from '../../foundation/unreadable-file';
import { SAID_WORDS_KNOBS, type SaidPointer } from '../../../shared/initiative/said-words';

const CHARACTER = /^[A-Za-z0-9_-]{1,200}$/u;
/** Whole, not negative, and no later than a date can show (a larger time would reach her prompt as NaN). */
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 8.64e15;

/** One pointer as read; null when any of it does not hold. Only its own fields are carried on. */
function readPointer(value: unknown): SaidPointer | null {
  if (!value || typeof value !== 'object') return null;
  const { id, scope, turn, from, to, of, at, kept, ask } = value as Record<keyof SaidPointer, unknown>;
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/u.test(id) || typeof scope !== 'string' || !/^[0-9a-f]{64}$/u.test(scope)) return null;
  if (typeof turn !== 'string' || !turn || turn.length > 256 || /[\u0000-\u001f\u007f]/u.test(turn)) return null;
  if (!count(from) || !count(to) || !count(of) || !count(at) || !count(kept) || from >= to || to > of || (ask !== undefined && !count(ask))) return null;
  return { id, scope, turn, from, to, of, at, kept, ...(ask === undefined ? {} : { ask: ask as number }) };
}
/** A character's row; `lost`: some of it did not read. */
function readRow(list: unknown): { row: SaidPointer[]; lost: boolean } {
  if (!Array.isArray(list)) return { row: [], lost: true };
  const row = list.map(readPointer).filter((one): one is SaidPointer => one !== null);
  return { row: row.slice(-SAID_WORDS_KNOBS.perCharacter), lost: row.length !== list.length };
}
function readRows(text: string): { rows: Map<string, SaidPointer[]>; lost: boolean } | null {
  let doc: { version?: unknown; characters?: unknown } | null;
  try { doc = JSON.parse(text) as typeof doc; } catch { return null; }
  if (doc?.version !== 1 || !doc.characters || typeof doc.characters !== 'object' || Array.isArray(doc.characters)) return null;
  const rows = new Map<string, SaidPointer[]>();
  let lost = false;
  for (const [id, list] of Object.entries(doc.characters)) {
    const read = CHARACTER.test(id) ? readRow(list) : { row: [], lost: true };
    lost ||= read.lost;
    if (read.row.length) rows.set(id, read.row);
  }
  return { rows, lost };
}

export interface SaidWordsStoreDeps { read?(file: string): Promise<string>; write?: AtomicFileWriter; rename?(from: string, to: string): Promise<void>; newId?(): string;
  /** Something of hers was taken away just now (struck, let go, its chat deleted, she herself). */
  taken?(characterId: string): void }

export class SaidWordsStore {
  private rows = new Map<string, SaidPointer[]>();
  private read = false;
  /** Something here is not on the disk yet. */
  private unsaved = false;
  private loading: Promise<void> | null = null;
  /** Chats deleted before the file could be read: applied once it is. */
  private readonly gone: { scope: string; turns: ReadonlySet<string> }[] = [];
  /** How often something of hers was taken away (struck, let go, its chat deleted). */
  private readonly removals = new Map<string, number>();
  private readonly queued = stepQueue();
  constructor(private readonly file: () => string | null, private readonly deps: SaidWordsStoreDeps = {}) {}

  /** Read: what `list` says is what there is, and something new will be kept. */
  get ready(): boolean { return this.read; }

  /** Reads the file until it once succeeded; also asked again while the profile folder is not known yet, or the last write did not go through. Never throws. */
  load(): Promise<void> {
    if (this.read) { if (this.unsaved) this.persist(); return Promise.resolve(); }
    const file = this.file();
    if (!file) return Promise.resolve();
    return this.loading ??= this.queued(() => this.readFile(file)).catch(() => { /* not read: nothing is written, the next call reads again */ }).finally(() => { this.loading = null; });
  }
  private async readFile(file: string): Promise<void> {
    let text: string | null = null;
    try { text = await (this.deps.read ?? (name => readFile(name, 'utf8')))(file); } catch (error) { if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error; }
    const found = text === null ? { rows: new Map<string, SaidPointer[]>(), lost: false } : readRows(text);
    if (!found || found.lost) await (this.deps.rename ?? rename)(file, await asideName(file)); // cannot be moved: thrown, and it stays as it is
    this.rows = found?.rows ?? new Map();
    this.read = true;
    if (found?.lost) this.persist();
    for (const { scope, turns } of this.gone.splice(0)) this.chatRemoved(scope, turns);
  }

  /** Oldest kept first. */
  list(characterId: string): readonly SaidPointer[] { return this.rows.get(characterId) ?? []; }
  revision(characterId: string): number { return this.removals.get(characterId) ?? 0; }

  /** Keeps one more. `instead`: the same words kept before, whose place it takes; `empty`: ones whose chat is gone, first to make room. Returns how many real ones left because it was full; null: not kept. */
  add(characterId: string, pointer: Omit<SaidPointer, 'id'>, options: { instead?: ReadonlySet<string>; empty?: ReadonlySet<string> } = {}): { added: SaidPointer; left: number } | null {
    const added = readPointer({ ...pointer, id: (this.deps.newId ?? randomUUID)() });
    if (!this.read || !CHARACTER.test(characterId) || !added) return null;
    let row = [...this.list(characterId).filter(one => !options.instead?.has(one.id)), added];
    if (row.length > SAID_WORDS_KNOBS.perCharacter) row = row.filter(one => !options.empty?.has(one.id));
    const left = Math.max(0, row.length - SAID_WORDS_KNOBS.perCharacter);
    this.rows.set(characterId, row.slice(left));
    this.persist();
    return { added, left };
  }
  remove(characterId: string, id: string): boolean { return this.keepOnly(characterId, one => one.id !== id); }
  /** A chat was deleted: what pointed into it goes, for good. */
  chatRemoved(scope: string, turns: ReadonlySet<string>): void {
    if (!this.read) { this.gone.push({ scope, turns }); return; }
    for (const id of [...this.rows.keys()]) this.keepOnly(id, one => one.scope !== scope || !turns.has(one.turn));
  }
  private keepOnly(characterId: string, keep: (one: SaidPointer) => boolean): boolean {
    const row = this.list(characterId), rest = row.filter(keep);
    if (rest.length === row.length) return false;
    this.put(characterId, rest); this.persist();
    return true;
  }
  private put(characterId: string, row: SaidPointer[]): void {
    this.removals.set(characterId, this.revision(characterId) + 1);
    if (row.length) this.rows.set(characterId, row); else this.rows.delete(characterId);
    try { this.deps.taken?.(characterId); } catch { /* what is gone is gone all the same */ }
  }

  /** Deleting her with her memories, and finding her again: her row leaves the file and comes back with her. */
  readonly recyclable: HeldFile = {
    // What is only in memory (a write that failed) is written first, so the bin's copy has it; when the disk still refuses, nothing of hers is deleted.
    hold: run => this.queued(async () => { if (this.unsaved) await this.save(); return run(); }),
    held: (id, value) => { this.put(id, value === undefined ? [] : readRow(value).row); },
  };

  /** Written at its turn in the queue, from what there is then: a character taken out meanwhile is not written back. */
  private persist(): void {
    if (!this.read) return;
    this.unsaved = true;
    void this.queued(() => this.unsaved ? this.save() : undefined).catch(() => { /* still unsaved: the next change or the next `load` writes it */ });
  }
  private async save(): Promise<void> {
    const file = this.file();
    if (!file) return;
    this.unsaved = false;
    try { await (this.deps.write ?? atomicWriteFile)(file, JSON.stringify({ version: 1, characters: Object.fromEntries(this.rows) })); }
    catch (error) { this.unsaved = true; throw error; }
  }
  /** The last wait before the app goes: a write the disk refused is made once more (a sentence crossed out is not back at the next start). Never rejects. */
  flush(): Promise<void> { return this.queued(() => this.unsaved ? this.save() : undefined).catch(() => { /* refused again: quitting goes on */ }); }
}
