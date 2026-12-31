// I-304: her line when the answer she waited for did not come (docs/claude/2026-12-22-i304-wait-for-answer.md), for the desktop companion. It takes the
// inner loop's way in everything (one opportunity at a time, the same gates, bubble, archive, reading) but not its small model: it is asked of the
// model and the whole persona she talks with, once, and she may say nothing (shared/behaviors/alarms/wait-line.ts). Someone else on the full-screen
// stage says hers through her own stage call (electron/brain/stage-chat/turns.ts).
import { waitLinePrompt } from '../../../shared/behaviors/alarms/wait-line';
import { innerLoopTimeOfDay } from '../../../shared/initiative/inner-loop';
import { parseSenseLine } from '../../../shared/senses';
import type { InnerLoopContextSources } from '../inner-loop/context';

/** Her line, '' for "nothing", null for an answer that is not one line. */
export type OwnLine = (signal: AbortSignal) => Promise<string | null>;

const read = (get: (() => string) | undefined): string => { try { return get?.() ?? ''; } catch { return ''; } };

/** What is asked, from the inner loop's own readers. `waited`: the facts (wait.ts waitedLine). */
export function waitLine(sources: Pick<InnerLoopContextSources, 'persona' | 'language' | 'cardLanguage' | 'mood' | 'recentChat' | 'userActivity'>, localMinute: number, waited: string,
  ask: (prompt: string, signal: AbortSignal) => Promise<string>): OwnLine {
  return async signal => {
    const line = parseSenseLine(await ask(waitLinePrompt({ persona: sources.persona(), language: read(() => sources.language()), mood: read(() => sources.mood()), recentChat: read(sources.recentChat),
      speech: (() => { try { return sources.cardLanguage?.(); } catch { return undefined; } })(), time: innerLoopTimeOfDay(localMinute), waited, activity: read(sources.userActivity) }), signal));
    return line === 'quiet' ? '' : line;
  };
}
