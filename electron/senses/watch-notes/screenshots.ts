// I-048: the screenshot cache. A captured frame is kept on disk for a short time (knobs.notes.screenshotMinutes, the user's 30 minutes of
// 2026-11-07). The description uses the in-memory picture. With 「关掉屏幕共享就马上删截图」 ticked (off as shipped)
// they all go at once (`deleteAll`). Files live only under the directory
// given (a folder per character); the age is in the file name, so expiry follows the injected clock. The frame is the data URL text, written
// with the repo's atomic writer.
//
// The privacy page says how long they stay (docs/claude/2026-12-25-privacy-promises.md), so: quitting deletes them all (`close`), and what a
// crash or a power cut left goes at the very start of the next run, watching together or not (`clearLeftScreenshots`). Everything deleted here
// is a plain file with this cache's own name, in a real folder: a folder that is a link is neither written into nor followed, and nothing
// is ever removed recursively. Windows ending the session is a quit where nothing asked of the disk comes back: there it is done within the call.

import { lstatSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { lstat, mkdir, readdir, rm, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { lastWrites } from '../../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { characterKey } from '../../memory';
import { WATCH_TIMELINE_KNOBS, type WatchTimelineKnobs } from '../../../shared/behaviors/watch-timeline/knobs';

export const SCREENSHOT_FOLDER = 'watch-screens';
const MAX_CHARS = 12_000_000;
const ID = /^[A-Za-z0-9_-]{1,64}$/u;
const FILE = /^(\d{1,15})_([A-Za-z0-9_-]{1,64})\.frame$/u;
/** A frame, or what an interrupted write of one left (electron/foundation/atomic-file.ts: the name, a UUID, .tmp). */
const OURS = /^(\d{1,15})_[A-Za-z0-9_-]{1,64}\.frame(?:\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp)?$/u;
/** A capture time this far ahead of the clock: the clock was set back, so its age is not known and it goes. */
const AHEAD_MS = 60_000;
/** Another program holds the file for a moment (a virus scanner): asked again this often. */
const HELD_WAITS_MS = [50, 150, 400] as const;
/** A frame that could not go when sharing went off is asked again after these, then every last one of them until it is gone. */
const AGAIN_MS = [500, 2_000, 10_000, 30_000] as const;

/** A folder of its own, not a link to somewhere else (a Windows junction is a link here too). */
async function realFolder(folder: string): Promise<boolean> {
  try { return (await lstat(folder)).isDirectory(); } catch { return false; }
}
/** Deletes this cache's own files directly in `folder` for which `gone` says yes, then the folder when it is empty. Returns how many frames went. */
async function removeOurs(folder: string, gone: (at: number) => boolean): Promise<number> {
  if (!await realFolder(folder)) return 0;
  let names: string[], removed = 0;
  try { names = await readdir(folder); } catch { return 0; }
  await Promise.all(names.map(async name => { // together: held files do not add up their waits while the app is quitting
    const match = OURS.exec(name), file = path.join(folder, name);
    if (!match || !gone(Number(match[1]))) return;
    try { if (!(await lstat(file)).isFile()) return; } catch { return; }
    if (await removeFile(file) && FILE.test(name)) removed++;
  }));
  await rmdir(folder).catch(() => { /* something is still in it */ });
  return removed;
}
async function removeFile(file: string): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try { await rm(file, { force: true }); return true; }
    catch { if (attempt >= HELD_WAITS_MS.length) return false; }
    await new Promise<void>(resolve => { setTimeout(resolve, HELD_WAITS_MS[attempt]); });
  }
}
/** The same over every character's folder. */
async function removeEverywhere(root: string, gone: (at: number) => boolean): Promise<number> {
  const top = path.join(root, SCREENSHOT_FOLDER);
  if (!await realFolder(top)) return 0;
  let folders: string[], removed = 0;
  try { folders = await readdir(top); } catch { return 0; }
  for (const name of folders) removed += await removeOurs(path.join(top, name), gone);
  await rmdir(top).catch(() => { /* a folder is still in it */ });
  return removed;
}

const deleteNow = (file: string): void => rmSync(file, { force: true });
const folderNow = (folder: string): boolean => { try { return lstatSync(folder).isDirectory(); } catch { return false; } };

