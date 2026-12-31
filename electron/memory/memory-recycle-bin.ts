// I-014 回收站 (Claude's suggestion, recorded as revocable in docs/claude/2026-11-03-three-way-interconnect.md): when the
// user's own Claude deletes what a character remembers through the agent channel, nothing is deleted for good at once.
// Each deletion becomes one entry under `<profile>/recycle-bin/<character>/`: a small `<id>.json` with names and counts
// (what the panel and list_recycle_bin show) and `<id>.data.json` with the removed data itself. An entry can be put
// back within the retention period (default 7 days, 1–30, `settings.json`); after that `purge()` removes it. A `settings.json` that is
// there but does not read is never taken as the default: the last value read, else 30 days (2026-11-26 sweep).
// I-144: the bin also holds deleted characters (her card and, when ticked,
// everything she remembered) and things deleted one at a time in their own panels (a memory note, the moving memory, a listening note).
// Those entries are written as version 2 (an older app leaves them alone); chat and profile entries stay version 1. An entry is deleted
// for good only when it expires or the user presses 「永久删除」 in a window: the agent channel has no way to.
// Host only: no IPC path reaches the files, the data file is never sent to a renderer or over the channel.
// No Electron import.
import { randomUUID } from 'node:crypto';
import { lstatSync, unlinkSync } from 'node:fs';
import { lstat, readFile, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { lastWrites, makeFolder, namesFirst, readFirst, removeWhole } from '../foundation/at-once';
import { atomicWriteFile } from '../foundation/atomic-file';
import { OverList } from './recycle/over-list';
import { DAY_MS, daysFor, keptRules, rulesAfter, type KeptRule } from './recycle/retention';
import { HEARD_ENTRIES, type CleanedEntry } from './recycle/listen-taken';
import { repairListenSummaries } from './recycle/listen-summary';
import type { RecycleEntryKind, RecycleSummary } from '../../shared/foundation/recycle-bin';

export const RECYCLE_DIRECTORY = 'recycle-bin';
export const RECYCLE_DEFAULT_DAYS = 7;
export const RECYCLE_MIN_DAYS = 1;
export const RECYCLE_MAX_DAYS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Version 1: what the agent channel deletes (I-014). Version 2: the kinds I-144 added. */
const V1_PARTS: readonly RecycleEntryKind[] = ['chat', 'profile'];
/** I-144b: the single deletions added later are version 2 too (an older app does not know their part and leaves them alone). */
const V2_PARTS: readonly RecycleEntryKind[] = ['character', 'memory-note', 'moving-memory', 'listen-note', 'chat-record', 'ambient-transcript', 'listen-raw',
  'song-memory', 'profile-entry', 'diary-day', 'diary-all', 'review', 'plan', 'plans-all', 'nickname', 'her-nickname', 'card-milestone', 'object-note', 'text-memorial', 'our-thing', 'assistant-chat', 'her-day-entry', 'her-day-file', 'her-note', 'sticker', 'left-letter', 'secret-signal'];

interface EntryMeta {
  version: 1 | 2; id: string; characterId: string; characterName: string; part: RecycleEntryKind;
  count: number; label: string; deletedAt: number; memories?: boolean; itemAt?: number;
  /** Put by a build that goes by `kept` (an older one leaves it out, and shows `days` as how long the entry stays). */
  ruled?: true;
}

export interface RecycleEntryInput { characterId: string; characterName: string; part: RecycleEntryKind; count: number; label: string; memories?: boolean; itemAt?: number }
export type RecycleSummaryView = RecycleSummary;
/** I-144: an entry's two files exactly as they are on disk (base64), for carrying it inside another entry and back. */
export interface RecycleRawEntry { meta: string; data: string }

/**
 * I-144: called before an entry is deleted for good (it expired, or 「永久删除」), with its data. An entry whose removed thing still lives
 * elsewhere (the moving memory stays in its own list after "删掉这一件") finishes the deletion there. Throwing keeps the entry for the next try.
 */
export type RecycleFinalize = (summary: RecycleSummaryView, data: unknown) => Promise<void>;

/** Character ids are card UUIDs; anything else gets a fixed-length folder name that cannot leave the bin. */
export function recycleCharacterFolder(characterId: string): string {
  return /^[A-Za-z0-9-]{1,64}$/.test(characterId) ? characterId.toLowerCase()
    : `c-${Buffer.from(characterId, 'utf8').toString('hex').slice(0, 56)}`;
}
const characterFolder = recycleCharacterFolder;

function validMeta(value: unknown): EntryMeta | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const meta = value as Record<string, unknown>;
  const version = meta.version === 1 || meta.version === 2 ? meta.version : null;
  const parts = version === 1 ? V1_PARTS : version === 2 ? [...V1_PARTS, ...V2_PARTS] : [];
  if (!version || typeof meta.id !== 'string' || !UUID.test(meta.id) || typeof meta.characterId !== 'string' || !meta.characterId
    || meta.characterId.length > 256 || typeof meta.characterName !== 'string' || !parts.includes(meta.part as RecycleEntryKind)
    || !Number.isSafeInteger(meta.count) || (meta.count as number) < 0 || typeof meta.label !== 'string'
    || !Number.isSafeInteger(meta.deletedAt) || (meta.deletedAt as number) < 0
    || (meta.memories !== undefined && typeof meta.memories !== 'boolean')
    || (meta.itemAt !== undefined && (version !== 2 || !Number.isSafeInteger(meta.itemAt) || (meta.itemAt as number) < 0))) return null;
  return { version, id: meta.id.toLowerCase(), characterId: meta.characterId, characterName: meta.characterName.slice(0, 80),
    part: meta.part as RecycleEntryKind, count: meta.count as number, label: meta.label.slice(0, 80), deletedAt: meta.deletedAt as number,
    ...(meta.memories !== undefined ? { memories: meta.memories as boolean } : {}), ...(meta.itemAt !== undefined ? { itemAt: meta.itemAt as number } : {}),
    ...(meta.ruled === true ? { ruled: true as const } : {}) };
}

