// The steps around the bin that keep "nothing of hers is ever only in a place that is about to go" (T-307, T-615; docs/claude/2026-11-26-memory-restore-and-residue.md).
//  - sameData: two captures (what the bin stores) hold the same.
//  - nothingWent (T-615 I2): a deletion that threw; its entry may be taken out again only when a fresh copy is exactly the one kept (nothing went).
//  - keepFirst (T-615 I5): finding back over a newer value; the newer value goes into the bin before the old one overwrites it.
//  - stepFailed / restoreFailed: a part that did not come back is named (the data map's label); the entry stays in the bin.
// No Electron import.
import { DATA_MAP, dataStore, type RecycleId } from '../../foundation/data-map';
import type { RecycleSummaryView } from '../memory-recycle-bin';

/** Two captures (JSON-able data: what the bin stores) hold the same: same values, same array order, same keys in any order. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((item, index) => sameData(item, (b as unknown[])[index]));
  const keys = Object.keys(a).filter(key => (a as Record<string, unknown>)[key] !== undefined);
  const other = Object.keys(b).filter(key => (b as Record<string, unknown>)[key] !== undefined);
  return keys.length === other.length && keys.every(key => Object.hasOwn(b, key) && sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/**
 * T-615 I2: a deletion threw after its entry was written. Whether nothing went: a fresh copy (`retake`) is exactly the one kept. A copy that
 * differs, is gone, or cannot be made means something did go, and the entry is now its only copy: it stays.
 */
export async function nothingWent(retake: () => Promise<unknown> | unknown, kept: unknown): Promise<boolean> {
  try { return sameData(await retake(), kept); } catch { return false; }
}

/**
 * Before the bin copies from a store whose file may not have been opened at the start (2026-12-25-readings-held.md): the store opens it once more. Still held,
 * what it has of hers is not known: said, and nothing is deleted.
 */
export async function openedFirst(id: RecycleId, store: { opened?(): Promise<void> } | null | undefined): Promise<void> {
  try { await store?.opened?.(); }
  catch (cause) { throw new Error(`「${dataStore(id).label}」的文件现在打不开，没能收进回收站，所以什么都没删。稍后再试。`, { cause }); }
}
/** Its file is there and cannot be opened: what it has of hers is not known. A deletion stops as a whole; a finding back names this row and leaves it for the next try (character.ts). */
export class NotOpened extends Error {}
export async function openNow(store: { opened?(): Promise<void> }): Promise<void> { try { await store.opened?.(); } catch (cause) { throw new NotOpened('The file cannot be opened.', { cause }); } }
/** The same for a store that reads its file once: not opened then, it is not known until the app is started again. */
export function known<T>(store: { unopened: boolean }, copy: () => T): T {
  if (store.unopened) throw new NotOpened('The file could not be opened at the start.');
  return copy();
}
/** A single chat on its way to the bin, when such a store was not opened: what it keeps beside that chat cannot go along, so the chat stays. */
export function openedAtStart(id: RecycleId, store: { unopened?: boolean } | null | undefined): void {
  if (store?.unopened) throw new NotOpened(`「${dataStore(id).label}」的文件这次启动时没能打开，没能收进回收站，所以什么都没删。重开应用再试。`);
}
/** Hers left a file shared by the characters: said to be gone only when the write went through (else the row is named among what could not be removed). */
export async function takenOut(store: { flush(): Promise<void>; saved(): Promise<boolean> }, take: () => unknown): Promise<void> {
  take(); await store.flush();
  if (!await store.saved()) throw new Error('没能写进盘里，这一项没有删，稍后再试。');
}

/** The error for a part of an entry that did not come back (named by the data map); the entry stays in the bin. */
export function restoreFailed(ids: readonly RecycleId[]): Error {
  const names = [...new Set(ids.map(id => DATA_MAP.find(row => row.id === id)?.label ?? '').filter(Boolean))];
  return new Error(`${names.join('、') || '有一部分'}没能放回去，回收站里还留着这一项，稍后再试。`);
}
/**
 * What comes back into a store that answers first and writes after (one file shared by the characters): done only when the write went through. When it did not,
 * it is taken out again, so that the next try does not find it in memory and call it back.
 */
export async function putOnDisk(id: RecycleId, store: { saved(): Promise<boolean> }, put: () => unknown, takeOut: () => unknown): Promise<void> {
  let error: unknown = null;
  try { await put(); if (await store.saved()) return; } catch (cause) { error = cause; }
  try { await takeOut(); await store.saved(); } catch { /* it is out of memory; the file never had it */ }
  throw error ?? restoreFailed([id]);
}
/** For `.catch(...)`: a step that failed throws the named error instead of being swallowed. */
export const stepFailed = (id: RecycleId) => (): never => { throw restoreFailed([id]); };

/**
 * T-615 I5: finding back a value that overwrites what is there now (a nickname, a milestone, songs, an assistant conversation). What is there now
 * (`now`, in the shape `restore` resolves to) goes into the bin first, unless it already is the entry's value (an earlier try put it back);
 * then `restore` writes. When `restore` fails and what is there still reads as before, the copy just made is taken out again (nothing was
 * overwritten). A value written in between that `restore` reports replacing is kept too. Resolves to the entry holding what was replaced.
 */
export async function keepFirst<V>(steps: {
  now(): Promise<V | null> | V | null;
  isEntry(value: V): boolean;
  keep(value: V): Promise<RecycleSummaryView>;
  discard?(id: string): Promise<void>;
  restore(): Promise<V | null>;
}): Promise<RecycleSummaryView | null> {
  const now = await steps.now();
  const there = now !== null && now !== undefined && !steps.isEntry(now) ? now : null;
  const kept = there !== null ? await steps.keep(there) : null;
  let replaced: V | null;
  try { replaced = await steps.restore(); }
  catch (error) {
    if (kept && steps.discard) {
      let after: V | null | undefined;
      try { after = await steps.now(); } catch { after = undefined; }
      if (after !== undefined && sameData(after, now)) await steps.discard(kept.id).catch(() => { /* one copy too many is safe */ });
    }
    throw error;
  }
  if (replaced !== null && replaced !== undefined && !steps.isEntry(replaced) && !sameData(replaced, there)) return await steps.keep(replaced);
  return kept;
}