/** Within the call: all of them, or only one folder's, or only those for whose capture time `gone` says yes. `held`: files somebody else would not let go. */
function removeAllAtOnce(root: string, unlink: (file: string) => void, only: { folder?: string; gone?: (at: number) => boolean } = {}): { removed: number; held: string[] } {
  const top = path.join(root, SCREENSHOT_FOLDER);
  const tried = (act: () => unknown): boolean => { try { act(); return true; } catch { return false; } };
  const inside = (folder: string): string[] => { try { return folderNow(folder) ? readdirSync(folder) : []; } catch { return []; } };
  const held: string[] = [];
  let removed = 0;
  for (const folder of inside(top).map(name => path.join(top, name))) {
    if (only.folder && folder !== only.folder) continue;
    let took = false;
    for (const name of inside(folder)) {
      const file = path.join(folder, name), match = OURS.exec(name);
      if (!match || only.gone && !only.gone(Number(match[1]))) continue;
      took = true;
      if (!tried(() => { if (lstatSync(file).isFile()) unlink(file); })) held.push(file);
      else if (FILE.test(name)) removed++;
    }
    // A pick by age leaves folders it took nothing from: one may have just been made for a frame on its way.
    if ((took || !only.gone) && folderNow(folder)) tried(() => rmdirSync(folder)); // something else is still in it, or it is a link: it stays
  }
  if (!only.gone && folderNow(top)) tried(() => rmdirSync(top));
  return { removed, held };
}

/** At the start of a run, before anything is watched: whatever the last one left behind (it crashed, or the power went). Never throws. */
export function clearLeftScreenshots(directory: string): Promise<number> { return removeEverywhere(directory, () => true).catch(() => 0); }

export class ScreenshotCache {
  constructor(
    private readonly root: string,
    private readonly now: () => number,
    private readonly knobs: WatchTimelineKnobs['notes'] = WATCH_TIMELINE_KNOBS.notes,
    private readonly write: AtomicFileWriter = atomicWriteFile,
    private readonly unlink: (file: string) => void = deleteNow,
  ) {}

  private closed = false;
  /** How many times all were deleted at once: a frame whose writing began before the last time does not stay. */
  private offs = 0;
  /** The same per character's folder, for forgetting. */
  private readonly forgets = new Map<string, number>();
  /** The latest time the clock has shown this run. */
  private latest = -Infinity;
  /** Frames that had to go then and could not yet. By name, so one kept afterwards is never among them. */
  private readonly held = new Set<string>();
  private again: ReturnType<typeof setTimeout> | null = null;
  private readonly writing = new Set<Promise<void>>();

  private folder(characterId: string): string { return path.join(this.root, SCREENSHOT_FOLDER, characterKey(characterId)); }
  private expired(at: number): boolean { const age = this.now() - at; return age >= this.knobs.screenshotMinutes * 60_000 || age < -AHEAD_MS; }

  /** The clock went back further than the tolerance: the age of nothing kept so far is known, so all of it goes. Returns how many went. */
  private ifClockSetBack(): number {
    const now = this.now();
    if (this.latest - now <= AHEAD_MS) { this.latest = Math.max(this.latest, now); return 0; }
    this.latest = now;
    return this.deleteAll();
  }

  /** Once a second, watching or not: what is past its time goes now. The five-minute sweep() is only the backstop. */
  betweenSweeps(): number {
    const back = this.ifClockSetBack();
    const { removed, held } = removeAllAtOnce(this.root, this.unlink, { gone: at => this.expired(at) });
    this.drop(held);
    return back + removed;
  }