/** Also when Windows is ending the session: what the user just asked of the bin is done (2026-12-25-more-quitrest.md). */
async function writeAtomic(file: string, data: string | Buffer): Promise<void> {
  await makeFolder(path.dirname(file), lastWrites, 0o700);
  await atomicWriteFile(file, data);
}

export function retentionDays(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < RECYCLE_MIN_DAYS || (value as number) > RECYCLE_MAX_DAYS)
    throw new Error(`回收站保留天数只能是 ${RECYCLE_MIN_DAYS}～${RECYCLE_MAX_DAYS} 的整数。`);
  return value as number;
}

/** Identity before removal, without reading the payload. A missing identity cannot authorize a later unlink. */
async function dataIdentity(file: string): Promise<string | null> {
  const s = await lastWrites.run(() => lstat(file, { bigint: true }), () => lstatSync(file, { bigint: true }));
  if (!s.isFile() || !s.ino) return null;
  return [s.dev, s.ino, s.birthtimeNs, s.mtimeNs, s.size].join('/'); // not ctime: a program that only touches the attributes leaves the same file
}

export class MemoryRecycleBin {
  private readonly unfinished = new Map<string, { folder: string; identity: string }>();
  private entries = new Map<string, EntryMeta>();
  private days = RECYCLE_DEFAULT_DAYS;
  /** The retention was read from settings.json (or none was saved) at least once; see load(). */
  private daysKnown = false;
  /** What was already in the bin when the days were shortened stays its old time (recycle/retention.ts). */
  private kept: KeptRule[] = [];
  /** `days` in settings.json while it is longer than the chosen number: what an older build shows and promises (else 0). */
  private shown = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private loaded = false;
  /** A partial list may still show readable entries. It must never stand for all holders or all promises. */
  private complete = false;
  private heldIds = new Set<string>();
  private unknownIds = new Set<string>();
  private unreadableFolders = new Set<string>();
  private occupiedPaths = new Set<string>();
  private possibleHolders = new Map<string, string[]>();
  private retry?: () => void;
  private attempts = 0;
  /** Entries the user found back or deleted for good: a deleted character's entry that carries one (rawEntries) does not bring it back again. `overList`: also after a restart. */
  private readonly over = new Set<string>();
  private readonly overList: OverList;
  readonly directory: string;
  /** I-144: set once by the host (electron/memory/recycle-wiring.ts); see RecycleFinalize. */
  finalize: RecycleFinalize | null = null;
  /** Set once by the host: what an entry may no longer hold (recycle/listen-taken.ts); null: nothing has to leave it. */
  cleaner: ((part: RecycleEntryKind, data: unknown) => CleanedEntry | null) | null = null;
  /** The entries put in during this run: only they can hold what is known to be wrong later in it. */
  private readonly fresh = new Set<string>();
  /** A clean() that could not write yet: tried again before anything is read, and at the next purge. */
  private unclean = false;
  /** Entries whose data was cleaned while their small file could not be written: the count in the list is made right in this run. */
  private readonly recount = new Set<string>();

