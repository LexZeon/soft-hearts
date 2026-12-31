// When each of the user's messages of a chat segment was said, for the plan memory: "明天" is counted from the sentence that says it, not from
// when the segment began (shared/behaviors/upcoming/due.ts). The notebook's view of a segment carries no times, so they are read from the
// archive's pages and matched by their words, from the newest back. Read only. Not found: the message goes on without a time.

import type { NoteSegmentMessage } from '../../../shared/memory/memory-notes/interface';
import type { MemoryStore } from '../memory';

export type TimedMessage = NoteSegmentMessage & { readonly at?: number };
export type SaidAt = (recordId: string, noteScope: string, messages: readonly NoteSegmentMessage[]) => readonly TimedMessage[];

/** A page of the archive cuts a message at this many characters. */
const PAGE_TEXT = 4000;
const head = (content: string): string => Array.from(content).slice(0, PAGE_TEXT).join('');

export function saidTimes(memory: Pick<MemoryStore, 'noteScope' | 'providerScopesOf' | 'read'>, characterIds: () => readonly string[]): SaidAt {
  const archived = (recordId: string, noteScope: string): { content: string; createdAt: number }[] => {
    for (const characterId of characterIds()) for (const providerScope of memory.providerScopesOf(characterId)) {
      const scope = { characterId, providerScope };
      if (memory.noteScope(scope) !== noteScope) continue;
      const said: { content: string; createdAt: number }[] = [];
      for (let messageOffset: number | undefined = 0; messageOffset !== undefined;) {
        const page: ReturnType<MemoryStore['read']> = memory.read(scope, recordId, { messageOffset, messageLimit: 10, textLimit: PAGE_TEXT });
        for (const message of page?.messages ?? []) if (message.role === 'user') said.push(message);
        messageOffset = page?.nextMessageOffset;
      }
      return said;
    }
    return [];
  };
  return (recordId, noteScope, messages) => {
    let said: { content: string; createdAt: number }[];
    try { said = archived(recordId, noteScope); } catch { return messages; } // the plan is still noted, from the segment's start
    const timed: TimedMessage[] = messages.slice();
    let before = said.length;
    for (let index = timed.length - 1; index >= 0; index--) {
      if (timed[index].role !== 'user') continue;
      const content = head(timed[index].content);
      for (let k = before - 1; k >= 0; k--) if (said[k].content === content) { timed[index] = { ...timed[index], at: said[k].createdAt }; before = k; break; }
    }
    return timed;
  };
}
