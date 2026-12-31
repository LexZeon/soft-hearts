// What deleting a chat changes in the chats that carried on from it (moved out of memory.ts unchanged, 2026-12-11).
import { deriveMemoryMetadata, memoryRecallMatch } from '../../shared/memory/memory';
import type { StoredRecord } from './memory-events';

/**
 * I-021 删除一致性: a continuation took the tags of the segment it carried on from (beginTurn). When that segment is deleted,
 * its tags that the continuation's own words do not bear out go from it and from the continuations after it, so the deleted
 * segment cannot still be found by them (list by tag, recall); a tag the user set by hand stays. The continuation then links
 * to what the deleted one carried on from, if that is still here. Originals, titles and times are untouched. Copies.
 */
export function releasedContinuations(removed: StoredRecord, remaining: readonly StoredRecord[]): Map<string, StoredRecord> {
  const released = new Map<string, StoredRecord>();
  const children = new Map<string, StoredRecord[]>();
  for (const record of remaining) {
    if (record.scopeKey !== removed.scopeKey || !record.continuationOf) continue;
    children.set(record.continuationOf, [...(children.get(record.continuationOf) ?? []), record]);
  }
  if (!children.has(removed.id)) return released;
  const inherited = new Set(removed.tags);
  const ids = new Set(remaining.map(record => record.id));
  const known = [...new Set(remaining.filter(record => record.scopeKey === removed.scopeKey).flatMap(record => record.tags))];
  const queue = [...children.get(removed.id)!], seen = new Set<string>([removed.id]);
  while (queue.length) {
    const record = queue.shift()!;
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    queue.push(...(children.get(record.id) ?? []));
    const next = structuredClone(record);
    let changed = false;
    if (next.continuationOf === removed.id) {
      if (removed.continuationOf && ids.has(removed.continuationOf)) next.continuationOf = removed.continuationOf; else delete next.continuationOf;
      changed = true;
    }
    if (!next.manual.tags) {
      const own = next.messages.filter(message => message.role === 'user' && message.content).map(message => message.content);
      const kept = next.tags.filter(tag => !inherited.has(tag) || own.some(text => memoryRecallMatch(text, { title: '', tags: [tag] }).score > 0));
      if (kept.length !== next.tags.length) {
        const derived = own.flatMap(text => deriveMemoryMetadata(text, known).tags);
        next.tags = [...new Set([...kept, ...derived])].slice(0, 5);
        if (!next.tags.length) next.tags = ['日常'];
        changed = true;
      }
    }
    if (changed) released.set(next.id, next);
  }
  return released;
}