  constructor(profileDirectory: string, private readonly now: () => number = Date.now, private readonly changed?: () => void) {
    this.directory = path.join(profileDirectory, RECYCLE_DIRECTORY);
    this.overList = new OverList(this.directory, writeAtomic);
  }

  get retentionDays(): number { return this.days; }
  /** False until load() finished: nothing can be put in (a deletion then keeps everything where it is). */
  get ready(): boolean { return this.loaded; }

  /** Reads the retention setting and every entry's small file (never the data), then removes what has expired. */
  load(): Promise<void> {
    return this.serial(async () => {
      this.attempts = 0;
      await this.scan(true);
      this.loaded = true;
      await this.overList.load();
      for (const ended of this.overList.ids()) this.over.add(ended);
      this.keepPresent();
      await this.purgeNow();
    });
  }

  private retryAfter(ms: number, run: () => void): () => void {
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return () => clearTimeout(timer);
  }

  private schedule(): void {
    if (this.complete) {
      this.retry?.(); this.retry = undefined; this.attempts = 0;
      return;
    }
    if (this.retry || this.attempts >= 3) return;
    const cancel = this.retryAfter([500, 1500, 4000][this.attempts++], () => {
      void this.serial(async () => {
        if (this.retry !== cancel) return;
        this.retry = undefined;
        await this.scan();
        await this.cleanNow();
        await this.purgeNow();
        this.notify();
      }).catch(() => { /* No unbounded loop on a failing disk. */ });
    });
    this.retry = cancel;
  }

  private async namesIn(folder: string): Promise<string[]> { return (await namesFirst(path.join(this.directory, folder))).map(entry => entry.name); }

  /**
   * Called inside the bin queue. Never publish a half-built map to list(). It comes before what the user asked for is written, so it reads by at-once.ts:
   * when Windows shuts down in the middle, that is still finished.
   */
  private async scan(opening = false): Promise<void> {
    // A blocked root can make its settings look absent. Re-read before trusting a recovered list.
    if (opening || !this.daysKnown || !this.complete) {
      // 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md): no setting saved is the default; a setting that does not read now is
      // not, so the purge below uses the last value known, else the longest any setting allows (never a shorter default that deletes for good).
      try {
        const raw = JSON.parse(await readFirst(path.join(this.directory, 'settings.json')));
        this.days = retentionDays(raw?.chosen ?? raw?.days); this.kept = keptRules(raw?.kept, RECYCLE_MAX_DAYS); this.daysKnown = true;
        this.shown = raw?.chosen === undefined ? 0 : retentionDays(raw.days);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') { this.days = RECYCLE_DEFAULT_DAYS; this.kept = []; this.shown = 0; this.daysKnown = true; }
        else if (!this.daysKnown) this.days = RECYCLE_MAX_DAYS;
      }
    }
    const entries = new Map<string, EntryMeta>(), unknown = new Set<string>();
    const blocked = new Set<string>(), held = new Set<string>();
    let complete = true;
    const pending = new Map<string, string[]>();
    let folders: import('node:fs').Dirent[] = [];
    try { folders = await namesFirst(this.directory); }
    catch (error) { complete = (error as NodeJS.ErrnoException)?.code === 'ENOENT'; if (!complete) blocked.add(''); }
    for (const entry of folders) {
      const folder = entry.name;
      if (folder.includes('.') || !entry.isDirectory()) continue; // characterFolder never emits a dot (settings.json, over.json, temporary files)
      let names: string[];
      try { names = await this.namesIn(folder); } catch { blocked.add(folder); complete = false; continue; }
      pending.set(folder, names);
      const present = new Set(names.map(name => name.toLowerCase()));
      for (const name of names) {
        if (!/^[0-9a-f-]{36}\.json$/i.test(name)) continue;
        const id = name.slice(0, -5).toLowerCase();
        let text: string;
        try { text = await readFirst(path.join(this.directory, folder, name)); }
        catch { held.add(id); complete = false; entries.delete(id); unknown.add(id); continue; }
        let meta: EntryMeta | null = null;
        try { meta = validMeta(JSON.parse(text)); } catch { /* Keep these bytes. */ }
        if (!meta || characterFolder(meta.characterId) !== folder || meta.id !== id || entries.has(id) || unknown.has(id)) {
          entries.delete(id); unknown.add(id);
        } else if (present.has(id + '.data.json')) entries.set(id, meta);
      }
    }
    this.heldIds = held;
    this.unreadableFolders = blocked;
    this.occupiedPaths = new Set(folders.filter(entry => !entry.isDirectory()).map(entry => entry.name));
    this.possibleHolders.clear();
    for (const [folder, names] of pending) {
      const ids = names.filter(name => /^[0-9a-f-]{36}\.json$/i.test(name)).map(name => name.slice(0, -5).toLowerCase());
      this.possibleHolders.set(folder, ids.filter(id => unknown.has(id)));
    }
    this.entries = entries;
    this.keepPresent();
    this.unknownIds = unknown;
    this.complete = complete;
    this.schedule();
    if (opening && complete) for (const [folder, names] of pending) await this.sweep(folder, names);
    if (complete && this.unfinished.size) await this.finishDeletes(pending);
  }

