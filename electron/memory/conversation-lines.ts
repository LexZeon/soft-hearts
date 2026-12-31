// What the user and she said, for whatever is written from it (moved out of memory.ts, docs/claude/2026-12-25-behind-gap.md).
import type { MemoryMessage } from '../../shared/memory/memory';
import { keptTalk } from './user-words';

/** `updatedAt`: only on a spoken line that grew after it began (MemoryStore.extendOpenUser): the user was still saying it then. */
/** `cut`: a reply that was stopped or failed before it was finished. `to` / `by`: heard on the full-screen stage, the user's line was to that one, or the reply was that one's (a name, never her own). */
export type ConversationLine = Pick<MemoryMessage, 'role' | 'content' | 'createdAt'> & { updatedAt?: number; to?: string; by?: string; cut?: boolean };
interface LineRecord { id: string; scopeKey: string; origin?: unknown; messages: MemoryMessage[] }

/**
 * L3 diary source: one scope's ordinary chat originals whose own time falls in [start, end), oldest first. Host initiatives (screen, camera, ambient audio and
 * any other `origin` record) are observations rather than chat between the two, so they never appear; nor does a visitor's line or her reply to it (I-135: not
 * the user's day), nor a line that was given back to the box (./user-words.ts keptTalk) or is marked `offRecord`. `recordId`: only that stretch of chat.
 */
export function conversationLines(records: Iterable<LineRecord>, key: string, start: number, end: number, recordId?: string, self?: string): ConversationLine[] {
  return [...records].filter(record => record.scopeKey === key && !record.origin && (recordId === undefined || record.id === recordId))
    .flatMap(record => keptTalk(record.messages))
    .filter(message => !message.offRecord && message.createdAt >= start && message.createdAt < end && typeof message.content === 'string' && message.content.trim())
    .sort((a, b) => a.createdAt - b.createdAt || (a.role === b.role ? 0 : a.role === 'user' ? -1 : 1))
    .map(message => ({ role: message.role, content: message.content, createdAt: message.createdAt, ...(message.role === 'user' && message.updatedAt > message.createdAt ? { updatedAt: message.updatedAt } : {}),
      ...(message.role === 'assistant' && message.status !== 'complete' ? { cut: true } : {}),
      ...(message.role === 'user' && message.to ? { to: message.to.name } : {}), ...(message.role === 'assistant' && message.by && message.by.characterId !== self ? { by: message.by.name } : {}) }));
}
