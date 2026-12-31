/**
 * The computer's clock was put somewhere else (set by hand, corrected over the network, another system on the same machine), so the times
 * her mood keeps stand against the wrong hour. Moved by the same amount, "how long ago" stays what it was: nothing is waited for twice,
 * nothing is recovered for free. Who notices the change, and by how much: electron/mood/mood-clock.ts.
 * Every time in MoodState belongs here; tests/mood-clock.test.ts walks a full state and fails on one that was left out.
 */
import type { MoodCue, MoodState } from './mood';

/** Less than this is the two clocks drifting apart, or a small correction; more is a clock that was moved. */
export const CLOCK_MOVED_MS = 10_000;
/** For a reader that keeps the highest hour it has seen: a small step back does not take it back, a moved clock does. */
export const clockMark = (mark: number, at: number): number => mark - at < CLOCK_MOVED_MS ? Math.max(mark, at) : at;

/** Moves the named times of one record in place; a time that is not there (null, absent) stays that way. Never below 0: a clock can come up in 1970. */
export function moveTimes<T extends object>(by: number, owner: T | null | undefined, ...keys: (keyof T)[]): void {
  for (const key of owner ? keys : []) { const at = owner![key]; if (typeof at === 'number') (owner as Record<keyof T, unknown>)[key] = Math.max(0, at + by); }
}

/** Changes the state in place (whoever holds it at that moment holds the moved one). */
export function moveMoodTimes(state: MoodState, by: number): void {
  if (!Number.isFinite(by) || by === 0) return;
  const to = (at: number) => Math.max(0, at + by);
  const cue = (value: MoodCue | null | undefined): void => { if (value) { moveTimes(by, value, 'at', 'until'); cue(value.under); } };
  moveTimes(by, state, 'updatedAt', 'lastInteractionAt', 'lastRuaAt', 'lastCryingAt', 'lastLookAt', 'lastMotionAt', 'lastSpeechAt', 'lastBlushAt', 'lastTouchAnswerAt', 'touchCueAt');
  state.speechTimes = state.speechTimes.map(to);
  if (state.touchAnswers) state.touchAnswers = state.touchAnswers.map(to);
  for (const source of Object.values(state.freshness)) moveTimes(by, source, 'lastEventAt', 'recoveredAt');
  for (const sample of state.trend) moveTimes(by, sample, 'at');
  moveTimes(by, state.reason, 'at'); moveTimes(by, state.reunion, 'at'); moveTimes(by, state.blushCue, 'at', 'until'); moveTimes(by, state.hurt, 'at', 'since', 'causeAt'); moveTimes(by, state.wants, 'at', 'since', 'eased'); moveTimes(by, state.waited, 'at');
  cue(state.cue);
}
