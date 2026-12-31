// Review c624 item 1: a result over AGENT_MAX_RESULT_BYTES is not cut by the registry, it is dropped whole ("结果太大"). The parts of a
// read that grow with what the user has (characters' voices, what she made) are fitted here instead: as many rows as there is room for,
// and the answer says how many there are and how many it left out. A result within the limit is passed through unchanged.
import { AGENT_MAX_RESULT_BYTES } from '../registry';

export const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');

export interface GrowingList { rows: readonly unknown[]; /** Lower is kept first; rows of equal rank keep their order. */ rank?(row: any): number }

/**
 * `whole` builds the result from the kept rows of each list (rows stay in their own order). The lists take turns by the bytes each
 * already holds, so one long list cannot push the other out.
 */
export function fitLists(lists: readonly GrowingList[], whole: (kept: unknown[][]) => unknown, limit = AGENT_MAX_RESULT_BYTES): unknown[][] {
  let room = limit - bytesOf(whole(lists.map(() => [])));
  const queues = lists.map(list => list.rows.map((row, at) => ({ at, rank: list.rank?.(row) ?? 0, cost: bytesOf(row) + 1 })).sort((a, b) => a.rank - b.rank || a.at - b.at));
  const used = lists.map(() => 0), taken = lists.map(() => new Set<number>());
  for (;;) {
    let next = -1;
    queues.forEach((queue, i) => { if (queue.length && queue[0].cost <= room && (next < 0 || used[i] < used[next])) next = i; });
    if (next < 0) break;
    const row = queues[next].shift()!;
    taken[next].add(row.at); used[next] += row.cost; room -= row.cost;
  }
  return lists.map((list, i) => list.rows.filter((_, at) => taken[i].has(at)));
}

/** Voice rows: the character who is here first, then those whose voice costs money, then the rest. */
export const voiceRank = (row: { active: boolean; paid: boolean }): number => row.active ? 0 : row.paid ? 1 : 2;
