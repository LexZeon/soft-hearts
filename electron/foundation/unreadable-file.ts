// One small JSON file of a feature that is there but cannot be used: it is never taken for "nothing yet" and written over
// (docs/claude/2026-12-24-audit-c637-638-recall.md, 6). Its bytes were read and are not what this version knows (cut in half by a power cut, or
// written by a newer version): it is renamed beside itself (`<name>.unreadable-<time>`) before anything new is written. It could not be opened
// (held by another program, denied): it stays, and whoever asks must not write this time. The way MemoryNotesStore does it, in one place.
// Which of the two: this one moves an unusable file aside as soon as it is read, so no later write has to remember it (ledgers, notes, lists).
// unreadable-sidecar.ts leaves it in place (going back to a newer version finds its own file) and copies it aside just before the first write:
// its importers are mostly settings. Either way bytes that could not be read are never written over. Kept apart on purpose (2026-12-25).
import { lstat, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

export type SidecarRead<T> =
  | { readonly state: 'read'; readonly value: T }
  | { readonly state: 'missing' }
  /** Opened, and not usable. */
  | { readonly state: 'damaged' }
  /** There, and not opened. */
  | { readonly state: 'locked' };

/** Reads one; `parse` returns null (or throws) for a value this version cannot use. Changes nothing. Never throws. */
export async function readSidecar<T>(file: string, parse: (value: unknown) => T | null, read: (file: string) => Promise<string> = name => readFile(name, 'utf8')): Promise<SidecarRead<T>> {
  let text: string;
  try { text = await read(file); }
  catch (error) { return { state: (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : 'locked' }; }
  try { const value = parse(JSON.parse(text)); return value === null ? { state: 'damaged' } : { state: 'read', value }; }
  catch { return { state: 'damaged' }; }
}

/** A name beside `file` that nothing has yet: a rename onto one set aside earlier (the same millisecond) would write over it. */
export async function asideName(file: string, now: number = Date.now()): Promise<string> {
  while (await lstat(`${file}.unreadable-${now}`).then(() => true, () => false)) now++;
  return `${file}.unreadable-${now}`;
}

/** Moves a damaged one beside itself. Throws when it cannot be moved: it stays, and the caller does not write. */
export async function setUnreadableAside(file: string, now: number = Date.now()): Promise<void> { await rename(file, await asideName(file, now)); }

/** For a store that reads its file and later writes the whole of it: a damaged one is moved aside at once; `held`: write nothing over it. */
export async function readKept<T>(file: string, parse: (value: unknown) => T | null, read?: (file: string) => Promise<string>): Promise<{ readonly value: T | null; readonly held: boolean }> {
  const found = await readSidecar(file, parse, read);
  if (found.state === 'read') return { value: found.value, held: false };
  if (found.state === 'missing') return { value: null, held: false };
  return { value: null, held: found.state === 'locked' || !await setUnreadableAside(file).then(() => true, () => false) };
}

/** The top of a small file of ours: an object of this version number (`key` is "v" or "version"); anything else is not ours to write over. */
export const ofVersion = (value: unknown, key: 'v' | 'version'): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>)[key] === 1 ? value as Record<string, unknown> : null;

/** Those set aside for `file` go too (what they are about is being deleted). */
export async function removeUnreadable(file: string): Promise<void> {
  const folder = path.dirname(file), start = `${path.basename(file)}.unreadable-`;
  let names: string[];
  try { names = await readdir(folder); } catch { return; }
  for (const name of names) if (name.startsWith(start)) await rm(path.join(folder, name), { force: true });
}
