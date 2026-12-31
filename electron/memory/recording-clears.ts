// What 「把已经记下的也删掉」 takes away, written down before the first of it goes (docs/claude/2026-12-25-bin-left.md, 2; 2026-12-25-off-is-not-delete.md). The files
// go one by one (privacy-wiring.ts eraseRecorded); the computer losing power in between would leave some of them, and they were back once the switch is on. The
// next start finishes what this list still has (electron/wiring/ready-wiring.ts, before any store reads its file).
// Turning 「允许记录」 off writes nothing here and deletes nothing. A list an older version left (there, turning it off deleted) is finished the same way: it names
// what that click was taking, which the page had said.
// It only ever finishes: an entry names one file of the kinds below as it was at the click (size and time). A file that has been written since is not that file
// any more and stays. A list this version cannot read deletes nothing and is left where it is. File names and character ids only; no content.
// How far it reaches: every character's and every connection's (the two shared count files: the part of every character).
// 「清空日记」 with her counts is three files too and is written down here the same way (notedDiaryClear); crossed off as soon as the click is
// answered, so only a start after the app stopped in the middle finds it (docs/claude/2026-12-25-night-bin.md).
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../foundation/atomic-file';
import { ofVersion, readKept, readSidecar } from '../foundation/unreadable-file';
import { clearedDiary, compactDiary, diaryState, type StoredDiaryFields } from './diary/diary-data';
import { isDateKey, localDateKey } from './diary/diary-dates';

/**
 * One file as it was at the click; `who`: only this character's part of it goes (「清空日记」, and lists of older versions). A shared file without it:
 * every character's part, nothing else in it. `diary`: a profile file whose diary alone goes, cleared as on that day.
 */
interface Clear { file: string; size: number; mtimeMs: number; who?: string; diary?: string }
export const RECORDING_CLEARS_FILE = 'recording-clears.json';
const MAX = 5000;
const PROFILES = 'user-profiles';
const WHOLE = [/^user-profiles\/(?:upcoming|her-note|moving-memory)-[a-f0-9]{64}\.json$/u, /^user-profiles\/upcoming-marks\.json(?:\.unreadable-\d{1,16})?$/u, /^voiceprint\.json$/u];
const PROFILE = /^user-profiles\/profile-[a-f0-9]{64}\.json$/u;
const SHARED = /^(?:rps|feed-recognition)\.json$/u, HANDS = /^hands\/[A-Za-z0-9_-]{1,100}\.json$/u, WHO = /^[A-Za-z0-9_-]{1,100}$/u;

const listFile = (profile: string): string => path.join(profile, PROFILES, RECORDING_CLEARS_FILE);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
function readClear(value: unknown): Clear | null {
  const item = value as Partial<Clear> | null;
  if (!item || typeof item !== 'object' || typeof item.file !== 'string' || !count(item.size) || !count(item.mtimeMs)) return null;
  const { file, size, mtimeMs, who, diary } = item;
  if (PROFILE.test(file)) return who === undefined && typeof diary === 'string' && isDateKey(diary) ? { file, size, mtimeMs, diary } : null;
  if (diary !== undefined) return null;
  if (SHARED.test(file)) return who === undefined ? { file, size, mtimeMs } : typeof who === 'string' && WHO.test(who) ? { file, size, mtimeMs, who } : null;
  return who === undefined && (HANDS.test(file) || WHOLE.some(kind => kind.test(file))) ? { file, size, mtimeMs } : null;
}
/** The whole list or nothing: one entry that is not ours and none of it is done. */
function readList(value: unknown): Clear[] | null {
  const items = ofVersion(value, 'version')?.items;
  if (!Array.isArray(items) || items.length > MAX) return null;
  const read = items.map(readClear);
  return read.every(item => item !== null) ? read as Clear[] : null;
}
async function writeList(profile: string, items: readonly Clear[]): Promise<void> {
  if (items.length) await atomicWriteFile(listFile(profile), JSON.stringify({ version: 1, items }) + '\n');
  else await rm(listFile(profile), { force: true });
}

