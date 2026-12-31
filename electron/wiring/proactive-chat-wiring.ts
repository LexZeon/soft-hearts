// I-178 (docs/claude/2026-11-22-i178-proactive-context.md): the one reader every proactive prompt asks for "what the two of you talked about
// lately". The wirings of the paths that make her speak on her own (一起听 and 系统音频 comments, the screen/camera topic, the inner loop,
// the special-day line) each call this with the parts they already have; it reads her CURRENT conversation scope from the chat memory.
// I-309: in front of it, what the user said that she keeps (word for word; '' while that is off or she keeps nothing). Not for the small judges.
// No module-level side effects: nothing runs until a prompt asks.
import { cardLanguageOf } from '../../shared/cards';
import type { MemoryScope } from '../../shared/memory';
import { proactiveChatReader } from '../brain';
import { saidForOwnWords } from './said-words-wiring';

/** The two parts every wiring already holds: the companion (memory and the open scope) and the card manager (who is speaking). */
export interface ProactiveChatParts {
  companion: { currentScope(): MemoryScope; memory: { chatWindowSource(scope: MemoryScope, except?: string): readonly { role: 'user' | 'assistant'; content: string; createdAt: number; speaker?: 'visitor' }[] } };
  characterCards: { getActive(): Parameters<typeof cardLanguageOf>[0] & { id: string } };
}

/** () => the recent-chat block for the character who is speaking now ('' when there is none). Parts are read when called. */
export function proactiveChatFor(parts: () => ProactiveChatParts | null | undefined, now: () => number = Date.now, audience: 'her' | 'judge' = 'her'): (except?: string) => string {
  const read = <T>(pick: (p: ProactiveChatParts) => T, fallback: T): T => { const p = parts(); return p ? pick(p) : fallback; };
  const speaking = () => read(p => p.characterCards.getActive().id, ''), chat = proactiveChatReader({
    rows: (scope, except) => read(p => p.companion.memory.chatWindowSource(scope, except), []),
    scope: () => read(p => p.companion.currentScope(), { characterId: '', providerScope: '' }),
    activeCharacterId: speaking,
    language: () => read(p => cardLanguageOf(p.characterCards.getActive()), 'zh-CN' as const),
    now, audience,
  });
  if (audience === 'judge') return chat;
  return () => { const id = (() => { try { return speaking() === read(p => p.companion.currentScope().characterId, '') ? speaking() : ''; } catch { return ''; } })();
    return [id && saidForOwnWords(id), chat()].filter(Boolean).join('\n'); };
}

/** () => the last thing the character in front said in the chat that is open, and when (null: nothing, or another chat is just being opened). Read when called. */
export function herLastLineFor(parts: () => ProactiveChatParts | null | undefined): () => { text: string; at: number } | null {
  return () => {
    try {
      const p = parts(), scope = p?.companion.currentScope();
      if (!p || !scope || p.characterCards.getActive().id !== scope.characterId) return null;
      const line = p.companion.memory.chatWindowSource(scope).filter(row => row.role === 'assistant' && row.content.trim() !== '').at(-1);
      return line ? { text: line.content, at: line.createdAt } : null;
    } catch { return null; }
  };
}
