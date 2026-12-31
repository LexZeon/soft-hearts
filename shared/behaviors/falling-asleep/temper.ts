/**
 * I-078 step 4: how SHE falls asleep and comes round, from her mood now (against her own usual: shared/mood/reading.ts), her way of moving
 * and her 睡相. Pure; at her usual, with a middle character, every number is the knob's own.
 *
 *   N (excited, wound up)  nods more often and catches herself, her lids pop open again; comes round quicker
 *   C (tense, burdened)    shifts more before she is comfortable, knits her brow more when called, smiles less
 *   E (settled)            shifts less, closes her eyes slower, breathes longer, hardly frowns
 *   O (close), M (longing) looks at you longer before her eyes close and when she knows you, turns to you more, smiles more
 *   D (pleased)            smiles a little more
 *   A (sleep pressure)     nods deeper, takes longer to come round, is stirred by your coming back less often
 *   hurt                   she knows you, but does not smile and looks away sooner
 * How she moves (motion-style's own factors: size, speed) and her 睡相 (-1 calm .. 1 restless) scale the size, the pace and the shifting.
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import { FALLING_ASLEEP_KNOBS, type FallingAsleepKnobs } from './knobs';

export interface SleeperStyle { readonly size: number; readonly speed: number }
export interface Sleeper {
  /** Nodding off: how many dips, the deepest one (rad), seconds seated before she lies down. */
  readonly dips: number; readonly depth: number; readonly dwellS: number;
  /** Getting comfortable: how many shifts, their size. */
  readonly shifts: number; readonly shiftSize: number;
  readonly heavy: number; readonly lastLookS: number; readonly closeS: number; readonly popChance: number;
  readonly breathHz: number; readonly deeper: number;
  readonly groggyS: number; readonly lookS: number; readonly frown: number; readonly smile: number; readonly turn: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const up = (v: number) => Math.max(0, v);

export function sleeperNow(mood: Readonly<HerMood> | null, style: SleeperStyle, habit: number, hurt: boolean, rng: () => number, k: FallingAsleepKnobs = FALLING_ASLEEP_KNOBS): Sleeper {
  const O = liftOf(mood, 'O'), E = liftOf(mood, 'E'), N = liftOf(mood, 'N'), C = liftOf(mood, 'C'), D = liftOf(mood, 'D');
  const M = clamp((mood?.M ?? 0) / 100, 0, 1), sleepy = sleepyOf(mood ?? { A: 0.7 }), h = clamp(Number.isFinite(habit) ? habit : 0, -1, 1);
  const size = clamp(style.size, 0.6, 1.4), speed = clamp(style.speed, 0.6, 1.4);
  const near = gain(O, 0.5, 0.45, 1.6) * (1 + 0.4 * M) * (hurt ? 0.5 : 1);
  const between = (range: readonly [number, number], at: number) => Math.round(clamp(range[0] + (range[1] - range[0]) * at, range[0], range[1]));
  return {
    dips: between(k.nod.dips, 0.25 + 0.4 * rng() + 0.5 * N - 0.25 * E),
    depth: k.nod.depth * size * (0.85 + 0.15 * sleepy),
    dwellS: k.nod.dwellS * (1 + 0.3 * up(N) + 0.15 * up(C) - 0.25 * up(E)) * (0.85 + 0.3 * rng()),
    shifts: between(k.nestle.times, 0.2 + 0.3 * rng() + 0.6 * up(C) - 0.35 * up(E) + 0.35 * h),
    shiftSize: k.nestle.size * size * (1 + 0.35 * up(C) - 0.25 * up(E)) * (1 + 0.35 * h),
    heavy: k.lids.heavy,
    lastLookS: k.lids.lastLookS * near,
    closeS: k.lids.closeS * gain(E, 0.35, 0.75, 1.4) * (1 - 0.2 * up(N)) / speed,
    popChance: clamp(k.lids.popChance + 0.45 * up(N) + 0.3 * up(C) - 0.15 * up(E), 0, 0.9),
    breathHz: k.breath.rateHz * (1 - 0.12 * E + 0.12 * up(C)),
    deeper: k.breath.deeper,
    groggyS: k.wake.groggyS * (0.7 + 0.3 * sleepy) * clamp(1 - 0.35 * N + 0.2 * up(C), 0.55, 1.5) / speed,
    lookS: k.wake.lookS * near,
    frown: clamp(k.wake.frown * (1 + 0.8 * C - 0.4 * up(E)), 0, 0.8),
    smile: hurt ? 0.06 : clamp(k.wake.smile * gain(O, 0.5, 0.5, 1.5) * gain(D, 0.25, 0.8, 1.25) * (1 - 0.4 * up(C)), 0.08, 0.85),
    turn: k.wake.turn * gain(O, 0.4, 0.4, 1.4) * (hurt ? 0.3 : 1),
  };
}

/** You came back and she was asleep: whether it stirs her this time. */
export function stirredByReturn(mood: Readonly<HerMood> | null, awayMinutes: number, sinceLastMs: number, roll: number, k: FallingAsleepKnobs = FALLING_ASLEEP_KNOBS): boolean {
  if (!(awayMinutes >= k.back.awayMinutes) || !(sinceLastMs >= k.back.cooldownMinutes * 60_000)) return false;
  const M = clamp((mood?.M ?? 0) / 100, 0, 1), deep = sleepyOf(mood ?? { A: 0.7 });
  const chance = k.back.chance * gain(liftOf(mood, 'O'), 0.4, 0.5, 1.4) * (1 + 0.3 * M) * (1 + 0.2 * up(liftOf(mood, 'N'))) * (1.15 - 0.3 * deep);
  return roll < clamp(chance, 0, 0.95);
}
