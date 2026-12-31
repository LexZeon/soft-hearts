/**
 * How she goes to where she sleeps when that is behind her (full screen; the gait does it: src/unbound/gait-back.ts). Pure.
 *
 *   O (close), M (longing)  she keeps her face to you over a longer way, and turns back to you earlier on a long one
 *   hurt                    she turns away and goes; only the last steps bring her round
 *   N (wound up)            a little quicker;  E (settled), A (sleepy) a little slower
 *   her way of moving       size and speed (motion-style)
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import type { SleeperStyle } from '../falling-asleep';
import { GOING_TO_BED_KNOBS, type GoingToBedKnobs } from './knobs';

export interface BedWay { readonly backM: number; readonly lastM: number; readonly speedMps: number; readonly stepM: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function bedWay(mood: Readonly<HerMood> | null, style: SleeperStyle | null, hurt: boolean, k: GoingToBedKnobs['way'] = GOING_TO_BED_KNOBS.way): BedWay {
  const O = liftOf(mood, 'O'), M = clamp((mood?.M ?? 0) / 100, 0, 1), sleepy = sleepyOf(mood ?? { A: 0.7 }), near = gain(O, 0.4, 0.6, 1.4) * (1 + 0.25 * M);
  return {
    backM: hurt ? 0.1 : k.backM * near,
    lastM: k.lastM * (hurt ? 0.75 : clamp(near, 0.8, 1.3)),
    speedMps: clamp(k.speedMps * gain(liftOf(mood, 'N'), 0.25, 0.85, 1.2) * gain(liftOf(mood, 'E'), -0.12, 0.88, 1.1) * (1.12 - 0.12 * sleepy) * clamp(style?.speed ?? 1, 0.8, 1.2), 0.28, 0.6),
    stepM: clamp(k.stepM * clamp(style?.size ?? 1, 0.8, 1.2), 0.18, 0.34),
  };
}