const json = async (file: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
/** The characters' parts of a shared file when there is one of theirs (`who`: this one's), or null: also in a file of another version (its store does not write one either). */
const partsOf = (raw: Record<string, unknown>, who?: string): Record<string, unknown> | null => {
  const parts = ofVersion(raw, 'version')?.characters;
  return parts && typeof parts === 'object' && !Array.isArray(parts) && (who === undefined ? Object.keys(parts).length : Object.hasOwn(parts, who)) ? parts as Record<string, unknown> : null;
};
/** A hands file without its promises, or null: none in it, or not a file this version knows (主动's own: electron/initiative/hands/store.ts withoutHandsPromises). */
export type WithoutPromises = (raw: Record<string, unknown>) => Record<string, unknown> | null;
/** The file is still the one that was there at the click. 'gone': not any more; 'unsure': it could not be looked at. */
async function asListed(profile: string, item: Clear): Promise<'same' | 'gone' | 'unsure'> {
  try { const now = await stat(path.join(profile, item.file)); return now.isFile() && now.size === item.size && now.mtimeMs === item.mtimeMs ? 'same' : 'gone'; }
  catch (error) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'gone' : 'unsure'; }
}
const stillThere = async (profile: string, items: readonly Clear[]): Promise<Clear[]> => {
  const left: Clear[] = [];
  for (const item of items) if (await asListed(profile, item) !== 'gone') left.push(item);
  return left;
};

/** What of the clears' files holds something now and was there at `at`. */
async function present(profile: string, at: number, withoutPromises: WithoutPromises, read: (file: string) => Promise<string>): Promise<Clear[]> {
  const names = async (folder: string): Promise<string[]> => { try { return await readdir(path.join(profile, folder)); } catch { return []; } };
  const files = [...(await names(PROFILES)).map(name => `${PROFILES}/${name}`).filter(file => WHOLE.some(kind => kind.test(file))), 'voiceprint.json',
    ...(await names('hands')).map(name => `hands/${name}`).filter(file => HANDS.test(file)), 'rps.json', 'feed-recognition.json'];
  const out: Clear[] = [];
  for (const file of files) try {
    const full = path.join(profile, file), now = await stat(full);
    if (!now.isFile() || Math.floor(now.mtimeMs) > at) continue; // written after the click: not what the click was about
    if (SHARED.test(file) || HANDS.test(file)) {
      let raw: Record<string, unknown> | null = null;
      try { raw = JSON.parse(await read(full)) as Record<string, unknown>; } catch (error) { if (!(error as NodeJS.ErrnoException)?.code) continue; } // damaged: nothing this version can take out
      // One that another program holds is listed too: its store cannot take their parts out now, and may not get to it before the app closes.
      if (raw && !(SHARED.test(file) ? partsOf(raw) : withoutPromises(raw))) continue;
    }
    out.push({ file, size: now.size, mtimeMs: now.mtimeMs });
  } catch { /* gone meanwhile, or nothing this version can read: the store's own clear decides */ }
  return out;
}

/** One read-and-write of a list at a time: two kinds of click write the same file. Held only for that, never while anything is deleted. */
const turns = new Map<string, Promise<void>>();
function inTurn(profile: string, run: () => Promise<void>): Promise<void> {
  const next = (turns.get(listFile(profile)) ?? Promise.resolve()).then(run).catch(() => undefined);
  turns.set(listFile(profile), next);
  return next;
}
const sameClear = (a: Clear, b: Clear): boolean => a.file === b.file && a.who === b.who && a.size === b.size && a.mtimeMs === b.mtimeMs;

/**
 * 「清空日记」 with her counts (recycle/clear-diary-wiring.ts). Written down before `run` takes the first of them; crossed off when it is over,
 * done or refused (refused: the user is told nothing was deleted, so nothing may be left owed). The bin has all three by then.
 */
export async function notedDiaryClear<T>(profile: string, of: { scopeId: string; characterId: string }, run: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const mine: Clear[] = [];
  await inTurn(profile, async () => {
    const before = await readKept(listFile(profile), readList);
    if (before.held) return; // a list that cannot be opened is not written over
    for (const file of [`${PROFILES}/profile-${of.scopeId}.json`, 'rps.json', 'feed-recognition.json']) try {
      const full = path.join(profile, file);
      if (SHARED.test(file) && !partsOf(await json(full), of.characterId)) continue;
      const found = await stat(full);
      mine.push({ file, size: found.size, mtimeMs: found.mtimeMs, ...(SHARED.test(file) ? { who: of.characterId } : PROFILE.test(file) ? { diary: localDateKey(now()) } : {}) });
    } catch { /* not there, or not readable: nothing of it can be finished later */ }
    const items = [...before.value ?? [], ...mine];
    if (mine.length && items.length <= MAX) await writeList(profile, items);
  });
  try { return await run(); }
  finally {
    await inTurn(profile, async () => {
      const read = await readSidecar(listFile(profile), readList);
      if (read.state !== 'read') return;
      // A list that cannot be written shorter goes whole: better something left than something deleted that the user was told is still there.
      await writeList(profile, read.value.filter(item => !mine.some(other => sameClear(other, item)))).catch(() => rm(listFile(profile), { force: true }));
    });
  }
}

