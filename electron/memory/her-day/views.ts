// 她的一天 (I-287 step 1b): what the host tells the callers that ask her (the inner loop's call, the first call after she was away). No model here:
// these say which stretch of time is meant and what she has so far; the next job's code builds the prompt from it (shared/memory/her-day/prompts.ts)
// and gives the answer to entries.ts. With 「允许记录」 off every one of them says nothing (null), and nothing is rebuilt or written.
import { existingForPlan, type ReturnExisting } from '../../../shared/memory/her-day/return-existing';
import { gapsToWrite, planReturn, type ReturnPlan } from '../../../shared/memory/her-day/timeline';
import { emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerDayBlock, HerWorldPage, UnseenSpan } from '../../../shared/memory/her-day/types';
import { advanceWritten } from './ledger';
import type { HerDayCore } from './core';

export interface InnerLoopView {
  /** The stretch of her own screen time that has just ended, if it has not been written about yet (innerLoopDayPrompt's `block`). */
  block: Extract<HerDayBlock, { kind: 'seen' }> | null;
  /** How many entries about the screen today already has (innerLoopDayPrompt's `entriesToday`). */
  entriesToday: number;
  world: HerWorldPage;
  date: string;
}

/**
 * Which stretch just ended. Only today's: the last finished block of her own screen time, and only when no entry hangs on it yet (the one before
 * it, which she let pass, is not asked about again). Nothing is stored here.
 */
export function innerLoopView(core: HerDayCore, characterId: string): InnerLoopView | null {
  if (!core.enabled()) return null;
  const now = core.now();
  const date = core.calendar.dateKey(now);
  const record = core.store.day(characterId, date);
  const entries = record?.entries ?? [];
  const finished = core.blocksNow(characterId, now, now).filter((b): b is Extract<HerDayBlock, { kind: 'seen' }> => b.kind === 'seen' && b.to <= now).sort((a, b) => b.to - a.to);
  const last = finished[0];
  return {
    block: last && !entries.some(entry => entry.block === last.id) ? last : null,
    entriesToday: entries.filter(entry => entry.source === 'inner-loop').length,
    world: core.store.world(characterId) ?? emptyWorld(),
    date,
  };
}

export interface ReturnItem {
  gap: UnseenSpan; plan: ReturnPlan;
  /** What is already written on its pieces, however it got there (a line she said in a chat about the time she was off screen, an earlier ask): the call shows it and asks only for the rest. */
  existing: ReturnExisting[];
}
export interface ReturnView {
  /** Stretches nobody saw her that she has not written about yet, oldest first, each with how many entries to ask for and its pieces by local date. */
  items: ReturnItem[];
  /** "接下来想做的" from the last evening before the first stretch (returnPrompt's `next`). */
  next: string[];
  world: HerWorldPage;
}

/**
 * The first call after she was away: the unwritten stretches. The day records they fall in are built and stored first, so the blocks the plan names are
 * really there when the entries come back (entries.ts finds them). Null: nothing to write about, the switch is off, or her files cannot be written.
 * A disk that did not take the records is NOT null: they are held, the view is made from them, and the next write that succeeds carries them.
 */
export function returnView(core: HerDayCore, characterId: string): Promise<ReturnView | null> {
  return core.exclusive(async () => {
    if (!core.enabled()) return null;
    const now = core.now();
    const view = core.gaps(characterId, now);
    const todo = gapsToWrite(view.gaps, core.ledger(characterId).writtenUntil, core.knobs);
    if (!todo.length) return null;
    const planned = todo.map(gap => ({ gap, plan: planReturn(gap, core.calendar, core.knobs) }));
    const stored = await core.ensureDays(characterId, planned.flatMap(item => item.plan.pieces.map(p => p.block.from)), now);
    if (!stored) return null;
    // A gap cut at the "written until" pointer is a piece of a longer block in the day record: the entry hangs on that block (its real id),
    // and what she is shown is the part not yet written about.
    const items = planned.map(({ gap, plan }) => ({ gap, plan: { ...plan, pieces: plan.pieces.map(piece => {
      const record = stored.find(day => day.date === piece.date);
      const block = record?.blocks.find((b): b is Extract<HerDayBlock, { kind: 'unseen' }> => b.kind === 'unseen' && b.reason === piece.block.reason && b.from < piece.block.to && piece.block.from < b.to);
      return block ? { ...piece, block: { ...block, from: piece.block.from, to: Math.min(piece.block.to, block.to) } } : piece;
    }) } }));
    const days = core.store.days(characterId);
    const withExisting = items.map(item => ({ ...item, existing: existingForPlan(item.plan, days) }));
    const first = core.calendar.dateKey(todo[0].from);
    const earlier = core.store.days(characterId).filter(d => d.date < first && d.next.length).pop();
    return { items: withExisting, next: earlier?.next ?? [], world: core.store.world(characterId) ?? emptyWorld() };
  });
}

/**
 * She has written about everything up to `until`: the pointer moves forward, never back and never past now, and is written now (not after the pause).
 * True means the pointer is ON THE DISK. False means it is not: the switch is off, or the pointer was not moved (it is already there or further), or it
 * moved in memory and the disk did not take it (it stays waiting, and the next write that succeeds carries it: asking again with the same or a later
 * `until` is safe, and nothing she wrote is lost by it).
 */
export function markReturnWritten(core: HerDayCore, characterId: string, until: number): Promise<boolean> {
  return core.exclusive(async () => {
    if (!core.enabled()) return false;
    const ledger = core.ledger(characterId);
    if (!advanceWritten(ledger, until, core.now())) return false;
    core.changed(characterId);
    return core.writeLedger(characterId);
  });
}
