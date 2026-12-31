// 她的一天 (I-287 step 1b): where a character's days live. Three files per character under `<profile>/her-day/`, named by the character's key (the same
// readable-part-plus-hash the keyword index uses, so two ids never share one and no id can leave the folder):
//   `<key>.jsonl`        her days, one line each (format and tolerant reading: shared/memory/her-day/storage.ts);
//   `<key>.world.json`   her world page: the user writes in it, so it is a file of its own (a damaged day line can never take it, writing a day never rewrites it);
//   `<key>.ledger.json`  the small ledger the time bar is made from (ledger.ts).
// The rules (each has a test in tests/her-day-host-store.test.ts and tests/her-day-store-world-file.test.ts; the gate and the character scope have mutations):
//  - one character's files are never read for another: the file name is made from the id, nothing is shared (switching character loses nothing and leaks nothing);
//  - 「允许记录」 off (or not yet known) writes not one byte: every write asks the gate again at the moment it runs, and leaves the cache alone too;
//    what is on the disk stays as it is (same as the other memories); clear(), clearDays() and reload() are the user's own deletions and are not gated;
//  - writes are atomic (a temporary file, then a rename) and run one after the other, so a failed write leaves the file it replaced and never takes
//    another day with it. MEMORY KEEPS, DISK FOLLOWS: a change whose write failed stays in the cache and the next write that succeeds carries it, and the
//    answer says which it was ('stored' on the disk, 'kept' only in memory) so nobody is told "saved" for what is not on the disk;
//  - a write that was asked for before her files were removed or read again (clear, reload) is refused when its turn comes: what the user deleted
//    is never written back by a change that was still waiting, and what the bin put back is never written over by one made from the copy before it;
//  - the bin puts her files back as ONE step of the write queue (restore): what is there is removed, the bin's copies are written, what is held is
//    read again. No write can run in the middle, and one asked for meanwhile is refused like the ones above;
//  - the pointer "written until" is never on the disk ahead of her entries: a ledger write first retries the days that are waiting, and while they
//    still are, the ledger file gets the pointer the disk already has (the answer is 'kept'; the next write carries it). A run that ends there
//    asks her about that stretch again instead of having lost what she said about it;
//  - a file that cannot be read (other than missing), or is too large, or holds lines a newer app wrote, is never written over (for her world page
//    too: she holds nothing of it in memory then and writes nothing to it); a damaged line is dropped and the other days stay; a days file in
//    which not one day can be read is not written over either (the same rule as her world page: only the user's own deletion removes it).
//  - (step 1i) a fourth file, `<key>.settings.json` (settings.ts): the user's own switch of her day for this character and the world-page calls per
//    date. Off, nothing of hers is written (her days, world page and ledger: every write but the switch's own answers 'off'), exactly as with
//    「允许记录」 off; the switch file itself is still written behind the shared gate (the master switch and 「允许记录」). A settings file that cannot
//    be read says nothing of the user's choice: she is off and the file is not written over (only the user's "重新开始" moves it to the bin).
//  - a world page that an earlier build kept as a line of the days file is read from there when the world file is not there yet; the next write moves it
//    into its own file, and only then does the days file stop carrying the line (if that write fails the line is written back, nothing is lost).
// Reading is synchronous on purpose (the chat asks while a turn is being made and must not wait); writing is not.
import { mkdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { serializeDay, serializeWorld } from '../../../shared/memory/her-day/storage';
import type { HerDayEntry, HerDayRecord, HerWorldPage } from '../../../shared/memory/her-day/types';
import { createAtomicFileWriter, type AtomicFileDependencies } from '../../foundation/atomic-file';
import { characterKey } from '../memory-keywords/store';
import { EarlierDays } from './store-earlier';
import { fileName, HER_DAY_FOLDER, herDayDaysFiles, herDayFile, herDayFiles } from './store-files';
import { cloneLedger, emptyLedger, serializeLedger, type HerDayLedger } from './ledger';
import { readText, takeFiles } from './store-disk';
import { readAll, readInto, type HerDayFileKind, type HerDayFileProblem, type Loaded } from './store-read';
import { cloneSettings, defaultSettings, serializeSettings, withWorldTry, type HerDaySettings } from './settings';

export type { HerDayFileKind, HerDayFileProblem } from './store-read';
export { HER_DAY_FOLDER, herDayDaysFiles, herDayFile, herDayFiles };

export interface HerDayStoreOptions {
  /** 「允许记录」: true = write, false = never, null = not known yet (also never). Asked again at the moment of every write. */
  recording(): boolean | null;
  atomic?: AtomicFileDependencies;
  knobs?: HerDayKnobs;
  /** The size of the file of earlier days (tests). */
  earlierMaxBytes?: number;
}

/**
 * What a write came to. The put* methods say true only for 'stored'.
 *  - 'stored':  the change is on the disk.
 *  - 'kept':    the change is held in memory and the disk did not take it; the next write that succeeds carries it (nothing is lost, nothing is said to be saved).
 *  - 'off':     「允许记录」 was off (or not known) when the write's turn came; nothing changed, in memory or on the disk.
 *  - 'blocked': her files cannot be written (a newer app's lines, a damaged or too large file) or were removed / read again while the write waited; nothing changed.
 */
export type PutOutcome = 'stored' | 'kept' | 'off' | 'blocked';

type Kind = HerDayFileKind;
/** Which of her files a removal takes: all four, or her days and the ledger (her world page and her switch stay). */
export type HerDayPart = 'all' | 'days';
const ALL_KINDS = ['days', 'world', 'ledger', 'settings'] as const;
const DAYS_KINDS = ['days', 'ledger'] as const;
/** Her four files, in the order the page lists them. */
export const HER_DAY_FILE_KINDS: readonly HerDayFileKind[] = ALL_KINDS;


const plainId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');

export class HerDayStore {
  readonly folder: string;
  private readonly cache = new Map<string, Loaded>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Counts a character's clears and reloads. A write remembers the count it was asked at and is refused if it has moved by the time it runs. */
  private readonly epochs = new Map<string, number>();
  private epoch(characterId: string): number { return this.epochs.get(characterId) ?? 0; }
  private moved(characterId: string): void { this.epochs.set(characterId, this.epoch(characterId) + 1); }
  private readonly knobs: HerDayKnobs;
  /** Told when files of a character were removed or read again from the disk (clear, reload, restore), and which, so whoever holds a copy of them drops it. */
  onReset: ((characterId: string, files: readonly HerDayFileKind[]) => void) | null = null;
  /** Told, after onReset, when her files were put back from the bin: the ledger that came back knows nothing of the time since it was taken. */
  onRestored: ((characterId: string, files: readonly HerDayFileKind[]) => void) | null = null;
  constructor(readonly profileDirectory: string, private readonly options: HerDayStoreOptions) {
    if (!path.isAbsolute(profileDirectory) || profileDirectory.includes('\0')) throw Error('她的一天的目录须由宿主提供。');
    this.folder = path.join(profileDirectory, HER_DAY_FOLDER);
    this.knobs = options.knobs ?? HER_DAY_KNOBS;
    this.shelf = new EarlierDays(this.folder, this.knobs, (file, text) => this.atomicWrite(file, text), options.earlierMaxBytes);
  }
  private readonly shelf: EarlierDays;

  /** Her file names, relative to the profile directory ('/'-separated, as the data map and the recycle bin name them). */
  relativeFiles(characterId: string): string[] { return herDayFiles(characterId); }
  /** Her days and the ledger only (what "画像" carries into the bin). */
  relativeDaysFiles(characterId: string): string[] { return herDayDaysFiles(characterId); }
  private file(characterId: string, kind: Kind): string { return path.join(this.folder, fileName(characterKey(characterId), kind)); }

  /** 「允许记录」 as it is now: true, false, or null when it is not known yet. */
  recordingState(): boolean | null { try { const value = this.options.recording(); return value === true ? true : value === false ? false : null; } catch { return null; } }
  private recording(): boolean { return this.recordingState() === true; }

  private textOf(characterId: string): (kind: Kind) => string | null { return kind => readText(this.file(characterId, kind)); }
  private load(characterId: string): Loaded {
    const hit = this.cache.get(characterId);
    if (hit) return hit;
    const loaded = readAll(this.textOf(characterId), this.knobs);
    this.cache.set(characterId, loaded);
    return loaded;
  }
  /**
   * These files of hers are not what is held of them any more (removed, put back from the bin): read again from the disk. What is held of her OTHER files
   * stays, with every change still waiting for the disk (store-read.ts readInto): the user was told it goes into its file with the next write.
   */
  private reread(characterId: string, kinds: readonly Kind[]): void {
    const loaded = this.cache.get(characterId);
    if (!loaded || kinds.length === ALL_KINDS.length) { this.cache.delete(characterId); return; }
    for (const kind of kinds) readInto(loaded, kind, this.textOf(characterId), this.knobs);
  }
  /** Her own switch as it is held (a settings file that cannot be read is off). */
  private ownOn(loaded: Loaded): boolean { return !loaded.blocked.settings && loaded.settings.on; }
  /** Whether a change of this file still held may go to the disk now: the gate, and (but for the switch's own file) her switch. */
  private mayWrite(loaded: Loaded, kind: Kind): boolean { return this.recording() && (kind === 'settings' || this.ownOn(loaded)); }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  // ---- reads (copies: nothing a caller does to them changes what is stored) ----
  /** One day, or null. A date before the ones she reads is looked up among the earlier ones (the user's edit, the bin). */
  day(characterId: string, date: string): HerDayRecord | null {
    if (!plainId(characterId)) return null;
    const found = this.shelf.find(characterId, this.load(characterId), date);
    return found ? structuredClone(found) : null;
  }
  /** The days she reads (the newest knobs.store.daysKept), oldest first. */
  days(characterId: string): HerDayRecord[] { return plainId(characterId) ? structuredClone(this.shelf.window(this.load(characterId))) : []; }
  /** Every day kept, the ones she no longer reads too, oldest first: the user's own page. */
  allDays(characterId: string): HerDayRecord[] { return plainId(characterId) ? structuredClone(this.shelf.all(characterId, this.load(characterId))) : []; }
  /** How many days she no longer reads, whether their file is near its size (nothing moves in past it), and whether it can be read. */
  earlierState(characterId: string): ReturnType<EarlierDays['state']> {
    return plainId(characterId) ? this.shelf.state(characterId, this.load(characterId)) : { count: 0, nearlyFull: false, problem: null };
  }
  /** A day of hers that she no longer reads. */
  isEarlier(characterId: string, date: string): boolean { return plainId(characterId) && this.shelf.putAway(characterId, this.load(characterId), date); }
  /** Her world page, or null (none yet, or her world file cannot be read: then there is no page in memory and nothing is written to the file). */
  world(characterId: string): HerWorldPage | null {
    if (!plainId(characterId)) return null;
    const world = this.load(characterId).world;
    return world ? structuredClone(world) : null;
  }
  ledger(characterId: string): HerDayLedger { return plainId(characterId) ? cloneLedger(this.load(characterId).ledger) : emptyLedger(); }
  /** Her settings as held (a copy; the defaults for a missing file, and for one that cannot be read: then `dayOn` is false whatever they say). */
  settings(characterId: string): HerDaySettings { return plainId(characterId) ? cloneSettings(this.load(characterId).settings) : defaultSettings(); }
  /**
   * Whether her day is recorded for this character now: the shared gate (master switch and 「允许记录」) and her own switch. A settings file that cannot
   * be read is off. With the shared gate closed no file is read.
   */
  dayOn(characterId: string): boolean { return plainId(characterId) && this.recording() && this.ownOn(this.load(characterId)); }
  /** Each of her files: there or not, and what is wrong with it (null: nothing). Reads, never writes. */
  fileStates(characterId: string): Record<Kind, { present: boolean; problem: HerDayFileProblem | null; blocked: boolean }> {
    const loaded = plainId(characterId) ? this.load(characterId) : null;
    const one = (kind: Kind) => ({ present: loaded?.present[kind] ?? false, problem: loaded?.problems[kind] ?? null, blocked: loaded?.blocked[kind] ?? false });
    return { days: one('days'), world: one('world'), ledger: one('ledger'), settings: one('settings') };
  }
  /**
   * Whether a write for this character could succeed now: the gate, her own switch, and none of her four files being unwritable (a newer app's lines,
   * damaged, too large). With the gate closed no file is read. Tests and the host's own checks.
   */
  writable(characterId: string): boolean {
    if (!this.dayOn(characterId)) return false;
    const { blocked } = this.load(characterId);
    return !blocked.days && !blocked.world && !blocked.ledger && !blocked.settings;
  }
  /** Whether her world page can be changed (the gate, her own switch, and her world file being writable): what the user's own edits need. */
  worldWritable(characterId: string): boolean { return this.dayOn(characterId) && !this.load(characterId).blocked.world; }

  // ---- writes (gated, one at a time) ----
  private async atomicWrite(file: string, text: string): Promise<void> {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    await createAtomicFileWriter({ ...this.options.atomic })(file, text);
  }
  private async saveDays(characterId: string, loaded: Loaded): Promise<void> {
    await this.shelf.move(characterId, loaded);
    const lines = loaded.days.map(serializeDay);
    if (loaded.legacyWorld) lines.push(serializeWorld(loaded.legacyWorld)); // not in its own file yet (or that file cannot be read): the old line stays
    if (!lines.length) { await rm(this.file(characterId, 'days'), { force: true }); loaded.present.days = false; return; }
    await this.atomicWrite(this.file(characterId, 'days'), `${lines.join('\n')}\n`);
    loaded.present.days = true;
  }
  /**
   * Writes what is dirty, the world page first, so that an entry naming a new item of it normally reaches the disk after the item. It is not a promise:
   * when the world file does not take the write and the days file does, the days go anyway (her days are not held back for her page) and the page follows
   * with the next write that succeeds. An entry whose item is not on the page is a state every reader already lives with (the user removes items).
   * True: nothing is waiting any more.
   */
  private async flushDirty(characterId: string, loaded: Loaded): Promise<boolean> {
    let all = true;
    if (loaded.dirty.settings && !loaded.blocked.settings && !await this.flushSettings(characterId, loaded)) all = false;
    if (loaded.dirty.world && loaded.world && !await this.flushWorld(characterId, loaded)) all = false;
    if (loaded.dirty.days && !await this.flushDays(characterId, loaded)) all = false;
    return all;
  }
  private async flushDays(characterId: string, loaded: Loaded): Promise<boolean> {
    try { await this.saveDays(characterId, loaded); loaded.dirty.days = false; return true; } catch { return false; }
  }
  private async flushWorld(characterId: string, loaded: Loaded): Promise<boolean> {
    if (!loaded.world) return true;
    try { await this.atomicWrite(this.file(characterId, 'world'), `${serializeWorld(loaded.world)}\n`); loaded.dirty.world = false; loaded.legacyWorld = null; loaded.present.world = true; return true; } catch { return false; }
  }

  /**
   * One write: the gate, her own switch and the character's clears are asked when its turn comes; `needs` are the files it must be able to write.
   * `ownSwitch`: the write of the switch itself (it is asked behind the shared gate only, never behind the switch it changes).
   */
  private put(characterId: string, needs: readonly Kind[], apply: (loaded: Loaded) => void, flush: (loaded: Loaded) => Promise<boolean>, ownSwitch = false): Promise<PutOutcome> {
    if (!plainId(characterId)) return Promise.resolve('blocked');
    const asked = this.epoch(characterId);
    return this.serial(async () => {
      if (!this.recording()) return 'off';
      if (this.epoch(characterId) !== asked) return 'blocked';
      const loaded = this.load(characterId);
      if (!ownSwitch && !this.ownOn(loaded)) return 'off'; // her own switch is off (or its file cannot be read): as with 「允许记录」 off, not one byte of hers
      if (needs.some(kind => loaded.blocked[kind])) return 'blocked';
      apply(loaded);
      return await flush(loaded) ? 'stored' : 'kept';
    });
  }

  /** Puts days (a record with a date already there replaces it) and, when given, the world page. */
  writeDays(characterId: string, records: readonly HerDayRecord[], world?: HerWorldPage): Promise<PutOutcome> {
    return this.put(characterId, world ? ['days', 'world'] : ['days'], loaded => {
      for (const record of records) loaded.days = [...loaded.days.filter(d => d.date !== record.date), structuredClone(record)];
      loaded.dirty.days = true;
      if (world) { loaded.world = structuredClone(world); loaded.dirty.world = true; }
    }, loaded => this.flushDirty(characterId, loaded));
  }
  writeWorld(characterId: string, world: HerWorldPage): Promise<PutOutcome> {
    return this.put(characterId, ['world'], loaded => { loaded.world = structuredClone(world); loaded.dirty.world = true; }, loaded => this.flushDirty(characterId, loaded));
  }
  /**
   * Puts the ledger. Her days go first when some are waiting (a write of them failed): the pointer "written until" says she has written about a
   * stretch, so it must not reach the disk before those entries do. While her days are still waiting, the file gets the pointer the disk already
   * has and the answer is 'kept' (memory holds the new pointer, so she is not asked again in this run; the next write carries it).
   */
  writeLedger(characterId: string, ledger: HerDayLedger): Promise<PutOutcome> {
    return this.put(characterId, ['ledger'], loaded => { loaded.ledger = cloneLedger(ledger); loaded.dirty.ledger = true; }, loaded => this.flushLedger(characterId, loaded));
  }
  private async flushLedger(characterId: string, loaded: Loaded): Promise<boolean> {
    if (loaded.dirty.days) await this.flushDirty(characterId, loaded);
    const pointer = loaded.ledger.writtenUntil;
    const held = loaded.dirty.days && pointer !== null && (loaded.pointerOnDisk === null || pointer > loaded.pointerOnDisk);
    const out = held ? { ...loaded.ledger, writtenUntil: loaded.pointerOnDisk } : loaded.ledger;
    try { await this.atomicWrite(this.file(characterId, 'ledger'), `${serializeLedger(out)}\n`); } catch { return false; }
    loaded.problems.ledger = null; loaded.present.ledger = true; // a damaged ledger (read as empty) is gone now
    if (held) return false;
    loaded.pointerOnDisk = pointer; loaded.dirty.ledger = false;
    return true;
  }
  /**
   * Her own switch (and anything else of her settings). Behind the shared gate only. Only the settings file is written here: what else of hers is waiting
   * stays waiting (the host writes it before it turns her off, `flushWaiting`). A settings file that cannot be read is not written over ('blocked').
   */
  writeSettings(characterId: string, settings: HerDaySettings): Promise<PutOutcome> {
    return this.put(characterId, ['settings'], loaded => { loaded.settings = cloneSettings(settings); loaded.dirty.settings = true; }, loaded => this.flushSettings(characterId, loaded), true);
  }
  /**
   * One automatic world-page call on `date` (world-writer.ts asks it BEFORE the call goes out, and sends nothing unless the answer is 'stored': a count that
   * is not on the disk is not counted after a restart). Behind the gate and her own switch, like any write of hers.
   */
  noteWorldTry(characterId: string, date: string, at: number): Promise<PutOutcome> {
    return this.put(characterId, ['settings'], loaded => { loaded.settings = withWorldTry(loaded.settings, date, at); loaded.dirty.settings = true; }, loaded => this.flushSettings(characterId, loaded));
  }
  private async flushSettings(characterId: string, loaded: Loaded): Promise<boolean> {
    try { await this.atomicWrite(this.file(characterId, 'settings'), `${serializeSettings(loaded.settings)}\n`); loaded.dirty.settings = false; loaded.present.settings = true; return true; } catch { return false; }
  }
  /** Writes what of hers is waiting (a write that failed before), behind the gate and her switch: the host asks it before turning her off. True: nothing is waiting. */
  flushWaiting(characterId: string): Promise<PutOutcome> { return this.put(characterId, [], () => undefined, loaded => this.flushDirty(characterId, loaded)); }
  /** The characters whose settings file did not take its last write (the host's clock tries again: retrySettings). */
  settingsWaiting(): string[] { return [...this.cache].filter(([, loaded]) => loaded.dirty.settings && !loaded.blocked.settings).map(([id]) => id); }
  /** Writes her settings again when they are waiting (behind the shared gate only, like the switch's own write). */
  retrySettings(characterId: string): Promise<PutOutcome> {
    return this.put(characterId, ['settings'], () => undefined, loaded => (loaded.dirty.settings ? this.flushSettings(characterId, loaded) : Promise.resolve(true)), true);
  }
  /** Something of hers is held and not on the disk (her settings included). */
  waiting(characterId: string): boolean { const loaded = plainId(characterId) ? this.cache.get(characterId) : undefined; return !!loaded && (loaded.dirty.days || loaded.dirty.world || loaded.dirty.settings); }

  /** The boolean forms: true only when the change is on the disk. */
  async putDays(characterId: string, records: readonly HerDayRecord[], world?: HerWorldPage): Promise<boolean> { return await this.writeDays(characterId, records, world) === 'stored'; }
  putDay(characterId: string, record: HerDayRecord): Promise<boolean> { return this.putDays(characterId, [record]); }
  async putWorld(characterId: string, world: HerWorldPage): Promise<boolean> { return await this.writeWorld(characterId, world) === 'stored'; }
  async putLedger(characterId: string, ledger: HerDayLedger): Promise<boolean> { return await this.writeLedger(characterId, ledger) === 'stored'; }

  // ---- the user's own deletions and the recycle bin (not gated: they remove, they never record) ----
  private forgotten(characterId: string, kinds: readonly Kind[] = ALL_KINDS): void { this.reread(characterId, kinds); this.moved(characterId); this.told(characterId, kinds); }
  /**
   * Her days file is about to be replaced or removed and still carries her world page as a line (an earlier build): the page moves to its own file first, or
   * this throws and nothing is touched. Not gated: it writes only what is on the disk already, an edit of the page still held stays held (with the gate closed).
   */
  private async moveWorldLine(characterId: string, loaded: Loaded): Promise<void> {
    const line = loaded.legacyWorld;
    if (!line) return;
    if (loaded.blocked.world) throw Error('her world page cannot be moved out of her days file now');
    if (this.mayWrite(loaded, 'world')) { if (!await this.flushWorld(characterId, loaded)) throw Error('her world page could not be moved out of her days file'); return; }
    await this.atomicWrite(this.file(characterId, 'world'), `${serializeWorld(line)}\n`);
    loaded.legacyWorld = null; loaded.present.world = true;
    loaded.dirty.world = loaded.world !== null && serializeWorld(loaded.world) !== serializeWorld(line);
  }
  /**
   * Removes her files from the disk as one step (store-disk.ts takeFiles: all or none): all four, or her days and the ledger. For the latter, a world
   * page still only in the days file (an earlier build) is moved to its own file first; if that cannot be done nothing is removed (the caller says so).
   */
  private async take(characterId: string, part: HerDayPart): Promise<void> {
    if (part === 'days') await this.moveWorldLine(characterId, this.load(characterId));
    await takeFiles([...(part === 'all' ? ALL_KINDS : DAYS_KINDS).map(kind => this.file(characterId, kind)), this.shelf.file(characterId)], this.options.atomic?.rename ?? rename);
  }
  /** Forgets everything of this character: all four files and what is held in memory. */
  clear(characterId: string): Promise<void> {
    if (!plainId(characterId)) return Promise.resolve();
    return this.serial(async () => { await this.take(characterId, 'all'); this.forgotten(characterId); });
  }
  /**
   * Forgets her days and the ledger and leaves her world page where it is (the user's Claude deleting "画像" takes her days with it; the world page is
   * the user's own page and stays). A world page still only in the days file (an earlier build) is moved to its own file first; if that cannot be done the
   * days are not removed (the caller says so) rather than losing the page.
   */
  clearDays(characterId: string): Promise<void> {
    if (!plainId(characterId)) return Promise.resolve();
    return this.serial(async () => { await this.take(characterId, 'days'); this.forgotten(characterId, DAYS_KINDS); });
  }
  /**
   * The bin puts her files back (all four, or her days and the ledger): what is there now is removed, `writeBack` writes the bin's copies, and
   * what is held is read again from them, as ONE step of the write queue. A write that was waiting or is asked for meanwhile runs after it and is
   * refused, so nothing made from what was there before lands on the files that came back, in the middle or afterwards. Not gated (the user's own
   * undo). If the take or `writeBack` fails, what got done stays and the error goes to the caller; what is held is read again either way (step 1j).
   */
  restore(characterId: string, part: HerDayPart, writeBack: () => Promise<void>): Promise<void> {
    if (!plainId(characterId)) return Promise.reject(Error('her files are named by a character id'));
    const kinds = part === 'all' ? ALL_KINDS : DAYS_KINDS;
    const putBack = async () => {
      try { await this.take(characterId, part); this.reread(characterId, kinds); await writeBack(); }
      finally { this.swapped(characterId, kinds, true); }
    };
    return this.serial(putBack);
  }
  private told(characterId: string, kinds: readonly Kind[]): void { try { this.onReset?.(characterId, kinds); } catch { /* a listener never changes what was deleted */ } }
  /** The files were written back from the bin (or changed outside): what is held is read again from them. */
  reload(characterId: string): Promise<void> { return this.serial(async () => { this.forgotten(characterId); }); }
  // ---- the user's own changes from the page, through the bin (step 1i: user-entries.ts, start-over.ts, electron/memory/recycle/her-day-items-wiring.ts) ----
  /** The host's queue for read-then-write changes (core.exclusive), set by the core: what the bin puts back waits for her other changes, and they for it. */
  private around: <T>(operation: () => Promise<T>) => Promise<T> = operation => operation();
  useExclusive(run: <T>(operation: () => Promise<T>) => Promise<T>): void { this.around = run; }
  /** Her working ledger when the core holds one the disk does not have yet, else null (set by the core). */
  workingLedger: ((characterId: string) => HerDayLedger | null) | null = null;
  /**
   * 回收站 (recycle/one-step.ts): `run` looks at her days and her ledger ('all': all four) and may replace them ('put') or take them out ('take'), as ONE step of her queues
   * (her read-then-write changes wait for it whole, like putFileBack). What is held of these two files and not on the disk yet is settled first (`settle`);
   * when it cannot be, this throws and `run` never starts. What is held of her world page and her switch is not touched by a swap and stays held.
   */
  oneStep<R extends { touched: boolean }>(characterId: string, kind: 'look' | 'take' | 'put', run: () => Promise<R>, part: HerDayPart = 'days'): Promise<R> {
    const kinds = part === 'all' ? ALL_KINDS : DAYS_KINDS;
    if (!plainId(characterId)) return Promise.reject(Error('her files are named by a character id'));
    return this.around(() => this.serial(async () => {
      await this.settle(characterId, this.load(characterId), kinds, kind);
      const result = await run();
      if (result.touched) this.swapped(characterId, kinds, kind === 'put');
      return result;
    }));
  }
  /**
   * Before `kinds` of her files are looked at, removed or replaced by the bin: what is held of her and not on the disk is written, so the bin's copy has it.
   * Recording on: everything held goes out, the core's working ledger too, and when the disk refuses one of `kinds` this throws (nothing is swapped, nothing
   * lost). Recording off (the gate, or her own switch): NOT ONE held byte is written, whatever the user does with the bin. Then finding back throws when
   * one of `kinds` has an edit of its own still held (it would be in neither place), a deletion goes on (the held edit is part of what the user deletes), and
   * a ledger only in memory never stands in the way: a lost stretch of it is only a bigger hole.
   */
  private async settle(characterId: string, loaded: Loaded, kinds: readonly Kind[], kind: 'look' | 'take' | 'put'): Promise<void> {
    const recorded = this.dayOn(characterId);
    if (recorded) {
      const working = this.workingLedger?.(characterId);
      if (working && !loaded.blocked.ledger) { loaded.ledger = cloneLedger(working); loaded.dirty.ledger = true; }
      await this.flushDirty(characterId, loaded);
      if (loaded.dirty.ledger) await this.flushLedger(characterId, loaded);
    } else if (kinds.includes('settings') && loaded.dirty.settings && this.mayWrite(loaded, 'settings')) await this.flushSettings(characterId, loaded);
    const later = '刚才的改动还没写进文件，先不换回来。回收站里还留着，稍后再试。';
    if (kind !== 'look' && !(kind === 'take' && kinds.includes('world')) && (kinds.includes('days') || !loaded.blocked.world)) try { await this.moveWorldLine(characterId, loaded); } catch { throw Error(later); }
    if (!recorded && kind !== 'put') return;
    for (const held of kinds) if (loaded.dirty[held] && (held !== 'ledger' || recorded))
      throw Error(this.mayWrite(loaded, held) ? later : '刚才的改动还没写进文件，现在没有在记录，先不换回来。回收站里还留着，打开记录以后再试。');
  }
  /** These files of hers are others now: what is held of them (only them) is read again, and (the bin's copies) the ledger that came back is told it knows nothing since. */
  private swapped(characterId: string, kinds: readonly Kind[], restored: boolean): void {
    this.forgotten(characterId, kinds);
    if (restored) try { this.onRestored?.(characterId, kinds); } catch { /* a listener never changes what was put back */ }
  }
  /** A copy of one of her entries, or null (the bin's take). Reads only. */
  entryCopy(characterId: string, date: string, entryId: string): HerDayEntry | null {
    const entry = this.day(characterId, date)?.entries.find(e => e.id === entryId);
    return entry ? structuredClone(entry) : null;
  }
  /**
   * The bin puts one of her entries back into its day, in its place, and the mark of its deletion goes. Not gated by 「允许记录」 or her own switch (the
   * user's own undo, like store.restore). Throws, and the entry stays in the bin, when her days file cannot be written, the day is no longer kept, the day
   * is full, or the disk did not take it ('there': it already is, as it was: an earlier try put it back).
   */
  putEntryBack(characterId: string, date: string, entry: HerDayEntry): Promise<'restored' | 'there'> {
    if (!plainId(characterId)) return Promise.reject(Error('her files are named by a character id'));
    return this.around(() => {
      const asked = this.epoch(characterId);
      return this.serial(async () => {
        if (this.epoch(characterId) !== asked) throw Error('她的一天刚被删掉或找回过，这一条还在回收站里，稍后再试。');
        const loaded = this.load(characterId);
        if (loaded.blocked.days) throw Error('她的日子那个文件现在读不了，这一条还在回收站里。');
        const record = loaded.days.find(day => day.date === date) ?? this.shelf.older(characterId, loaded, date);
        if (!record && this.shelf.state(characterId, loaded).problem) throw Error('她的日子那个文件现在读不了，这一条还在回收站里。');
        if (!record) throw Error('那一天已经不在了，这一条放不回去，回收站里还留着。');
        const there = record.entries.find(e => e.id === entry.id);
        if (there) {
          if (JSON.stringify(there) === JSON.stringify(entry)) return 'there';
          throw Error('那一天里这一条的位置上已经有别的了，回收站里还留着这一条。');
        }
        if (record.entries.length >= this.knobs.day.entriesPerDay) throw Error('那一天的条目已经满了，这一条放不回去，回收站里还留着。');
        const order = (id: string) => Number(/^e(\d+)$/u.exec(id)?.[1] ?? 0);
        const removed = (record.removed ?? []).filter(mark => mark.id !== entry.id);
        const { removed: _old, ...rest } = record;
        const updated: HerDayRecord = { ...rest, entries: [...record.entries, structuredClone(entry)].sort((a, b) => order(a.id) - order(b.id)), ...(removed.length ? { removed } : {}) };
        // The user's own undo goes to the disk with the gate closed too, and only it: a change of hers still waiting from before is not written with it.
        if (loaded.dirty.days && !this.mayWrite(loaded, 'days')) throw Error('她的日子里还有没写进文件的改动，现在没有在记录，这一条先不放回去。回收站里还留着，打开记录以后再试。');
        const before = loaded.days;
        loaded.days = [...loaded.days.filter(day => day.date !== date), updated]; // an earlier day goes back to its file by the write below
        loaded.dirty.days = true;
        if (await this.flushDays(characterId, loaded)) return 'restored';
        // With the gate closed no later write would carry it: it is not held then, the entry is only in the bin and the next try writes it.
        if (!this.mayWrite(loaded, 'days')) { loaded.days = before; loaded.dirty.days = false; }
        throw Error('写盘没成功，这一条还在回收站里，稍后再试（再试时会认出它已经回来了）。');
      });
    });
  }
  /**
   * "重新开始" for one of her files that cannot be read (start-over.ts says what it means for each). The file goes (the bin took it first), her copy in
   * memory starts empty and the file is no longer blocked; the switch file is written fresh with her day off. 'unchanged': the file reads fine (nothing
   * is done); 'newer': a newer app's file (never started over); 'off': the shared gate is closed.
   */
  startOver(characterId: string, kind: HerDayFileKind, now: number): Promise<PutOutcome | 'newer' | 'unchanged'> {
    if (!plainId(characterId)) return Promise.resolve('blocked');
    return this.serial(async () => {
      // Asked when its turn comes (the gate may have closed while it waited), like every write.
      if (!this.recording()) return 'off';
      const loaded = this.load(characterId);
      if (!loaded.blocked[kind] || loaded.problems[kind] === null) return 'unchanged';
      if (loaded.problems[kind] === 'newer') return 'newer';
      await rm(this.file(characterId, kind), { recursive: true, force: true });
      loaded.blocked[kind] = false; loaded.problems[kind] = null; loaded.present[kind] = false;
      if (kind === 'days') { loaded.days = []; loaded.legacyWorld = null; loaded.dirty.days = false; }
      if (kind === 'world') { loaded.world = null; loaded.dirty.world = false; }
      if (kind === 'ledger') { loaded.ledger = emptyLedger(); loaded.pointerOnDisk = null; loaded.dirty.ledger = false; }
      if (kind === 'settings') {
        // While the file could not be read she was off; she stays off until the user turns her on (that stretch is then a hole from what the ledger knew).
        loaded.settings = { ...defaultSettings(), on: false, at: Math.floor(now), from: null };
        loaded.dirty.settings = true;
        return await this.flushSettings(characterId, loaded) ? 'stored' : 'kept';
      }
      return 'stored';
    });
  }
  /**
   * The bin puts one of her files back byte for byte (one that was started over, or her world page as it was before an item went). `step` is the whole of it:
   * it looks at what is there now, puts that into the bin, and calls `swap` once, which removes what is there, lets `writeBack` write the bin's copy, and
   * reads what is held again. All of it is ONE step of the queue: an edit of the user's (or hers) is either before it, and then in the copy the bin takes, or
   * after it, and then made on the file that came back; none can land between the copy and the swap and be lost. What is held of her is settled first
   * (`settle`): a change of that file is in the copy, or nothing is swapped. What the disk still refuses of her OTHER files stops nothing and stays held: only
   * this one is read again. The swap itself is not gated (the user's own undo).
   */
  putFileBack<T>(characterId: string, kind: HerDayFileKind, step: (swap: (writeBack: () => Promise<void>) => Promise<void>) => Promise<T>): Promise<T> {
    if (!plainId(characterId)) return Promise.reject(Error('her files are named by a character id'));
    const swap = async (writeBack: () => Promise<void>) => {
      try { await rm(this.file(characterId, kind), { recursive: true, force: true }); this.reread(characterId, [kind]); await writeBack(); } finally {
        this.swapped(characterId, [kind], true); // read again from what is on the disk now, whatever the write did
      }
    };
    return this.around(() => this.serial(async () => {
      await this.settle(characterId, this.load(characterId), [kind], 'put');
      return await step(swap);
    }));
  }
  /** Waits for the writes in flight (the app is quitting, or a test). */
  async flush(): Promise<void> { await this.queue; }
}
