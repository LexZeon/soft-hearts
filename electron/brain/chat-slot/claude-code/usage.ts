// I-246 step 4: Claude Code's usage numbers (claude.ts claudeUsage, read from its `result` event) in the slot contract's terms
// (contract.ts ChatUsage), and back: the small-call facade still hands its callers the shape streamClaude always returned.
import type { ClaudeUsage } from '../../claude';
import { cleanUsage } from '../board';
import type { ChatUsage } from '../contract';

/** A result event's numbers as the contract's usage; null when Claude Code reported none (not known). */
export function chatUsageFromClaude(usage: ClaudeUsage | null | undefined): ChatUsage | null {
  if (!usage) return null;
  return cleanUsage({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheWriteTokens: usage.cacheCreationInputTokens,
    cacheReadTokens: usage.cacheReadInputTokens, costUsd: usage.costUsd });
}

/** The contract's usage in the shape small-call callers read (claude.ts ClaudeUsage); null stays null. */
export function claudeUsageFromChat(usage: ChatUsage | null | undefined): ClaudeUsage | null {
  if (!usage) return null;
  return { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cacheReadInputTokens: usage.cacheReadTokens,
    cacheCreationInputTokens: usage.cacheWriteTokens, costUsd: usage.costUsd };
}
