// A privacy cleanup commits the raw data first. If the summary write failed, the
// next cleaner has no words left to remove, and the list would go on showing the old count.
import { readFirst } from '../../foundation/at-once';
import { listenRawLabel } from './listen-taken';

interface Summary { version: number; id: string; characterId: string; deletedAt: number; part: string; count: number; label: string }

function segmentCount(data: unknown): number | null {
  const raw = data as { kind?: unknown; part?: { items?: unknown } } | null;
  const items = raw?.part?.items;
  if (raw?.kind !== 'listen-raw' || !Array.isArray(items) || !items.length) return null;
  if (!items.every(item => Number.isSafeInteger(item?.at) && item.at >= 0 && Array.isArray(item.value?.pieces))) return null;
  return items.length;
}

/**
 * Only for entries whose summary could not be written in this run (`pending`). A start reads no words for it: the count is only shown in the
 * list, and an entry's small file that changes between two halves of a finding back would keep that finding back from ever being whole.
 */
export async function repairListenSummaries<T extends Summary>(
  entries: Map<string, T>, pending: Set<string>,
  readData: (meta: T) => Promise<unknown>, smallFile: (meta: T) => string, write: (file: string, text: string) => Promise<void>,
): Promise<boolean> {
  let changed = false;
  for (const id of pending) {
    const meta = entries.get(id);
    if (!meta) { pending.delete(id); continue; }
    try {
      const count = segmentCount(await readData(meta));
      if (count === null) { pending.delete(id); continue; }
      const label = listenRawLabel(count);
      if (meta.count !== count || meta.label !== label) {
        // cleanNow may run without scan. Never recreate an absent summary, nor write over one that is no longer this; its other fields stay.
        const file = smallFile(meta), current = JSON.parse(await readFirst(file));
        if (current?.id !== id || current.version !== meta.version || current.part !== meta.part || current.characterId !== meta.characterId
          || current.deletedAt !== meta.deletedAt || current.count !== meta.count || current.label !== meta.label) continue;
        await write(file, JSON.stringify({ ...current, count, label }));
        entries.set(id, { ...meta, count, label });
        changed = true;
      }
      pending.delete(id);
    } catch { /* A held data file or summary: still pending, no word is written. */ }
  }
  return changed;
}
