/**
 * 2026-12-21: her answer to a touch keeps its own count. You touched her first, so it is not her seeking you out: it neither uses nor moves
 * what she says on her own (lastSpeechAt, speechTimes, unanswered lines), and those never hold it back. In the companion window: at least
 * `gapMs` apart, at most `perHour` in an hour (numbers: shared/behaviors/touch-response/knobs.ts); in Unbound: no cap, nothing counted.
 * Record: docs/claude/2026-12-21-touch-speech-waits.md. Pure; the state is mood.ts's.
 */
export interface TouchAnswerCap { readonly gapMs: number; readonly perHour: number }

export interface TouchAnswerLedger {
  /** Answers said in the companion window in the last hour (persisted; absent: none). */
  touchAnswers?: number[];
  /** The last of them, said or not: the gap runs from here (persisted). */
  lastTouchAnswerAt?: number;
  /** The speech cue now out for a touch, either place (memory only): a claim of it, or its end without a line, is told apart by this. */
  touchCueAt?: number;
}

const HOUR = 3_600_000;

export function recentTouchAnswers(times: readonly number[], now: number): number[] {
  return times.filter(at => at > now - HOUR && at <= now).slice(-30);
}

/** Too soon after the last answer, or the hour's answers are used up. */
export function touchAnswerFull(state: Readonly<TouchAnswerLedger>, cap: TouchAnswerCap, now: number): boolean {
  if (state.lastTouchAnswerAt !== undefined && now - state.lastTouchAnswerAt < cap.gapMs) return true;
  return recentTouchAnswers(state.touchAnswers ?? [], now).length >= cap.perHour;
}

/** An answer's cue goes out; `counted`: the companion window. */
export function chargeTouchAnswer(state: TouchAnswerLedger, now: number, counted: boolean): void {
  state.touchCueAt = now;
  if (!counted) return;
  state.lastTouchAnswerAt = now;
  state.touchAnswers = [...recentTouchAnswers(state.touchAnswers ?? [], now), now].slice(-30);
}

/** The cue of `at` ended with no line said: it leaves the hour's count (the gap stays). True: it was an answer's cue. */
export function refundTouchAnswer(state: TouchAnswerLedger, at: number): boolean {
  const index = state.touchAnswers?.lastIndexOf(at) ?? -1;
  if (index >= 0) state.touchAnswers!.splice(index, 1);
  return index >= 0 || state.touchCueAt === at;
}

/** The two persisted fields, checked (mood.ts restoreMoodState); false: the saved state is not usable. */
export function restoreTouchAnswers(data: Readonly<TouchAnswerLedger>, state: TouchAnswerLedger): boolean {
  const time = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
  if (data.touchAnswers !== undefined && !(Array.isArray(data.touchAnswers) && data.touchAnswers.length <= 30 && data.touchAnswers.every(time))) return false;
  if (data.lastTouchAnswerAt !== undefined && !time(data.lastTouchAnswerAt)) return false;
  if (data.touchAnswers) state.touchAnswers = [...data.touchAnswers];
  if (data.lastTouchAnswerAt !== undefined) state.lastTouchAnswerAt = data.lastTouchAnswerAt;
  return true;
}
