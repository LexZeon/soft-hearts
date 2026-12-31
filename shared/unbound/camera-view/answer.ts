/**
 * You brought the camera nearer to look at her: what she does about it (I-271; the user's camera is never touched).
 *   reads   O, E, D up and M: she likes being looked at and takes a step towards you, further and quicker the more she does;
 *           C and N up: she would rather have a little room, a small step back; A: too sleepy to go anywhere.
 *   writes  nothing here. Her step nearer is one you can answer: if you do, the existing 'peek-answered' moment gives O and D
 *           (shared/unbound/life/host.ts). Moving the camera itself never pays: a slider must not make her fonder of you.
 * At her baseline she only stays where she is, as today.
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood';

export interface LookedAnswer { kind: 'nearer' | 'back'; /** Her new size over the one she has. */ scale: number; speedMps: number }
const up = (v: number) => Math.max(0, v);
/** Her step back is one step, facing you: anything over 0.6 m her gait walks with her back to you (src/unbound/gait-tuning.ts TRAVEL_START_M). */
export const BACK_STEP_M = 0.5;

export function answerToLook(mood: Readonly<HerMood> | null | undefined): LookedAnswer | null {
  if (!mood) return null;
  const O = liftOf(mood, 'O'), E = liftOf(mood, 'E'), D = liftOf(mood, 'D'), C = liftOf(mood, 'C'), N = liftOf(mood, 'N'), sleepy = sleepyOf(mood);
  if (sleepy > 0.6) return null;
  const want = 0.6 * O + 0.25 * up(E) + 0.2 * D + 0.45 * Math.min(1, up(mood.M) / 100) - 0.7 * up(C) - 0.4 * up(N) - 0.3 * sleepy;
  const speedMps = 0.5 * gain(D + 0.5 * N - sleepy, 0.35, 0.7, 1.4);
  if (want >= 0.14) return { kind: 'nearer', scale: 1 + 0.06 + 0.24 * Math.min(1, (want - 0.14) / 0.6), speedMps };
  if (want <= -0.22) return { kind: 'back', scale: 1 - 0.05 - 0.09 * Math.min(1, (-0.22 - want) / 0.6), speedMps: speedMps * 0.9 };
  return null;
}
