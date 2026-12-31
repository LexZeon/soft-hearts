/**
 * Longing (M) and what eases it. Pure; shared/foundation/mood.ts keeps the state.
 *
 * M is the time since the last real interaction, past a grace, up to 100, less its ease (I-085: she saw you there, your foreheads met). The ease
 * stands against the 100 she feels, not against all the hours: taken off the hours, it was gone within the second once she had missed you past
 * the top (c651; about three and a half days on the default card). Past the top the hours go on filling the ease back up, at the pace she misses
 * you with, so what eased her holds for hours and she goes on missing you.
 *   eased while M still grows     100-point curve minus the ease, as it always was
 *   eased at the top              100 − ease at once, then up again at `longing.perHour`
 *   a real interaction            both back to 0 (mood.ts noteResponse)
 */
import type { MoodParameters, MoodState } from './mood';

const HOUR = 3_600_000, TOP = 100;

/** What the hours alone say at `at`, with no top. */
function byTheHours(state: MoodState, at: number, p: MoodParameters): number {
  return state.lastInteractionAt === null ? 0 : Math.max(0, at - state.lastInteractionAt - p.longing.graceMs) / HOUR * p.longing.perHour;
}

/** Moves M and its ease from `from` to `now`, in place. */
export function moveLonging(state: MoodState, from: number, now: number, p: MoodParameters): void {
  const hours = byTheHours(state, now, p);
  if (state.longingEase) state.longingEase = Math.max(0, state.longingEase - (Math.max(0, hours - TOP) - Math.max(0, byTheHours(state, from, p) - TOP)));
  state.longing = Math.max(0, Math.min(TOP, hours) - (state.longingEase ?? 0));
}

/**
 * The ease a saved file may still hold: never more than what is missing from the 100 she was saved at. The old sum added to it at every touch past
 * the top (144 after twelve), a number the file check refused, so her whole mood file stopped loading; this reads such a file as she was saved.
 */
export function keptEase(saved: number, longing: number): number {
  return Math.min(saved, TOP - longing);
}

/** Eases M by `by`, in place: never more than the longing she has now (nothing is stored up against the future), and only once there is any to ease. */
export function easeLonging(state: MoodState, by: number | undefined): void {
  if (by === undefined || !Number.isFinite(by) || by <= 0 || state.lastInteractionAt === null) return;
  const whole = state.longing + (state.longingEase ?? 0);
  state.longingEase = Math.min(whole, (state.longingEase ?? 0) + by);
  state.longing = Math.max(0, whole - state.longingEase);
}