  /** Names and counts only, newest first; `characterId` narrows to one character. */
  summaries(characterId?: string): RecycleSummaryView[] {
    return [...this.entries.values()]
      .filter(meta => !characterId || meta.characterId === characterId)
      .sort((a, b) => b.deletedAt - a.deletedAt)
      .map(meta => this.summary(meta));
  }

  /** Writes the data first, then the small file: an entry is only offered once its data is safely on disk. */
  put(input: RecycleEntryInput, data: unknown): Promise<RecycleSummaryView> {
    return this.serial(async () => {
      this.ready_();
      if (![...V1_PARTS, ...V2_PARTS].includes(input.part)) throw new Error('回收站不收这一种。');
      const version: 1 | 2 = V1_PARTS.includes(input.part) ? 1 : 2;
      const meta: EntryMeta = { version, id: randomUUID(), characterId: input.characterId, characterName: String(input.characterName ?? '').slice(0, 80),
        part: input.part, count: Math.max(0, Math.floor(input.count)), label: String(input.label ?? '').slice(0, 80), deletedAt: Math.floor(this.now()),
        ...(version === 2 && input.memories !== undefined ? { memories: input.memories === true } : {}),
        ...(version === 2 && Number.isSafeInteger(input.itemAt) && (input.itemAt as number) >= 0 ? { itemAt: input.itemAt as number } : {}), ruled: true };
      if (!validMeta(meta)) throw new Error('回收站条目不正确。');
      let left: CleanedEntry | null = null; // known since the copy was made
      try { left = this.cleaner?.(meta.part, data) ?? null; } catch { this.unclean = true; }
      if (left?.empty && meta.part === 'listen-note') throw new Error('这条记录不存在或已经删除。');
      if (left) { data = left.data; meta.count = left.count ?? meta.count; meta.label = left.label ?? meta.label; }
      const folder = path.join(this.directory, characterFolder(meta.characterId));
      await writeAtomic(path.join(folder, `${meta.id}.data.json`), JSON.stringify({ version: 1, id: meta.id, data }));
      try { await writeAtomic(path.join(folder, `${meta.id}.json`), JSON.stringify(meta)); }
      catch (error) { await rm(path.join(folder, `${meta.id}.data.json`), { force: true }).catch(() => {}); throw error; }
      this.entries.set(meta.id, meta); this.fresh.add(meta.id);
      this.notify();
      return this.summary(meta);
    });
  }

  private unavailable(id: unknown, meta?: EntryMeta): Error {
    if (meta) {
      if (!this.complete) return new Error('这一项已到期，不能找回。回收站里有些内容现在读不到，到期清理已暂停，这一项还在。');
      return new Error('这一项已到期，不能找回，还没清理。');
    }
    if (typeof id === 'string' && UUID.test(id)) {
      const key = id.toLowerCase();
      if (this.heldIds.has(key)) return new Error('这一项现在读不到，东西还在，过一会儿再试。');
      if (this.unknownIds.has(key)) return new Error('回收站里这一项的数据不完整，原文件已保留。');
      if (this.unreadableFolders.size) return new Error('回收站里有些内容现在读不到，暂时无法确认这一项还在不在。请过一会儿再试。');
    }
    return new Error('回收站里没有这一项（可能已经找回或到期清理了）。');
  }

  /** The host needs the owner before dispatching. A missing row may simply have been held on the last scan. */
  async forPress(id: unknown, restore: boolean): Promise<RecycleSummaryView> {
    const key = typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : '';
    const known = this.entries.get(key);
    if (known && (!restore || !this.expired(known))) return this.summary(known);
    return this.serial(async () => {
      this.ready_();
      await this.scan();
      const meta = this.entries.get(key);
      if (!meta || (restore && this.expired(meta))) throw this.unavailable(id, meta);
      return this.summary(meta);
    });
  }

