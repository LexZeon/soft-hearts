/**
 * Her eyes as the close moments read them (T-1265 follow-up, docs/claude/2026-12-15-gaze-follows-real-head.md "后续").
 *
 * Two different questions, kept apart:
 *   - where her head points are (the kiss's aim below her eyes, her mouth, the hug's ear, her head's shape now): these are measured from the
 *     line between her eyes, and need two points. A model born with one eye bone has a stand-in for the other, its real eye mirrored across
 *     her head (model/eye-slots.ts, `BodySense.eyeStandIn`); it moves with her head, so it serves for that line.
 *   - which of her eyes are there to be seen (in the window, in the frame): only eyes really read this frame. The stand-in is never one: a
 *     one-eyed face has one eye to show.
 * An eye she has that cannot be read now is unknown for both (null): she has not arrived, and the bounded wait decides (T-264). That is what
 * tells a one-eyed model (`oneEye` set, its other slot empty by birth) from a two-eyed one whose eye is missing this frame (no `oneEye`).
 * A model with no eye bones has neither, as before. With two eyes read nothing here differs from reading them directly.
 *
 * Pure.
 */
import type { EyeSide, V3 } from './lens-align';

/** What the eye readers take from her sense (BodySense has it). */
export interface EyeReading {
  /** Her eyes as read this frame (each null when absent or not read). */
  eyes: { left: V3 | null; right: V3 | null };
  /** A one-eyed model's only eye (BodySense.oneEye). */
  oneEye?: EyeSide;
  /** That model's stand-in for its missing eye (BodySense.eyeStandIn): for head geometry only. */
  eyeStandIn?: V3;
}

/** The line her head points are measured from: both eyes read, or a one-eyed model's read eye and its stand-in; null otherwise. */
export function eyeLineNow(s: EyeReading): { left: V3; right: V3 } | null {
  const l = s.eyes.left, r = s.eyes.right;
  if (l && r) return { left: l, right: r };
  const side = s.oneEye, real = side ? s.eyes[side] : null, other = s.eyeStandIn;
  if (!side || !real || !other) return null;
  return side === 'left' ? { left: real, right: other } : { left: other, right: real };
}

/** The eyes there to be seen now: both, or a one-eyed model's own; null when an eye she has is not read (never the stand-in). */
export function eyesSeenNow(s: EyeReading): V3[] | null {
  const l = s.eyes.left, r = s.eyes.right;
  if (l && r) return [l, r];
  const real = s.oneEye ? s.eyes[s.oneEye] : null;
  return real && eyeLineNow(s) ? [real] : null;
}
