/**
 * What of one character's archive is ordinary talk between her and the user, for the questions asked per scope (MemoryStore.latestConversation,
 * chatActivity; kept out of memory.ts, which may only shrink). Two kinds of record are not: her own initiatives (`origin`), and the lines of the
 * full-screen stage (`stage`, electron/memory/stage-lines.ts), which carry the fixed conversation id STAGE_CONVERSATION and hold what she
 * heard as well as what she said. DeepSeek c616 (docs/claude/2026-12-22-talking-c616.md): a stage line newer than her last talk was taken for
 * it, so switching back to her put her into the "stage" conversation, and the user's next messages were stored there.
 */
import type { ProactiveOrigin } from '../../shared/foundation/chat';
import type { MemoryMessage } from '../../shared/memory/memory';
import { STAGE_CONVERSATION } from './stage-lines';

interface TalkRecord { scopeKey: string; conversationId: string; createdAt: number; updatedAt: number; origin?: ProactiveOrigin; stage?: true; messages: MemoryMessage[] }
const isTalk = (record: TalkRecord, key: string): boolean => record.scopeKey === key && !record.origin && !record.stage;

/** The conversation id ordinary talk gets that was stored in the stage's conversation before the repair: its own again, and never the stage's. */
export const STAGE_TALK_CONVERSATION = 'stage-talk';
/** Every stored record as it is read (journal, recycle bin): nothing is written, the words and their order stay. */
export function keepOutOfStage(record: { conversationId: string; stage?: true }): void {
  if (!record.stage && record.conversationId === STAGE_CONVERSATION) record.conversationId = STAGE_TALK_CONVERSATION;
}

/** The newest ordinary talk of this scope: its conversation and when; null: none. */
export function latestTalk(records: Iterable<TalkRecord>, key: string): { id: string; at: number } | null {
  let newest: TalkRecord | null = null;
  for (const record of records) {
    if (!isTalk(record, key) || !record.messages.length) continue;
    if (!newest || record.updatedAt > newest.updatedAt || (record.updatedAt === newest.updatedAt && record.createdAt > newest.createdAt)) newest = record;
  }
  return newest ? { id: newest.conversationId, at: newest.updatedAt } : null;
}

/** When this scope's ordinary talk began, and per local day (named by `dayOf`) how many of the user's messages got a finished reply. */
export function talkActivity(records: Iterable<TalkRecord>, key: string, dayOf: (ms: number) => string): { first: number | null; rounds: Map<string, number> } {
  const rounds = new Map<string, number>();
  let first: number | null = null;
  for (const record of records) {
    if (!isTalk(record, key)) continue;
    for (const message of record.messages) {
      if (message.role !== 'user' || !message.content?.trim() || message.speaker === 'visitor') continue; // I-135: not the user's days
      if (first === null || message.createdAt < first) first = message.createdAt;
      const answered = record.messages.some(other => other.role === 'assistant' && other.turnId === message.turnId && other.status === 'complete' && !!other.content?.trim());
      if (answered) { const day = dayOf(message.createdAt); rounds.set(day, (rounds.get(day) ?? 0) + 1); }
    }
  }
  return { first, rounds };
}
