// What counts as the user's own words in the chat archive (memory.ts calls these).
import type { MemoryMessage } from '../../shared/memory/memory';
import { appWroteLine } from '../../shared/foundation/app-written-lines';

/** I-135: a record's messages without a visitor's turns (the visitor's line and her reply to it): what the user's own day, notes and facts are made from. */
export function notVisitor<T extends { role: string; turnId: string; speaker?: 'visitor' }>(messages: readonly T[]): T[] {
  const visitorTurns = new Set(messages.filter(message => message.role === 'user' && message.speaker === 'visitor').map(message => message.turnId));
  return visitorTurns.size ? messages.filter(message => !visitorTurns.has(message.turnId)) : [...messages];
}

/**
 * A record's messages without the lines that were given back to the box, i.e. her reply to them failed with no word of hers. A reply the app
 * died in is filed 'interrupted', not 'error', and stays: nothing went back into any box then.
 */
export function unreturned<T extends { role: string; turnId: string; content: string; status?: string }>(messages: readonly T[]): T[] {
  const back = new Set(messages.filter(message => message.role === 'assistant' && message.status === 'error' && !message.content.trim()).map(message => message.turnId));
  return messages.filter(message => !back.has(message.turnId));
}

/** What the writers may read of a segment (the diary, her note, the notebook): neither a returned line nor a visitor's turn. */
export function keptTalk<T extends { role: string; turnId: string; content: string; status?: string; speaker?: 'visitor' }>(messages: readonly T[]): T[] {
  return notVisitor(unreturned(messages));
}

/** How much the user wrote in a segment, counted over what the writers read of it (keptTalk). */
export function userCharsOf(messages: Parameters<typeof keptTalk>[0]): number {
  return keptTalk(messages).reduce((sum, message) => sum + (message.role === 'user' ? Array.from(message.content.trim()).length : 0), 0);
}

/** `app`: the user's turn, but the app put the words there (a picture alone, a look button with an empty box). */
/** `until`: a spoken line that went on growing after it began. */
export interface UserWords { readonly text: string; readonly at: number; readonly until?: number; readonly app?: true }
/**
 * I-309: what the user themselves said to this character in one turn, letter for letter. Null for anything else: a visitor's line, a line she began
 * herself (`origin`), one said on the stage that she only heard, another scope's, a turn that is gone.
 */
export function userWordsOf(record: { scopeKey: string; origin?: unknown; stage?: boolean; messages: readonly MemoryMessage[] } | undefined, key: string, turnId: string): UserWords | null {
  if (!record || record.scopeKey !== key || record.origin || record.stage) return null;
  const line = record.messages.find(message => message.role === 'user' && message.turnId === turnId);
  return line && !line.speaker && !line.by && !line.to && line.content.trim() ? { text: line.content, at: line.createdAt, ...(line.updatedAt > line.createdAt ? { until: line.updatedAt } : {}), ...(appWroteLine(line.content) ? { app: true as const } : {}) } : null;
}