  private recountRaw(entries: Map<string, EntryMeta>): Promise<boolean> {
    return repairListenSummaries(entries, this.recount, meta => this.readData(meta),
      meta => path.join(this.directory, characterFolder(meta.characterId), meta.id + '.json'), writeAtomic);
  }
  /** Something put in during this run may not stay after all (`cleaner`): it leaves the entry on the disk, and an entry with nothing else in it goes. */
  clean(): Promise<void> { return this.serial(async () => { this.unclean = true; await this.cleanNow(); }); }
  /** An entry's data as it may stay by now: something can turn out to have to go after it was read. */
  asKnown<T>(part: RecycleEntryKind, data: T): T {
    try { return (this.cleaner?.(part, data)?.data as T | undefined) ?? data; } catch { return data; } // not whole: whoever puts it back says so
  }
  private async cleanNow(): Promise<void> {
    if (this.recount.size && await this.recountRaw(this.entries)) this.notify();
    if (!this.unclean || !this.cleaner) return;
    let left = false, changed = false;
    for (const id of this.fresh) {
      const meta = this.entries.get(id);
      if (!meta) { if (this.unknownIds.has(id) || this.unreadableFolders.size) left = true; else this.fresh.delete(id); continue; } // it may be there and only not read now: looked through once it is
      if (!HEARD_ENTRIES.includes(meta.part)) continue;
      try {
        const next = this.cleaner(meta.part, await this.readData(meta));
        if (!next) continue;
        if (next.empty) await this.delete(meta); else await this.write(meta, next.data, { ...meta, count: next.count ?? meta.count, label: next.label ?? meta.label });
        changed = true;
      } catch { left = true; }
    }
    this.unclean = left;
    if (changed) this.notify();
  }
  private async write(meta: EntryMeta, data: unknown, next: EntryMeta): Promise<void> {
    const folder = path.join(this.directory, characterFolder(meta.characterId));
    await writeAtomic(path.join(folder, `${meta.id}.data.json`), JSON.stringify({ version: 1, id: meta.id, data }));
    if (meta.part === 'listen-raw') this.recount.add(meta.id);
    await writeAtomic(path.join(folder, `${meta.id}.json`), JSON.stringify(next));
    this.recount.delete(meta.id);
    this.entries.set(meta.id, next);
  }

  /** The removed data of one entry that has not expired. Nothing is removed yet (see `remove`). */
  read(id: unknown): Promise<{ summary: RecycleSummaryView; data: unknown }> {
    return this.serial(async () => {
      this.ready_();
      await this.scan(); await this.cleanNow();
      const meta = typeof id === 'string' && UUID.test(id) ? this.entries.get(id.toLowerCase()) : undefined;
      if (!meta || this.expired(meta)) throw this.unavailable(id, meta);
      return { summary: this.summary(meta), data: this.asKnown(meta.part, await this.readData(meta)) }; // also when it could not be written just now
    });
  }

  /**
   * Part of an entry came back and the rest has to wait (「允许记录」 is off): the entry is left holding only the rest, so the next try brings nothing
   * a second time over what there is by then. Same id and time of deletion; `label` says what is still in it (nothing to count).
   */
  rewrite(id: string, data: unknown, label: string): Promise<void> {
    return this.serial(async () => {
      const meta = this.entries.get(id.toLowerCase());
      if (!meta) return;
      await this.write(meta, data, { ...meta, count: 0, label: label.slice(0, 80) });
      this.notify();
    });
  }

  /**
   * I-144: one character's entries exactly as they are on disk, so a deleted character's entry can carry them (and put them back
   * unchanged when she is found back). Entries that have expired are left to the purge.
   */
  rawEntries(characterId: string): Promise<{ id: string; raw: RecycleRawEntry }[]> {
    return this.serial(async () => {
      this.ready_();
      await this.cleanNow();
      const out: { id: string; raw: RecycleRawEntry }[] = [];
      for (const meta of this.entries.values()) {
        if (meta.characterId !== characterId || this.expired(meta)) continue;
        const folder = path.join(this.directory, characterFolder(meta.characterId));
        out.push({ id: meta.id, raw: { meta: (await readFile(path.join(folder, `${meta.id}.json`))).toString('base64'),
          data: (await readFile(path.join(folder, `${meta.id}.data.json`))).toString('base64') } });
      }
      return out.sort((a, b) => a.id.localeCompare(b.id));
    });
  }

