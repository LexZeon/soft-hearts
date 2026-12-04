// I-246 step 4: what one turn of her chat cost, carried from where PersistentClaudeChat learns it (the process's last result, or the
// per-message call's return) to where the turn ends (stream, continueReply), without changing the outcome the callers see: the numbers
// ride beside the outcome object, not in it. A turn without them (stopped part way, failed, refused) is "not known": null, never zeros.
import type { ClaudeUsage } from './claude';
import { chatUsageFromClaude } from './chat-slot/claude-code/usage';
import type { ChatUsage } from './chat-slot/contract';

const known = new WeakMap<object, ChatUsage | null>();

/** The outcome, with the numbers Claude Code reported for it noted beside it. */
export function metered<T extends object>(outcome: T, usage: ClaudeUsage | null | undefined | void): T {
  known.set(outcome, chatUsageFromClaude(usage || null));
  return outcome;
}

/** Tells `usage` what this turn cost: the outcome's noted numbers, or null (not known) without an outcome or without numbers. */
export function tellUsage(options: { usage?: (usage: ChatUsage | null) => void }, outcome: object | null): void {
  try { options.usage?.(outcome ? known.get(outcome) ?? null : null); } catch { /* Reporting never affects a turn. */ }
}