  /** Keep one frame. `at` is when it was captured. False when the id or the frame is not acceptable, or it is already expired. */
  async put(characterId: string, id: string, dataUrl: string, at: number): Promise<boolean> {
    if (!ID.test(id) || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl.length > MAX_CHARS) return false;
    if (this.closed || !Number.isInteger(at) || at < 0 || this.expired(at)) return false;
    this.ifClockSetBack();
    let kept = false;
    const folder = this.folder(characterId), offs = this.offs, forgets = this.forgets.get(folder);
    /** Everything, or everything of this character, went while this one was on its way. */
    const overtaken = () => offs !== this.offs || forgets !== this.forgets.get(folder);
    const job = (async () => {
      await mkdir(folder, { recursive: true });
      if (!await realFolder(path.dirname(folder)) || !await realFolder(folder)) return; // a link: what is written behind it could not be deleted again
      const file = path.join(folder, `${at}_${id}.frame`);
      try { await this.write(file, dataUrl); }
      catch (error) { if (!overtaken()) throw error; return; } // its folder went with the rest
      this.ifClockSetBack();
      if (overtaken() || this.expired(at)) { this.drop([file]); return; }
      kept = true;
    })();
    const settled = job.catch(() => undefined);
    this.writing.add(settled);
    try { await job; } finally { this.writing.delete(settled); }
    return kept;
  }

  /**
   * Every frame of every character goes within this call, so none kept afterwards can be taken with
   * them. What another program holds is asked again until it goes (and at the quit, and at the next start). Never throws.
   */
  deleteAll(): number {
    this.offs++;
    const { removed, held } = removeAllAtOnce(this.root, this.unlink);
    this.drop(held);
    return removed;
  }

  private drop(files: readonly string[]): void {
    for (const file of files) this.held.add(file);
    this.tryHeld(0);
  }

  private tryHeld(round: number): void {
    for (const file of this.held) {
      // A folder swapped for a link meanwhile is not followed: what is behind it is not this cache's.
      try { if (folderNow(path.dirname(path.dirname(file))) && folderNow(path.dirname(file)) && lstatSync(file).isFile()) this.unlink(file); this.held.delete(file); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') this.held.delete(file); }
    }
    if (!this.held.size || this.again || this.closed) return;
    this.again = setTimeout(() => { this.again = null; this.tryHeld(round + 1); }, AGAIN_MS[Math.min(round, AGAIN_MS.length - 1)]);
    this.again.unref?.();
  }

  /** Quitting: nothing more is written, and every frame of every character goes. */
  async close(): Promise<number> {
    this.closed = true;
    if (this.again) clearTimeout(this.again);
    this.again = null;
    if (lastWrites.ending) return removeAllAtOnce(this.root, this.unlink).removed;
    await Promise.all([...this.writing]);
    return removeEverywhere(this.root, () => true);
  }

  private async entries(characterId: string): Promise<{ at: number; id: string; file: string }[]> {
    const folder = this.folder(characterId);
    let names: string[];
    if (!await realFolder(path.dirname(folder)) || !await realFolder(folder)) return [];
    try { names = await readdir(folder); } catch { return []; }
    return names.flatMap(name => { const match = FILE.exec(name); return match ? [{ at: Number(match[1]), id: match[2], file: path.join(folder, name) }] : []; });
  }

  /** Delete everything past its time, in every character's folder (also leftovers of an interrupted write). Returns how many frames went. */
  sweep(): Promise<number> { return removeEverywhere(this.root, at => this.expired(at)); }

  /** One frame goes now (a cancelled description, a refusal). */
  async remove(characterId: string, id: string): Promise<void> {
    if (!ID.test(id)) return;
    const found = (await this.entries(characterId)).find(entry => entry.id === id);
    if (found) this.drop([found.file]);
  }

  /** How many frames are on disk and how big (counts only: for the developer panel and the experience journal). */
  async stats(): Promise<{ files: number; bytes: number }> {
    const top = path.join(this.root, SCREENSHOT_FOLDER);
    let files = 0, bytes = 0, folders: string[];
    try { folders = await readdir(top); } catch { return { files, bytes }; }
    for (const name of folders) {
      let names: string[];
      try { names = await readdir(path.join(top, name)); } catch { continue; }
      for (const file of names) {
        if (!FILE.test(file)) continue;
        try { bytes += (await stat(path.join(top, name, file))).size; files++; } catch { /* gone meanwhile */ }
      }
    }
    return { files, bytes };
  }

  /** Forget: every frame of this character goes now, expired or not, also one still being written. */
  async forget(characterId: string): Promise<void> {
    const folder = this.folder(characterId);
    this.forgets.set(folder, (this.forgets.get(folder) ?? 0) + 1);
    this.drop(removeAllAtOnce(this.root, this.unlink, { folder }).held);
  }
}
