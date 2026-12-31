/**
 * How far a hand at her face moves its goal out because its fingers came too close to her (arm-reach.ts, the "push"), as a law of time, not of
 * frames (wrist round 3, docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1827, T-1833, T-1859, T-1862).
 *
 * Measured on the hand as drawn, after the arm is solved: below CLEAR_MIN_M the push grows by what is missing, at PUSH_GAIN_PER_S of it per
 * second (60: a frame at 60 fps adds the whole of it, as before); above CLEAR_MIN_M + HOLD_BAND_M it eases back at RETURN_M_PER_S; between, it
 * holds. Before, both went once per drawn frame: the push came back at 9 mm/s at 30 fps and 36 at 120 (the hand stayed out seconds longer at
 * 30 fps), and grew twice as fast at 60 as at 30. At 60 fps the numbers are the same as before, bit for bit (1/60 s × 60 is exactly 1).
 * A redraw that took no time (Codex T-1840) changes nothing.
 */
import { clampDelta } from './dynamics';

/** The fingers are kept this far off her surface (m), measured as drawn (a margin: the hand is still arriving when it is measured). */
export const CLEAR_MIN_M = 0.02; // round 6: 1.2 cm left a chin touch 3 mm in while her head nodded into the hand
/** Above CLEAR_MIN_M by this (m) the push eases back; between, it holds. */
export const HOLD_BAND_M = 0.01;
/** A hand this far off her (m) or farther only lets the push ease back: its clearance need not be read more closely (Codex T-1858). */
export const FAR_M = CLEAR_MIN_M + HOLD_BAND_M + 0.001;
/** The most a goal is pushed out (m). */
export const PUSH_MAX_M = 0.06;
/** How fast the push eases back once there is room (m/s): 0.3 mm a frame at 60 fps, as before. */
export const RETURN_M_PER_S = 0.018;

/**
 * The push after a frame of `dt` seconds whose hand, as drawn, was `margin` (m) off her surface (null: not measured; the push stays).
 * `seen`: how much of the push the drawn hand has received so far (its own spring carries it in, arm-reach.ts). What is missing is asked of the push on top of what the hand already has, not on top of all that was asked: the old law
 * added it again every frame while the springs were still bringing the last of it, so the push ran on to its 60 mm cap and the hand
 * stood back 50 mm from a cheek it was meant to keep 20 to 30 off (Codex T-1842, T-1843). A level, not a rate: a long frame or a dropped
 * one asks no more than a short one (Codex T-1865, T-1872: no gap to fill).
 */
export function nextPush(push: number, margin: number | null, dt: number, seen = push): number {
  // Every dt edge as the springs read it (dynamics.ts): NaN or negative is no time, at most MAX_FRAME_DELTA (a hand idle for a while starts fresh).
  const step = clampDelta(dt);
  // A redraw that took no time (Codex T-1840) asks nothing: the hand has not moved since it was last measured.
  if (margin === null || !Number.isFinite(margin) || !(step > 0)) return push;
  if (margin < CLEAR_MIN_M) return Math.min(PUSH_MAX_M, Math.max(push, (Number.isFinite(seen) ? seen : push) + (CLEAR_MIN_M - margin)));
  if (margin > CLEAR_MIN_M + HOLD_BAND_M) return Math.max(0, push - RETURN_M_PER_S * step);
  return push;
}