/** A profile file with its diary cleared as 「清空日记」 does it; null: not a file this version knows. */
function withoutDiary(raw: Record<string, unknown>, day: string): Record<string, unknown> | null {
  if (!ofVersion(raw, 'version') || raw.version !== 1 || typeof raw.revision !== 'number') return null;
  const { diary: _diary, diaryBlocked: _blocked, diaryAttempts: _attempts, ...profile } = raw;
  return { ...profile, ...compactDiary(clearedDiary(diaryState(raw as StoredDiaryFields), day)), revision: raw.revision + 1 };
}

export class RecordingClears {
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly profile: string, private readonly needs: {
    withoutPromises: WithoutPromises;
    read?(file: string): Promise<string>;
    now?: () => number;
  }) {}

  /**
   * The user chose to delete: the list is on the disk (or could not be written) before `run` deletes anything; what went is crossed off. Resolves to how many
   * files are still there (held open by something else): the next start tries those again.
   */
  erase(run: () => Promise<unknown>): Promise<number> {
    const at = (this.needs.now ?? Date.now)();
    let left = 0;
    return this.step(async () => {
      let items: Clear[] = [], held = false;
      await inTurn(this.profile, async () => {
        const before = await readKept(listFile(this.profile), readList).catch(() => ({ held: true as const, value: null }));
        held = !!before.held;
        items = await present(this.profile, at, this.needs.withoutPromises, this.needs.read ?? (file => readFile(file, 'utf8')));
        // What an earlier click could not take away stays owed.
        for (const item of await stillThere(this.profile, before.value ?? [])) if (!items.some(other => other.file === item.file)) items.push(item);
        if (!before.held && items.length <= MAX && (items.length || before.value)) await writeList(this.profile, items).catch(() => undefined); // no list: it is still what was asked for
      });
      await Promise.resolve().then(run).catch(() => undefined);
      left = (await stillThere(this.profile, items)).length;
      if (!held) await inTurn(this.profile, () => this.crossOff());
    }).then(() => left);
  }
  private async crossOff(): Promise<void> {
    const read = await readSidecar(listFile(this.profile), readList);
    if (read.state !== 'read') return;
    const left = await stillThere(this.profile, read.value);
    if (left.length !== read.value.length || !left.length) await writeList(this.profile, left);
  }
  private step(run: () => Promise<void>): Promise<void> { return this.queue = this.queue.then(run).catch(() => undefined); }
  settled(): Promise<void> { return this.queue; }
}

/** At the start, before any store of these files is read: what the list still has goes now. Whether the switch is on again makes no difference: it is what was there at the click. */
export async function finishRecordingClears(profile: string, withoutPromises: WithoutPromises, remove: (file: string) => Promise<void> = file => rm(file, { force: true })): Promise<void> {
  try {
    const read = await readSidecar(listFile(profile), readList);
    if (read.state !== 'read') return; // none; or one that cannot be read: nothing is deleted, and it stays
    const left: Clear[] = [];
    for (const file of new Set(read.value.map(item => item.file))) {
      const items = read.value.filter(item => item.file === file), same: Clear[] = [];
      for (const item of items) { const state = await asListed(profile, item); if (state === 'same') same.push(item); else if (state === 'unsure') left.push(item); }
      if (!same.length) continue;
      const full = path.join(profile, file);
      try {
        if (SHARED.test(file)) {
          const raw = await json(full);
          for (const { who } of same) { const parts = partsOf(raw, who); if (parts) for (const id of who === undefined ? Object.keys(parts) : [who]) delete parts[id]; }
          await atomicWriteFile(full, JSON.stringify(raw) + '\n');
        } else if (HANDS.test(file)) {
          const kept = withoutPromises(await json(full));
          if (kept) await atomicWriteFile(full, JSON.stringify(kept) + '\n');
        } else if (PROFILE.test(file)) {
          const next = withoutDiary(await json(full), same[0]!.diary!);
          if (next) await atomicWriteFile(full, JSON.stringify(next) + '\n');
        } else await remove(full);
      } catch { left.push(...same); } // held open by something else: the next start tries again
    }
    await writeList(profile, left);
  } catch { /* the start goes on; the list is still there */ }
}
