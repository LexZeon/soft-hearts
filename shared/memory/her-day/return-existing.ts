// 她的一天 (I-287 step 1h): entries already hanging on a stretch nobody saw her, when she comes back and is asked to write about it. Pure.
// The entries can come from anywhere (a line she said in a chat about the time she was off screen, an earlier ask): all that matters here is that they are there.
// The call shows them under their stretch (returnPrompt, as material) and asks only for what the plan wants beyond them.
// A piece with the mark of an entry the user deleted (`removed`, electron/memory/her-day/user-entries.ts) makes the whole stretch count as written about
// (step 1j): she wrote about it and the user took it away; asking about the same stretch again would write what the user deleted back in other words.
// Both the plan (views.ts returnView) and the ask (inner-loop-source.ts) read it from here.
import type { HerDayRecord } from './types';
import type { ReturnPlan } from './timeline';

/**
 * The entries of one piece of a stretch (one date's part of it): the day and block id it is listed under, and what is already written there, in the order it
 * was written. `removed`: how many marks of entries the user deleted are on it (absent: none).
 */
export interface ReturnExisting { date: string; block: string; entries: Array<{ id: string; text: string }>; removed?: number }

/** What is already on each piece of the plan, from the day records (`records`: at least the dates of the plan). A piece with neither entries nor marks is not listed. */
export function existingForPlan(plan: ReturnPlan, records: readonly HerDayRecord[]): ReturnExisting[] {
  const out: ReturnExisting[] = [];
  for (const piece of plan.pieces) {
    const record = records.find(day => day.date === piece.date);
    const entries = (record?.entries ?? []).filter(entry => entry.block === piece.block.id).map(entry => ({ id: entry.id, text: entry.text }));
    const removed = (record?.removed ?? []).filter(mark => mark.block === piece.block.id).length;
    if (entries.length || removed) out.push({ date: piece.date, block: piece.block.id, entries, ...(removed ? { removed } : {}) });
  }
  return out;
}

/**
 * How many entries the plan still wants: its count less what is already written on its pieces. 0 means the stretch counts as written about: so does any
 * piece with the mark of an entry the user deleted.
 */
export const entriesWanted = (plan: ReturnPlan, existing: readonly ReturnExisting[]): number =>
  existing.some(piece => (piece.removed ?? 0) > 0) ? 0 : Math.max(0, plan.count - existing.reduce((sum, piece) => sum + piece.entries.length, 0));
