/**
 * From her mood and her card to how she keeps you quiet company: how far aside she settles, how often she looks at you and for how long, how much
 * of a smile, how quick. Read against this card's own baseline (../../mood/reading.ts), so at her baseline every number is the one in knobs.ts.
 *   closer (O) or missing you (M): looks sooner and longer, sits less turned away;  tense (C): checks on you more often, shorter, no smile;
 *   sleepy (A): fewer looks, slow, heavy lids;  lively (N): quicker;  happy or at ease (D, E): more of a smile;
 *   card: close and comfortable ones look more, cautious ones less and more aside, playful ones quicker with a bigger tilt.
 */
import type { MoodTendency } from '../../foundation/mood';
import { gain, herMoodNow, liftOf, sleepyOf, type HerMoodSource } from '../../mood/reading';
import { QUIET_LOOK_KNOBS as K } from './knobs';

export interface QuietDrive { aside: number; every: number; hold: number; smile: number; tilt: number; pace: number; lids: number }
export const QUIET_DRIVE_BASE: Readonly<QuietDrive> = Object.freeze({ aside: 1, every: K.look.every, hold: K.look.hold, smile: 1, tilt: 1, pace: 1, lids: 0 });

type Weights = Partial<Record<MoodTendency, number>> | null | undefined;
const clamp = (v: number, lo: number, hi: number) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
const lean = (weights: Weights, key: MoodTendency) => clamp((weights?.[key] ?? 1) - 1, -1, 1);

/** `weights`: the card's tendencies (1: as everyone). */
export function quietDrive(view: HerMoodSource | null | undefined, weights?: Weights): QuietDrive {
  const mood = herMoodNow(view), O = liftOf(mood, 'O'), C = liftOf(mood, 'C'), N = liftOf(mood, 'N'), D = liftOf(mood, 'D'), E = liftOf(mood, 'E');
  const missing = clamp((mood?.M ?? 0) / 100, 0, 1), sleepy = sleepyOf(mood), tense = Math.max(0, C);
  const near = lean(weights, 'close'), easy = lean(weights, 'comfortable'), wary = lean(weights, 'cautious'), play = lean(weights, 'playful');
  const often = gain(O, 0.5, 0.5, 1.5) * (1 + 0.6 * missing) * (1 + 0.35 * tense) * clamp(1 + 0.35 * near + 0.15 * easy - 0.3 * wary, 0.5, 1.6) * (1 - 0.5 * sleepy);
  return {
    aside: clamp(gain(O, -0.35, 0.6, 1.35) * (1 - 0.3 * missing) * (1 - 0.2 * near + 0.25 * wary), 0.45, 1.5),
    every: clamp(K.look.every / Math.max(0.1, often), ...K.look.everyRange),
    hold: clamp(K.look.hold * gain(O, 0.4, 0.6, 1.4) * (1 + 0.3 * missing) * (1 - 0.35 * tense) * (1 - 0.3 * sleepy) * (1 + 0.2 * easy), ...K.look.holdRange),
    smile: clamp(gain(0.5 * O + 0.3 * E + 0.2 * D, 0.7, 0.2, 1.7) * (1 - 0.8 * tense) * (1 - 0.3 * sleepy), 0, 1.7),
    tilt: clamp((1 + 0.6 * play) * gain(D, 0.3, 0.7, 1.3), 0.3, 1.8),
    pace: clamp(gain(N, 0.3, 0.7, 1.3) * (1 + 0.15 * play) * (1 - 0.35 * sleepy), 0.5, 1.5),
    lids: 0.22 * sleepy,
  };
}
