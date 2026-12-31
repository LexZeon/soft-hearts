/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): how each kind of loose thing swings, as what one feels (how quick, how soon still)
 * rather than a file's stiffness and drag; turned into the solver's own numbers here (../vrm-spring/vrm-springs.ts, the spec's step).
 * Measured against the bundled models' own rigid bodies (scripts/dev/mmd-spring/numbers.ts). No gravity of its own: a model is drawn as it hangs, so
 * its rest is where it comes back to.
 */
import type { SpringManner } from '../model-adapter/types';
import type { SwingKind } from './names';

export interface Feel {
  /** How quick a 10 cm piece swings (rad/s); a longer chain is slower, a shorter quicker (a pendulum's √length), within `range`. */
  readonly quick: number;
  readonly range: readonly [number, number];
  /** Damping ratio: how soon it is still (1: no swing back at all). */
  readonly still: number;
  /** What the file would not say (../model-adapter/types.ts SpringManner). */
  readonly manner: SpringManner;
  /** Its thickness against her body (m). */
  readonly radiusM: number;
}
export const FEEL: Readonly<Record<SwingKind, Feel>> = Object.freeze({
  hair: { quick: 15, range: [9, 20], still: 0.5, manner: { swing: 0.8, air: 0.4, most: 8, spin: 14, hang: 0.7, bend: 0.6 }, radiusM: 0.012 },
  skirt: { quick: 15, range: [10, 18], still: 0.6, manner: { swing: 0.8, air: 0.15, most: 8, spin: 14, hang: 0.7, bend: 0.6 }, radiusM: 0.035 },
  cape: { quick: 14, range: [10, 18], still: 0.6, manner: { swing: 0.8, air: 0.15, most: 8, spin: 14, hang: 0.7, bend: 0.6 }, radiusM: 0.015 },
  tail: { quick: 17, range: [8, 16], still: 0.5, manner: { swing: 0.8, air: 0.15, most: 8, spin: 14, hang: 0.7, bend: 0.6 }, radiusM: 0.03 },
  ribbon: { quick: 14, range: [9, 18], still: 0.5, manner: { swing: 0.8, air: 0.15, most: 8, spin: 14, hang: 0.7, bend: 0.6 }, radiusM: 0.01 },
});
/** Hair that only comes loose while she lies (../sleep-hair.ts): heavy with sleep. It sinks to where it hangs and does not swing back, and no head put down cracks it like a whip. How much of a short cut gives in as well: ../vrm-spring/hair-rest.ts SLUMP. */
export const ASLEEP: Feel = Object.freeze({ ...FEEL.hair, quick: 10, range: [7, 14] as const, still: 1.2 });
/** Hair standing up at rest (a sprig) barely moves: this much quicker. */
export const UPRIGHT_QUICKER = 1.4;
/** And a sprig that comes over at its end, which else hangs, is as damped as this: what brushes it is not flicked. */
export const SPRIG_STILL = 1.2;
/** Below the first joint each is swung by the one above: damped less than this, a long chain whips up at every joint. */
export const CHAIN_STILL = 0.8;

/** One joint's solver numbers: its bone `lengthM` long, the `k`th on a chain `chainM` long in all. */
export function jointFeel(feel: Feel, lengthM: number, chainM: number, hangs: boolean, k: number): { stiffness: number; dragForce: number } {
  const quick = Math.min(feel.range[1], Math.max(feel.range[0], feel.quick * Math.sqrt(0.1 / Math.max(0.02, chainM)))) * (hangs ? 1 : UPRIGHT_QUICKER);
  const still = k > 0 ? Math.max(CHAIN_STILL, feel.still) : feel.still;
  // The solver: speed gained toward rest per 1/60 s is `stiffness` (m/s), so ω² = 60·stiffness/length; drag is the share of speed lost per 1/60 s.
  return { stiffness: quick * quick * lengthM / 60, dragForce: 1 - Math.exp(-2 * still * quick / 60) };
}
