/**
 * One conversation's turns as the chat page and her window read them (moved out of memory.ts, 2026-12-23,
 * docs/claude/2026-12-23-two-lines-one-lost.md). A turn counts when her reply has text and finished or was stopped.
 *
 * A turn stopped before her first word (the user went on with the next line while she was still thinking) keeps the user's line without a
 * reply: it was said and shown, so it stays in the chat, and her next turn reads it. A failed reply still leaves its turn out (the words
 * went back into the box), and so does one still streaming.
 */
import type { MemoryMessage, RecentChatMessage } from '../../shared/memory/memory';
import { visitorContent } from '../../shared/senses';

export interface RecentTurn { user: RecentChatMessage; /** None: stopped before her first word. */ reply?: RecentChatMessage; performed?: true; turn: string; at: number }
interface TurnRecord { id: string; scopeKey: string; origin?: unknown; conversationId?: string; createdAt: number; messages: MemoryMessage[] }

/** Whether this reply was stopped with nothing said: the user's line stands alone. */
export const stoppedUnsaid = (reply: Pick<MemoryMessage, 'status'> | undefined, text: string | null | undefined): boolean => reply?.status === 'stopped' && !text?.trim();

/** `conversationId` null: every ordinary conversation of the scope (what the chat page shows after a restart). `grey`: the display line of a reply that was only a performance; `own`: the user's own answered turns only (I-300, c599). */
export function recentTurns(records: Iterable<TurnRecord>, key: string, conversationId: string | null,
  options: { visitorMark?: string; grey?: (turnId: string) => string | null; own?: boolean } = {}): RecentTurn[] {
  if (conversationId !== null && (typeof conversationId !== 'string' || !conversationId)) return [];
  const { visitorMark, grey, own = false } = options, turns: RecentTurn[] = [];
  const mine = [...records].filter(record => record.scopeKey === key && !record.origin && (conversationId === null || record.conversationId === conversationId))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  for (const record of mine) {
    for (const user of record.messages) {
      if (user.role !== 'user' || !user.content.trim()) continue;
      if (own && user.speaker === 'visitor') continue; // I-300 (c599): a visitor's turn is neither the user's length nor a gap
      const reply = record.messages.find(message => message.role === 'assistant' && message.turnId === user.turnId);
      if (!reply || (reply.status !== 'complete' && reply.status !== 'stopped')) continue;
      const said = { role: 'user' as const, content: user.speaker === 'visitor' ? visitorContent(user.content, visitorMark) : user.content }; // I-135: a visitor's line is marked
      const turn = { user: said, turn: user.turnId, at: user.createdAt };
      if (reply.content.trim()) { turns.push({ ...turn, reply: { role: 'assistant', content: reply.content } }); continue; }
      const line = grey?.(user.turnId);
      if (line) turns.push({ ...turn, reply: { role: 'assistant', content: line }, performed: true });
      else if (!own && stoppedUnsaid(reply, reply.content)) turns.push(turn);
    }
  }
  return turns;
}

/** The turn's messages in order: the user's line, and her reply when there is one. */
export const turnMessages = (turn: RecentTurn): RecentChatMessage[] => turn.reply ? [turn.user, turn.reply] : [turn.user];