  /** An entry as rawEntries carried it, checked: a valid one of `characterId`, with its data. */
  private carried(characterId: string, raw: RecycleRawEntry): { meta: EntryMeta; metaBytes: Buffer; dataBytes: Buffer } {
    const metaBytes = Buffer.from(String(raw?.meta ?? ''), 'base64'), dataBytes = Buffer.from(String(raw?.data ?? ''), 'base64');
    let meta: EntryMeta | null = null, data: { version?: unknown; id?: unknown } | null = null;
    try { meta = validMeta(JSON.parse(metaBytes.toString('utf8'))); data = JSON.parse(dataBytes.toString('utf8')); } catch { meta = null; }
    if (!meta || meta.characterId !== characterId || data?.version !== 1 || data.id !== meta.id) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    return { meta, metaBytes, dataBytes };
  }

  /**
   * I-144: puts entries carried by rawEntries back, byte for byte, under their own ids and times (one already offered is skipped).
   * Each must be a valid entry of `characterId`. One the user found back or deleted for good since an earlier try does not return. Their time
   * went on while she was in the bin (docs/claude/2026-11-16-i144-recycle-bin.md): one that has expired since goes back in too, and the purge ends it as any other.
   */
  adoptRaw(characterId: string, raws: readonly RecycleRawEntry[]): Promise<number> {
    return this.serial(async () => {
      this.ready_();
      await this.scan();
      let adopted = 0;
      for (const raw of raws) {
        const { meta, metaBytes, dataBytes } = this.carried(characterId, raw);
        if (this.occupiedPaths.has(characterFolder(meta.characterId))) continue;
        if (this.unreadableFolders.has('') || this.unreadableFolders.has(characterFolder(meta.characterId)) || this.unknownIds.has(meta.id)) continue;
        if (this.entries.has(meta.id) || this.over.has(meta.id)) continue;
        const folder = path.join(this.directory, characterFolder(meta.characterId));
        await writeAtomic(path.join(folder, `${meta.id}.data.json`), dataBytes);
        try { await writeAtomic(path.join(folder, `${meta.id}.json`), metaBytes); }
        catch (error) { await rm(path.join(folder, `${meta.id}.data.json`), { force: true }).catch(() => {}); throw error; }
        this.entries.set(meta.id, meta); this.fresh.add(meta.id);
        adopted++;
      }
      if (adopted) this.notify();
      return adopted;
    });
  }

  /** Whether each of these is as it should be: in the bin again as it was carried (its time over or not), or gone by the user's own hand. One that does not read is not. */
  settled(characterId: string, raws: readonly RecycleRawEntry[]): Promise<boolean> {
    return this.serial(async () => {
      for (const raw of raws) {
        const { meta, metaBytes, dataBytes } = this.carried(characterId, raw);
        if (this.unknownIds.has(meta.id)) return false;
        if (this.over.has(meta.id)) continue;
        const file = path.join(this.directory, characterFolder(meta.characterId), meta.id);
        if (!this.entries.has(meta.id) || !(await readFile(`${file}.json`)).equals(metaBytes) || !(await readFile(`${file}.data.json`)).equals(dataBytes)) return false;
      }
      return true;
    }).catch(() => false);
  }

