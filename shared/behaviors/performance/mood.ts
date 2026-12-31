/**
 * 表演层 (I-290 step 1): her mood tunes how her body moves, not what it does (docs/claude/2026-11-12-motion-functions-idea.md, the
 * hormone table): excited (D and N high) a little quicker with a touch of bounce and bigger; comfortable (E high) damping near 1, smooth;
 * stressed (C high) smaller, quicker and stiffer; sleepy (A) slower, stiffer, half a beat late.
 * Reads her mood's numbers only (D, N, E, C 0..100 with 50 neutral; A 0..1); writes nothing to her mood. Pure.
 */
import { PERFORMANCE_KNOBS } from './knobs';

export interface MoodNumbers { D?: number; N?: number; E?: number; C?: number; A?: number }
export interface MoodMotion {
  /** Multiplies the springs' frequency (1: the table's own, dynamics.ts MOTION_GROUPS). */
  hz: number;
  /** The damping ratio to use in place of the group's own, as an offset added to it (0: the group's own). */
  zeta: number;
  /** Multiplies how big her performed moves are. */
  amp: number;
  /** Multiplies the chain's lags. */
  lag: number;
  /** I-302: multiplies her approach-type moves (her head brought toward you as a sentence starts); absent: 1. */
  toward?: number;
}
export const NEUTRAL_MOTION: Readonly<MoodMotion> = Object.freeze({ hz: 1, zeta: 0, amp: 1, lag: 1 });

const n = (x: unknown, d: number) => typeof x === 'number' && Number.isFinite(x) ? x : d;
const pos = (x: number) => Math.max(0, Math.min(1, x));

export function moodMotion(values: MoodNumbers | null | undefined): MoodMotion {
  if (!values) return NEUTRAL_MOTION;
  const k = PERFORMANCE_KNOBS.mood;
  const excited = pos(((n(values.D, 50) - 50) + (n(values.N, 50) - 50)) / 100), comfort = pos((n(values.E, 50) - 50) / 50);
  const stress = pos((n(values.C, 50) - 50) / 50), sleepy = pos(n(values.A, 0));
  let zeta = k.excitedZeta * excited + k.stressZeta * stress + k.sleepyZeta * sleepy;
  zeta *= 1 - k.comfortZetaToOne * comfort; // comfort brings the damping back toward the group's own
  return {
    hz: Math.max(0.5, 1 + k.excitedHz * excited + k.stressHz * stress + k.sleepyHz * sleepy),
    zeta,
    amp: Math.max(0.3, 1 + k.excitedAmp * excited + k.stressAmp * stress + k.sleepyAmp * sleepy),
    lag: Math.max(0.5, 1 + k.sleepyLag * sleepy),
  };
}

/**
 * I-302 round 1 (shared/behaviors/motion-style/): her character under her mood, "base × now": the springs' frequency times her speed,
 * her performed moves times her size, the approach-type ones times her approach. Neutral factors (the switch off, or all 50): `motion`
 * itself. The damping and the lags stay her mood's.
 */
export function withCharacter(motion: MoodMotion, own: { size: number; speed: number; approach: number } | null | undefined): MoodMotion {
  if (!own || (own.size === 1 && own.speed === 1 && own.approach === 1)) return motion;
  return { ...motion, hz: motion.hz * own.speed, amp: motion.amp * own.size, toward: (motion.toward ?? 1) * own.approach };
}

/** A group's spring under this mood (`base`: the group's own; the damping kept inside the knobs' bounds). Quantized, so a mood that drifts does not retune every frame. */
export function tunedSpring(base: { hz: number; zeta?: number }, motion: MoodMotion): { hz: number; zeta: number } {
  const k = PERFORMANCE_KNOBS.mood, q = (x: number) => Math.round(x * 100) / 100;
  return { hz: q(base.hz * motion.hz), zeta: q(Math.min(k.zetaMax, Math.max(k.zetaMin, (base.zeta ?? 1) + motion.zeta))) };
}
