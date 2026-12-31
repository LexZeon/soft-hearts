// I-144 回收站：完整复原. Every row of the data map
// that says recycle: 'take' (electron/foundation/data-map.ts) has one port here: `capture` copies what the store holds for a character (or
// one of her connections) without changing anything, `remove` takes it out of the store, `restore` writes a capture back exactly. A
// deletion captures every row first, writes the bin entry, and only then removes; finding back restores every row. The registry type is
// made from the table, so a 'take' row without all three does not compile.
// Helpers for the two shapes the stores have: one file (or folder) per character or connection, copied byte for byte; and one shared
// file keyed by character, where the character's part goes back at the place it was.
// No Electron import.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MemoryScope } from '../../../shared/memory/memory';
import type { RecycleId } from '../../foundation/data-map';
import { flushFile } from '../../foundation/atomic-file';
import type { ForgetAround } from '../../foundation/keyed-part';
import type { ExchangePort } from './one-step';
export { putKeyed, putListed, takeKeyed, takeListed, type KeyedPart, type ListedPart } from '../../foundation/keyed-part';

/**
 * Called by a port with what the store holds at the very moment it goes (or is written over), in capture's shape, as part of the same step of that store; it
 * throws when the bin does not have exactly that, and then nothing is changed (one-step.ts takeKept, putKept).
 */
export type MomentCheck = (now: unknown) => void;

/** One store's part of a recycle entry, for a target of type T (a connection scope, or a character id). */
export interface RecyclePortOf<P extends 'scope' | 'character', T> {
  readonly per: P;
  /** `restore` adds hers to what is there and writes over nothing: what she has by then is not moved into the bin first (character.ts). */
  readonly adds?: boolean;
  /** What the store holds for the target now, as JSON-able data (bytes as base64); null/undefined when nothing. Changes nothing. */
  capture(target: T): Promise<unknown>;
  /** Takes it out of the store (after the bin entry is safely written). captured: what capture returned. */
  remove(target: T, captured: unknown, check?: MomentCheck): Promise<unknown>;
  /** Writes a capture back exactly. `check` is asked only by a store where that writes over what is there (one that only adds back loses nothing). */
  restore(target: T, captured: unknown, check?: MomentCheck): Promise<void>;
  /** Asked before a finding back writes anything, when the target is not there: throws when this row cannot take another. */
  room?(): void;
  /** Nothing of the target to keep: lets go of what a running store holds of it in memory only. */
  drop?(target: T): Promise<unknown>;
  /** Asked before anything of hers is taken: opens what could not be opened, and throws (nothing is deleted then) when it still cannot be. */
  ready?(target: T): Promise<unknown>;
  /** Whether what was kept is back, for a port where reading the same bytes is not the question (a place in a shared list, a key another card shares). */
  isBack?(target: T, kept: unknown): Promise<boolean>;
}
export type ScopePort = RecyclePortOf<'scope', MemoryScope>;
export type CharacterPort = RecyclePortOf<'character', string>;
export type RecyclePort = ScopePort | CharacterPort;

/** The rows that ride in the profile part's entry with the registry's own port: exchanged in one step of their store's queue (one-step.ts). */
export type ExchangedRow = 'upcoming-plans' | 'period-reviews' | 'her-note' | 'moving-memory';
/** Every 'take' row of the data map. null: that store is not running in this session (nothing of it to keep or put back now). */
export type RecycleRegistry = { readonly [K in RecycleId]: (K extends ExchangedRow ? ScopePort & ExchangePort : RecyclePort) | null };

// ---- one file (or a folder of files) per character or connection: byte for byte ----

/** Files by their path relative to the store's root (always '/'), contents in base64. */
export interface CapturedFiles { files: Record<string, string> }

const SAFE_SEGMENT = /^[^\\/:*?"<>|\0]{1,200}$/;
export function insideRoot(root: string, relative: string): string {
  const segments = relative.split('/');
  if (!segments.length || segments.some(segment => !SAFE_SEGMENT.test(segment) || segment === '.' || segment === '..')) throw new Error('回收站里的文件名不正确。');
  const full = path.join(root, ...segments);
  if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full))) throw new Error('回收站里的文件名不正确。');
  return full;
}

/** The two disk steps below, in one place so that a test can make them fail the way a full or locked disk does. */
export const binDisk = { write: writeFile, rename };

