// The app closes while a whole spoken sentence is still waiting for its turn (2026-12-27): its words are kept in the archive as a line without an answer.
// Nothing is asked, no mood moves, nothing is counted. Written once: a turn the archive already has is left as it is.
import type { MemoryScope } from '../../shared/memory';
import type { MemoryStore } from '../memory';
import { TurnSettlement } from '../memory';

export interface SealedWords { id: string; text: string; /** What must be written first: the earlier line is still being closed. */ after: Promise<void>; speaker?: 'visitor' }

export async function keepSealed(memory: MemoryStore, seat: { scope: MemoryScope; conversationId?: string; current(): boolean }, said: SealedWords): Promise<void> {
  const { scope, conversationId, current } = seat;
  await said.after;
  if (!current() || memory.hasTurn(scope, said.id)) return;
  await memory.beginTurn(scope, { id: said.id, userText: said.text, at: Date.now(), conversationId, ...(said.speaker ? { speaker: said.speaker } : {}) },
    new TurnSettlement(current, () => {}));
  await memory.finishTurn(scope, said.id, 'stopped', Date.now());
}
