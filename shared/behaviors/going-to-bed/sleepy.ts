/**
 * What being sleepy does to her body on the way to bed (full screen; drawn by src/stage/sleepy-body.ts, her steps by src/unbound/gait-back.ts). Pure.
 * How sleepy, and whose way of being sleepy, both come from her: her mood now against her own usual, and her character.
 *
 *   A (sleep pressure)     everything heavier: lower shoulders and head, lids, smaller and slower steps
 *   N (wound up)           fights it: her head comes up again sooner and higher, her lids open more
 *   E (settled)            gives in: sinks deeper and longer, sways softly
 *   C (tense), hurt        smaller and stiffer: hardly sways, no yawn at you; hurt: her head stays down
 *   D (pleased)            yawns, big;   O (close), M (longing)  looks up at you between two nods
 *   character              clingy: looks up at you more between two nods;  shy: less;  lively: yawns, sways more;  restrained: hardly yawns
 *   her way of moving      size and speed (motion-style)
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import type { SleeperStyle } from '../falling-asleep';
import { GOING_TO_BED_KNOBS, type GoingToBedKnobs } from './knobs';
import type { Sleeperish } from './night';

export interface SleepyWay {
  /** 0..1: how far her back rounds and her shoulders fall. */
  readonly slump: number;
  /** Her head sinking and coming up again: how deep (0..1), how long one sinking takes (s), how much of it is left when she catches herself (0..1). */
  readonly nod: number; readonly sinkS: number; readonly left: number;
  /** Her lids between two nods, and with her head down (0 open .. 1 shut). */
  readonly lids: number; readonly lidsDown: number;
  /** Her weight going from foot to foot (0..1.5). */
  readonly sway: number;
  /** Steps: how uneven in time (0..1), how low her feet are lifted (a share of her usual lift), how much her knees give (m). */
  readonly uneven: number; readonly lift: number; readonly kneesM: number;
  /** How far her weight goes over the foot she stands on (a share), and how much she sinks onto it (m). */
  readonly over: number; readonly bobM: number;
  /** How much farther out her feet come down (m), and how far her body is turned from you as she backs (rad). */
  readonly wideM: number; readonly aside: number;
  /** She yawns on the way (her mouth, eyes and shoulders; no hand). */
  readonly yawns: boolean;
  /** How likely that was, 0..1 (tests, the developer view). */
  readonly yawnShare: number;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const up = (v: number) => Math.max(0, v);
const of = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? clamp((v - 50) / 50, -1, 1) : 0;

export function sleepyWay(mood: Readonly<HerMood> | null, style: SleeperStyle | null, who: Sleeperish | null, hurt: boolean, rng: () => number, k: GoingToBedKnobs['sleepy'] = GOING_TO_BED_KNOBS.sleepy): SleepyWay {
  const D = liftOf(mood, 'D'), O = liftOf(mood, 'O'), E = liftOf(mood, 'E'), N = liftOf(mood, 'N'), C = liftOf(mood, 'C');
  const M = clamp((mood?.M ?? 0) / 100, 0, 1), sleepy = 0.6 + 0.4 * sleepyOf(mood ?? { A: 0.7 }), size = clamp(style?.size ?? 1, 0.7, 1.3), speed = clamp(style?.speed ?? 1, 0.7, 1.3);
  const clingy = of(who?.clingy), shy = of(who?.shy), lively = of(who?.lively), restrained = of(who?.restrained), tight = up(C) + (hurt ? 0.6 : 0);
  // A yawn or none: how much each draws her.
  const yawn = Math.exp(1.4 * clamp(0.8 * lively + 0.6 * D + 0.3 * E - 0.5 * shy - 0.7 * tight, -1.2, 1.2)), none = 0.7 * Math.exp(1.4 * clamp(0.8 * restrained + 0.7 * tight + 0.4 * E - 0.5 * lively, -1.2, 1.2)), yawnShare = yawn / (yawn + none);
  return {
    slump: clamp(k.slump * sleepy * gain(E, 0.15, 0.85, 1.15) * gain(N, -0.3, 0.65, 1.15) * (hurt ? 1.15 : 1), 0, 1.3),
    nod: clamp(k.nod * sleepy * (0.8 + 0.2 * size) * gain(N, -0.35, 0.6, 1.2) * gain(E, 0.15, 0.85, 1.15), 0, 1.3),
    sinkS: k.sinkS * gain(E, 0.3, 0.75, 1.3) * gain(N, -0.35, 0.65, 1.3) / speed,
    left: clamp(0.38 + 0.2 * up(E) - 0.25 * N + (hurt ? 0.25 : 0) - 0.12 * up(O) - 0.08 * M - 0.08 * clingy + 0.06 * shy, 0.08, 0.75),
    lids: clamp(k.lids * (0.7 + 0.3 * sleepy) * gain(N, -0.3, 0.7, 1.2) - 0.05 * up(O) - 0.03 * M, 0.48, 0.85),
    lidsDown: 0.94,
    sway: clamp(k.sway * size * (1 + 0.35 * lively + 0.25 * E - 0.5 * tight), 0.25, 1.5),
    uneven: clamp(k.uneven * sleepy * (1 - 0.3 * up(N)), 0, 1),
    lift: clamp(k.lift * (1.25 - 0.25 * sleepy) * gain(N, 0.3, 0.8, 1.4), 0.2, 1.6),
    kneesM: k.kneesM * sleepy,
    over: clamp(k.over * (0.75 + 0.25 * sleepy) * gain(E, 0.15, 0.85, 1.15) * (1 - 0.35 * tight), 0.45, 1.25),
    bobM: clamp(k.bobM * sleepy * (0.7 + 0.3 * size) * gain(N, -0.25, 0.7, 1.2), 0.008, 0.045),
    wideM: clamp(k.wideM * sleepy * (0.7 + 0.3 * size) * (1 + 0.25 * lively - 0.5 * tight), 0.008, 0.075), aside: k.asideDeg * Math.PI / 180 * clamp(1 - 0.35 * tight, 0.4, 1),
    yawns: clamp(rng(), 0, 1 - 1e-12) < yawnShare, yawnShare,
  };
}
