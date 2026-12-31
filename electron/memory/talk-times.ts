/**
 * When the user talked with each character, for 「她知道你和别人聊过」 (shared/behaviors/knows-others/). TIMES ONLY: this file never reads a message's
 * words, title or tags, so nothing said can leave through it (tests/knows-others.test.ts fails when one is read). Kept out of memory.ts,
 * which may only shrink. Nothing is stored.
 */
import type { ProactiveOrigin } from '../../shared/foundation/chat';
import type { MemoryMessage } from '../../shared/memory/memory';

/** One line of the user's to her in an ordinary chat. */
export interface TalkTime {
  readonly at: number;
  /** Her answer was done (or the user's own line, spoken, had grown until then). */
  readonly until: number;
  /** `none`: it failed, or is still on its way. */
  readonly answer: 'whole' | 'stopped' | 'none';
  /** Someone else at the computer said it (I-135). */
  readonly guest?: true;
}
export interface TalkTimes {
  readonly lines: TalkTime[];
  /** On the full-screen stage: when the user said something to someone else and she heard it, and to whom. */
  readonly heard: { readonly at: number; readonly to: string }[];
  /** When she spoke first, by herself. */
  readonly opened: number[];
}
interface TimedRecord { readonly scopeKey: string; readonly updatedAt: number; readonly origin?: ProactiveOrigin; readonly stage?: true; readonly messages: readonly MemoryMessage[] }

/** By character, everything with a time from `since` on (a stretch of chat that goes on past it comes whole). `ownerOf`: whose archive a record is in. */
export function talkTimesOf(records: Iterable<TimedRecord>, ownerOf: (scopeKey: string) => string | undefined, since: number): Map<string, TalkTimes> {
  const out = new Map<string, TalkTimes>();
  for (const record of records) {
    if (record.updatedAt < since) continue;
    const id = ownerOf(record.scopeKey);
    if (!id) continue;
    const times = out.get(id) ?? { lines: [], heard: [], opened: [] };
    out.set(id, times);
    if (record.origin) { if (record.origin.sources.includes('inner')) times.opened.push(record.origin.at); continue; }
    if (record.stage) {
      const line = record.messages[0];
      if (line?.role === 'user' && line.to) times.heard.push({ at: line.createdAt, to: line.to.characterId });
      continue;
    }
    for (const line of record.messages) {
      if (line.role !== 'user') continue;
      const reply = record.messages.find(other => other.role === 'assistant' && other.turnId === line.turnId);
      const answer = reply?.status === 'complete' ? 'whole' : reply?.status === 'stopped' ? 'stopped' : 'none';
      times.lines.push({ at: line.createdAt, until: Math.max(line.createdAt, line.updatedAt, answer === 'none' ? 0 : reply!.updatedAt), answer, ...(line.speaker === 'visitor' ? { guest: true as const } : {}) });
    }
  }
  for (const times of out.values()) times.lines.sort((a, b) => a.at - b.at);
  return out;
}

/** C2 角色页: the newest message of this archive that has words, whoever said it (moved here from MemoryStore.lastActivity). */
export function lastMessageAt(records: Iterable<TimedRecord>, key: string): number | null {
  let last: number | null = null;
  for (const record of records) {
    if (record.scopeKey !== key || record.origin) continue;
    for (const message of record.messages) if (message.content?.trim() && (last === null || message.createdAt > last)) last = message.createdAt;
  }
  return last;
}
