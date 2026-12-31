// The words heard lately for one character: the talk memory's and the raw text of the segments still in memory, oldest first, the end of them
// cut to `maxChars`; `talk` null: without "just talk". Memory only; null when nothing was heard. Who may read them, and when, is the core's (electron/senses/listen-together/core.ts).
import { LISTEN_LIMITS, segmentText, type ListenSegment } from '../../../shared/senses/listen-together';
import type { TalkMemory } from './talk-memory';

export function heardWords(from: { talk: TalkMemory | null; segments: readonly ListenSegment[] }, character: string, now: number, maxChars: number, ms: number = LISTEN_LIMITS.talkMemoryMs): string | null {
  const since = now - ms, pieces: { at: number; text: string }[] = [];
  const talk = from.talk?.view(character, now, ms);
  if (talk) pieces.push({ at: talk.endedAt, text: talk.text });
  for (const segment of from.segments) {
    const text = segment.lastHeardAt >= since ? segmentText(segment, since) : '';
    if (text.trim()) pieces.push({ at: segment.lastHeardAt, text });
  }
  const all = pieces.sort((a, b) => a.at - b.at).map(piece => piece.text.trim()).join('\n').trim();
  return all ? all.slice(-Math.max(1, maxChars)) : null;
}