  /**
   * I-021 删除一致性: a move that did not finish (the memories stayed where they were, electron/memory/recoverable-forget.ts). The entry
   * stops being offered at once, then both of its files go; whatever cannot be removed now is cleared at the next load.
   */
  discard(id: string): Promise<void> {
    return this.serial(async () => {
      const meta = this.entries.get(String(id).toLowerCase());
      if (!meta) return;
      this.entries.delete(meta.id);
      this.notify();
      const folder = path.join(this.directory, characterFolder(meta.characterId));
      const results = await Promise.allSettled([removeWhole(path.join(folder, `${meta.id}.json`)), removeWhole(path.join(folder, `${meta.id}.data.json`))]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw (failure as PromiseRejectedResult).reason;
    });
  }

  /** After a successful restore the entry leaves the bin; `carried`: it goes into a deleted character's entry, and comes back with her. */
  remove(id: string, carried = false): Promise<void> {
    return this.serial(async () => {
      const meta = this.entries.get(id.toLowerCase());
      if (!meta) return;
      if (carried) await this.delete(meta);
      else {
        try { await this.end(meta); }
        catch (error) {
          // Off the list with its file still held: what came back is back, and the file goes like that of any half-done deletion.
          if (this.entries.has(meta.id)) throw new Error('东西已经找回来了，只是回收站里那一份现在拿不掉，不用再点“找回”。', { cause: error });
        }
      }
      this.notify();
    });
  }

  /**
   * I-144 「永久删除」: only from a window, after the user confirmed twice (the agent channel has no path here). The entry's finalize
   * runs first (see RecycleFinalize); then both files go.
   */
  deleteForGood(id: unknown): Promise<void> {
    return this.serial(async () => {
      this.ready_();
      await this.scan();
      const meta = typeof id === 'string' && UUID.test(id) ? this.entries.get(id.toLowerCase()) : undefined;
      if (!meta) throw this.unavailable(id);
      await this.finalizeEntry(meta);
      try { await this.end(meta); }
      catch (error) {
        this.notify(); // the list is right again whichever of the two files is left
        throw new Error(this.entries.has(meta.id) ? '现在删不掉，这一项还在回收站里，过一会儿再试。'
          : '这一项已经拿掉了，但它的文件还没删干净，可能正被别的程序占着。放开以后会接着删完，不用再点。', { cause: error });
      }
      this.notify();
    });
  }

  /**
   * Changes the days. Shortening deletes nothing: what is in the bin keeps its old date. `now`: the entries the user ticked 「这几项现在就永久删掉」
   * for (a window only); of those, the ones already older than the new days go for good, as 「永久删除」 does.
   */
  setRetentionDays(value: unknown, now: unknown = []): Promise<number> {
    let days: number;
    try { days = retentionDays(value); } catch (error) { return Promise.reject(error); }
    const ticked = (Array.isArray(now) ? now : []).filter((id): id is string => typeof id === 'string').map(id => id.toLowerCase());
    return this.serial(async () => {
      this.ready_();
      await this.scan();
      this.requireComplete();
      const kept = rulesAfter(this.promised(), this.days, days, Math.floor(this.now()), Math.max(0, ...[...this.entries.values()].map(meta => meta.deletedAt)));
      // A version from before `kept` reads only `days` and deletes by it for good: `days` is the longest still in force, `chosen` the user's number.
      const longest = Math.max(days, ...kept.map(rule => rule.days));
      await writeAtomic(path.join(this.directory, 'settings.json'), JSON.stringify({ version: 1, days: longest, ...(kept.length ? { chosen: days, kept } : {}) }));
      this.days = days; this.kept = kept; this.shown = kept.length ? longest : 0; this.daysKnown = true;
      try {
        for (const id of ticked) {
          const meta = this.entries.get(id);
          if (!meta || this.now() <= meta.deletedAt + days * DAY_MS) continue;
          await this.finalizeEntry(meta);
          await this.end(meta);
        }
        await this.purgeNow();
      } finally { this.notify(); }
      return days;
    });
  }

  /** Removes every entry past its retention; returns how many went. */
  purge(): Promise<number> { return this.serial(async () => { this.ready_(); await this.scan(); await this.cleanNow(); return this.purgeNow(); }); }

  private summary(meta: EntryMeta): RecycleSummaryView {
    return { id: meta.id, characterId: meta.characterId, characterName: meta.characterName, part: meta.part, count: meta.count,
      label: meta.label, deletedAt: meta.deletedAt, expiresAt: this.until(meta), ...(meta.memories !== undefined ? { memories: meta.memories } : {}),
      ...(meta.itemAt !== undefined ? { itemAt: meta.itemAt } : {}) };
  }

  private async readData(meta: EntryMeta): Promise<unknown> {
    const file = path.join(this.directory, characterFolder(meta.characterId), `${meta.id}.data.json`);
    let raw: { version?: unknown; id?: unknown; data?: unknown };
    try { raw = JSON.parse(await readFirst(file)); } catch { throw new Error('回收站里这一项的数据读不出来，原文件已保留。'); }
    if (raw?.version !== 1 || raw.id !== meta.id) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    return raw.data;
  }

  private async finalizeEntry(meta: EntryMeta): Promise<void> {
    if (!this.finalize) return;
    let data: unknown;
    try { data = await this.readData(meta); } catch { return; /* Nothing readable to finish; the files still go. */ }
    await this.finalize(this.summary(meta), data);
  }

  private async purgeNow(): Promise<number> {
    if (!this.complete) return 0;
    let removed = 0;
    for (const meta of [...this.entries.values()]) {
      if (!this.expired(meta)) continue;
      try { await this.finalizeEntry(meta); await this.delete(meta); removed++; } catch { /* Tried again at the next purge. */ }
    }
    await this.prune();
    if (removed) this.notify();
    return removed;
  }

  /**
   * I-021 删除一致性: files of one character's folder that no entry can be offered from go, so no copy of what was removed is
   * left behind: a data file without its small file (a crash between the two writes, or a removal half done), a small file
   * without its data (it could never be put back), and a half-written temporary file. An unreadable small file whose data is
   * there is still left untouched.
   */
  private async sweep(folder: string, names: readonly string[]): Promise<void> {
    const present = new Set(names.map(name => name.toLowerCase()));
    for (const name of names) {
      const lower = name.toLowerCase();
      const data = /^([0-9a-f-]{36})\.data\.json$/.exec(lower), small = /^([0-9a-f-]{36})\.json$/.exec(lower);
      if (this.unknownIds.has(lower.slice(0, 36))) continue;
      if (data && this.unfinished.has(data[1])) continue; // a reload of this bin still knows the old identity
      const orphan = (data && !present.has(`${data[1]}.json`)) || (small && !present.has(`${small[1]}.data.json`))
        || /\.json\.(?:\d+\.[0-9a-f]{8}|[0-9a-f-]{36})\.tmp$/.test(lower);
      if (orphan) await rm(path.join(this.directory, folder, name), { force: true }).catch(() => { /* Tried again at the next load. */ });
    }
  }

  /** The user's own hand ended it: written down first when a deleted character's entry may carry it, so a crash in between cannot bring it back. */
  private async end(meta: EntryMeta): Promise<void> {
    const holders = [...this.entries.values()].filter(one => one.part === 'character' && one.characterId === meta.characterId && one.id !== meta.id).map(one => one.id);
    // Same folder only. If its summary later reads as a carrier, a retry must not resurrect this id.
    holders.push(...this.possibleHolders.get(characterFolder(meta.characterId)) ?? []);
    await this.overList.add(meta.id, holders);
    try { await this.delete(meta); }
    catch (error) { if (this.entries.has(meta.id)) await this.overList.takeBack(meta.id); else this.over.add(meta.id); throw error; }
    this.over.add(meta.id);
    await this.prune();
  }

  /** A crash may leave a written marker and the still-present original. Never apply that marker. */
  private keepPresent(): void {
    for (const id of this.entries.keys()) this.over.delete(id);
  }

  private async prune(): Promise<void> {
    if (this.complete) await this.overList.prune(this.entries, this.unknownIds);
  }

  /** In the same queue as adoptRaw. Never repeat finalization or infer intent from an orphan alone. */
  private async finishDeletes(folders: Map<string, string[]>): Promise<void> {
    for (const [id, { folder, identity }] of this.unfinished) {
      const names = folders.get(folder);
      const data = id + '.data.json';
      if (!names?.includes(data) || names.some(name => name.toLowerCase() === id + '.json')) {
        this.unfinished.delete(id);
        continue;
      }
      const file = path.join(this.directory, folder, data);
      try {
        // One attempt per scan. A refused retry must recheck the same file before the next attempt.
        if (await dataIdentity(file) === identity) await lastWrites.run(() => unlink(file), () => unlinkSync(file));
        this.unfinished.delete(id);
      } catch { /* Still held. Keep the original identity for the next complete scan. */ }
    }
  }

  private async delete(meta: EntryMeta): Promise<void> {
    const name = characterFolder(meta.characterId), folder = path.join(this.directory, name);
    const data = path.join(folder, meta.id + '.data.json');
    const identity = await dataIdentity(data).catch(() => null);
    // The small file goes first: an entry is never offered without its data.
    await removeWhole(path.join(folder, `${meta.id}.json`));
    this.entries.delete(meta.id);
    try { await removeWhole(data); }
    catch (error) {
      if (identity) this.unfinished.set(meta.id, { folder: name, identity });
      throw error;
    }
  }

  /** The rules, plus what an older build promised its own entries (those a deleted character carries went before she did): `shown` goes with the next write. */
  private promised(): KeptRule[] {
    const held = [...this.entries.values()].filter(meta => !meta.ruled || meta.part === 'character').map(meta => meta.deletedAt);
    if (this.unknownIds.size) held.push(Math.floor(this.now()));
    return this.shown && held.length ? [...this.kept, { days: this.shown, until: Math.max(...held), old: true }] : this.kept;
  }

  private until(meta: EntryMeta): number {
    const days = daysFor(this.kept, this.days, meta.deletedAt, !meta.ruled);
    return meta.deletedAt + (meta.ruled ? days : Math.max(days, this.shown)) * DAY_MS;
  }
  private expired(meta: EntryMeta): boolean { return this.now() > this.until(meta); }
  private ready_(): void { if (!this.loaded) throw new Error('回收站尚未就绪。'); }
  private requireComplete(): void {
    if (!this.complete) throw new Error('回收站里有些内容现在读不到，到期清理已暂停，保留天数没有改。请过一会儿再试。');
  }
  private notify(): void { try { this.changed?.(); } catch { /* Status only. */ } }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => {});
    return result;
  }
}
