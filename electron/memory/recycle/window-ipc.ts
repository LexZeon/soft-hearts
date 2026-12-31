// 回收站: what the control window can ask of it, and which kinds close the shown profile while they come back (split from electron/memory/recycle-wiring.ts,
// docs/claude/2026-12-25-leftovers-deleted.md; recycle-wiring.ts re-exports both). No Electron import.
import type { RecycleBinView, RecycleEntryKind } from '../../../shared/foundation/recycle-bin';
import { recycleRowLabels } from './character';

/** What the window asks of the recycle host (RecycleHost in electron/memory/recycle-wiring.ts). */
type WindowHost = {
  view(): RecycleBinView;
  restore(entryId: unknown): Promise<{ failed: string[]; replaced?: unknown; said?: string[] }>;
  deleteForGood(entryId: unknown): Promise<void>;
  setDays(days: unknown, deleteNow?: unknown): Promise<number>;
};

/**
 * The control window's IPC (control window only). Everything returns the bin's view: names, kinds, counts, times. 「永久删除」 is here and
 * nowhere else: the agent channel can list and find back, never delete for good.
 */
export function registerRecycleIpc(host: (method: string, operation: (...args: any[]) => unknown) => void, recycle: () => WindowHost | null): void {
  const get = () => { const value = recycle(); if (!value) throw new Error('回收站还没准备好，稍后再试。'); return value; };
  const empty: RecycleBinView = { days: 7, entries: [], ready: false };
  host('getRecycleBin', () => recycle()?.view() ?? empty);
  host('restoreRecycleEntry', async (id: unknown) => {
    const outcome = await get().restore(id);
    return { view: get().view(), failed: outcome.failed.length > 0, replaced: !!outcome.replaced, failedNames: recycleRowLabels(outcome.failed), said: outcome.said ?? [] }; // 2026-11-26: the names (data map labels) of what did not come back, and what the restore has to tell
  });
  host('deleteRecycleEntryForGood', async (id: unknown) => { await get().deleteForGood(id); return get().view(); });
  host('setRecycleBinDays', async (days: unknown, deleteNow?: unknown) => { await get().setDays(days, deleteNow); return get().view(); }); // deleteNow: the ids the user ticked in the window
}

/**
 * Whether finding an entry of this kind back closes the shown profile first (main.ts activates it again after). The I-144 kinds did; of the
 * I-144b kinds only the profile's own (its file is written back); plans need the profile open (「允许记录」 is read from it), and a chat
 * record or a transcript can bring plans back with it.
 */
export function recycleSuspendsProfile(kind: RecycleEntryKind | 'delete-character'): boolean {
  return ['memory-note', 'moving-memory', 'listen-note', 'profile-entry', 'diary-day', 'diary-all'].includes(kind);
}