/** Writes bytes to a temporary beside the file (the folder is made when missing) and resolves to it; a write that fails leaves nothing behind. */
export async function stageBytes(file: string, bytes: Buffer): Promise<string> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try { await binDisk.write(temporary, bytes, { flag: 'wx', mode: 0o600 }); }
  catch (error) { await rm(temporary, { force: true }).catch(() => {}); throw error; }
  await flushFile(temporary); // L-02: what comes back from the bin is on the disk before its name is
  return temporary;
}
/** The staged bytes take the file's name (and its place). */
export async function placeBytes(temporary: string, file: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try { await binDisk.rename(temporary, file); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(String(code)) || attempt >= 5) {
        await rm(temporary, { force: true }).catch(() => {});
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}
/** Writes bytes beside the file and renames it into place (the folder is made when missing). */
export async function writeBytesAtomic(file: string, bytes: Buffer): Promise<void> { await placeBytes(await stageBytes(file, bytes), file); }

/**
 * What lives at `rel` (a file, or every file below a folder), relative to `root`: null when nothing is there. Read failures other than a
 * missing file reject, so a deletion never goes ahead with a copy that is short of something.
 */
export async function captureFiles(root: string, rels: readonly string[]): Promise<CapturedFiles | null> {
  const files: Record<string, string> = {};
  const walk = async (rel: string): Promise<void> => {
    const full = insideRoot(root, rel);
    let names: string[] | null = null;
    try { names = await readdir(full); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return;
      if (code !== 'ENOTDIR') throw error;
    }
    if (names) { for (const name of names.sort()) if (!name.endsWith('.tmp')) await walk(`${rel}/${name}`); return; }
    try { files[rel] = (await readFile(full)).toString('base64'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  };
  for (const rel of rels) await walk(rel);
  return Object.keys(files).length ? { files } : null;
}

/**
 * Writes captured files back byte for byte. Only names that `allowed` accepts (the store's own names for this target) are written;
 * anything else in the capture is refused, so a bin file can never write elsewhere.
 */
export async function restoreFiles(root: string, captured: unknown, allowed: (rel: string) => boolean): Promise<void> {
  for (const [rel, base64] of capturedEntries(captured, allowed)) await writeBytesAtomic(insideRoot(root, rel), Buffer.from(base64, 'base64'));
}
/** The captured files, checked: every one a string under a name `allowed` accepts. Throws (and nothing has been touched yet) when the capture is not whole. */
export function capturedEntries(captured: unknown, allowed: (rel: string) => boolean): [string, string][] {
  const files = (captured as CapturedFiles | null)?.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
  const entries = Object.entries(files);
  for (const [rel, base64] of entries) if (typeof base64 !== 'string' || !allowed(rel)) throw new Error('回收站里这一项的数据不完整，原文件已保留。');
  return entries as [string, string][];
}

/** The step of a store that is not running in this session: nothing is queued, so the files are simply taken out. */
export const plainForget = (root: string, rels: readonly string[]) => async (around?: ForgetAround): Promise<void> => {
  await around?.before?.(); await removeFiles(root, rels); await around?.after?.();
};
/** Removes the files or folders (missing is fine). */
export async function removeFiles(root: string, rels: readonly string[]): Promise<void> {
  for (const rel of rels) await rm(insideRoot(root, rel), { recursive: true, force: true });
}

/** A rel path under `folder` whose name is any one file (`folder/<name>`), or exactly one of `names`. */
export function allowedRels(names: readonly string[], folders: readonly string[] = []): (rel: string) => boolean {
  return rel => names.includes(rel) || folders.some(folder => rel.startsWith(`${folder}/`) && !rel.slice(folder.length + 1).includes('/'));
}

/**
 * A port for a store that keeps one file (or folder) per target and may hold it in memory: capture copies the files byte for byte;
 * remove is the store's own forget; restore first checks the capture is whole (a broken one throws before anything is removed: "原文件已保留"
 * is true), then runs the store's forget (or `putBack`, when forgetting does more than drop the file) with the writing as its last part, so no copy
 * held there is left to write over what comes back and no save lands in between; then `reloaded`.
 */
export function filesPort<P extends 'scope' | 'character', T extends (P extends 'scope' ? MemoryScope : string)>(per: P, options: {
  root: () => string;
  /** The target's files and folders, relative to root ('/'-separated). */
  rels(target: T): string[];
  /** Folders whose direct files belong to the target (our-things/<id>/…). */
  folders?(target: T): string[];
  /** The store's forget: `around.before` and `around.after` run inside the same step of its write queue. */
  remove(target: T, around?: ForgetAround): Promise<unknown>;
  /** Instead of remove when the files come back: what is held is dropped, `before` runs, then `after` writes, as one step of the store's queue. */
  putBack?(target: T, around: Required<ForgetAround>): Promise<unknown>;
  reloaded?(target: T): Promise<unknown> | unknown;
}): RecyclePortOf<P, T> {
  const now = (target: T) => captureFiles(options.root(), [...options.rels(target), ...(options.folders?.(target) ?? [])]);
  return {
    per,
    capture: now,
    remove: (target, _captured, check) => options.remove(target, check && { before: async () => check(await now(target)) }),
    restore: async (target, captured, check) => {
      const allowed = allowedRels(options.rels(target), options.folders?.(target) ?? []);
      capturedEntries(captured, allowed); // a capture that is not whole stops here, before anything is removed
      let written = false;
      const write = async () => { await restoreFiles(options.root(), captured, allowed); written = true; };
      await (options.putBack ?? options.remove)(target, { before: async () => { check?.(await now(target)); }, after: write });
      if (!written) await write(); // a store that knows nothing of `around`: written after its step, as before
      await options.reloaded?.(target);
    },
  };
}
