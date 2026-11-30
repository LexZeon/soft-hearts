// I-246 step 4: the one outlet every turn's usage goes to, her chat and the small calls alike (brain interface groups 1 and 2). The
// chat engine (chat-slot/engine.ts, its Claude Code one in claude-session.ts) and the small-call facade (small-call/index.ts) report
// once per turn, when it ends; the host listens (electron/wiring/brain-wiring.ts: one numbers-only row in the experience journal).
//
// `usage: null` means "not known": the turn was stopped part way, cancelled, failed, stopped for safety, or the other side reported
// nothing. It is never written as zeros. There is no ledger here (I-247 step 2 adds one on top of this outlet).
import type { ChatUsage } from './chat-slot/contract';
import { TURN_USAGE_CALLS, type TurnUsageCall } from '../../shared/brain/turn-usage-journal';
import type { BrainJournalInput } from '../../shared/brain/journal-entries';

/** Which kind of call the turn was: her chat (typed, voice, a call), or one small call (a judgement, a note, a line). */
export const USAGE_CALLS = TURN_USAGE_CALLS;
export type UsageCall = TurnUsageCall;

export interface TurnUsageReport {
  readonly call: UsageCall;
  /** What it cost as the other side reported it, or null when that is not known. */
  readonly usage: ChatUsage | null;
}

type Listener = (report: TurnUsageReport) => void;
const listeners = new Set<Listener>();

/** One turn ended. A listener never affects the turn (its failure is swallowed). */
export function reportTurnUsage(call: UsageCall, usage: ChatUsage | null | undefined): void {
  const report: TurnUsageReport = Object.freeze({ call, usage: usage ? Object.freeze({ ...usage }) : null });
  for (const listener of [...listeners]) { try { listener(report); } catch { /* Reporting never affects a turn. */ } }
}

/** A report as the experience journal's row: the numbers it has (none when not known). */
export function turnUsageRow(report: TurnUsageReport, characterId: string | null): BrainJournalInput {
  const usage = report.usage;
  if (!usage) return { type: 'turn-usage', characterId, call: report.call, known: false };
  const numbers: Record<string, number> = {};
  for (const field of ['inputTokens', 'outputTokens', 'cacheWriteTokens', 'cacheReadTokens', 'costUsd'] as const) if (usage[field] !== null) numbers[field] = usage[field]!;
  return { type: 'turn-usage', characterId, call: report.call, known: true, ...numbers };
}

/** Listens to every turn's usage from now on; returns the way to stop listening. */
export function observeTurnUsage(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
