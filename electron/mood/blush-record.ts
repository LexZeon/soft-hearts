/**
 * What an accepted event did to her blush, read off her mood's own trend (split out of mood.ts, 2026-12-23): for the blush host's own
 * bookkeeping (#26) and for the experience record. Pure: reads the state after the event, writes nothing.
 */
import type { MoodEvent, MoodParameters, MoodState } from '../../shared/foundation/mood';

/** Closeness gained in the `windowMs` up to `at`. */
export const closenessGained = (state: MoodState, at: number, windowMs: number): number =>
  state.trend.filter(sample => sample.at > at - windowMs && sample.at <= at).reduce((sum, sample) => sum + sample.delta.O, 0);

/** Did this event raise her blush (the cue is new and its own), how much closer it brought her, and how much the window has in all. */
export function blushOutcome(state: MoodState, eventId: string, previousCueId: string | null, windowMs: number) {
  const cue = state.blushCue;
  return { cue: cue && cue.id === eventId && previousCueId !== eventId ? { ...cue } : null,
    rise: [...state.trend].reverse().find(sample => sample.id === eventId)?.delta.O ?? 0, total: closenessGained(state, state.updatedAt, windowMs) };
}

/** The same for the experience record: numbers and closed categories only. */
export function blushRecord(state: MoodState, event: MoodEvent, previousCueId: string | undefined, p: Pick<MoodParameters, 'fastWindowMs' | 'fastThreshold'>) {
  const cue = state.blushCue, last = state.trend.at(-1), sample = last?.id === event.id ? last : null;
  return { event: { type: event.type, context: 'context' in event ? event.context : undefined }, raised: !!cue && cue.id === event.id && previousCueId !== event.id,
    applied: sample ? { O: sample.delta.O, E: sample.delta.E, N: sample.delta.N } : null, total: closenessGained(state, state.updatedAt, p.fastWindowMs), threshold: p.fastThreshold };
}
