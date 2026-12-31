/** What of a mood cue the inner loop reads (./inner-loop.ts); anything else of it stays with the mood. */
import type { InnerLoopCueKind } from '../../../shared/initiative/inner-loop';

/** Not over, and not from later. `asOf` (MoodHost.asOf): the hour it was noted at, as the clock counts now (a turn held while the clock was set back). */
export const cueOpen = (cue: { at: number; until: number }, now: number, asOf?: (at: number) => number): boolean => cue.until > now && (asOf?.(cue.at) ?? cue.at) <= now;

/** `withSource`: a listen-together pause-point cue too (silence, or a speech cue the opening choice gave a focus, I-020 #10). */
export function innerCue(value: unknown, withSource = false): { id: string; kind: InnerLoopCueKind; at: number; until: number } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const cue = value as Record<string, unknown>;
  if ((cue.kind !== 'motion' && cue.kind !== 'speech') || (!withSource && cue.source !== undefined)
    || typeof cue.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/u.test(cue.id)
    || typeof cue.at !== 'number' || !Number.isFinite(cue.at) || typeof cue.until !== 'number' || !Number.isFinite(cue.until)) return null;
  return { id: cue.id, kind: cue.kind, at: cue.at, until: cue.until };
}
