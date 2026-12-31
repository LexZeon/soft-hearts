/**
 * From who she is and how she feels to how her worry looks. No name is read, no type is picked: every number leans with her six dispositions
 * (the card's) and with her numbers against her own baseline. At the baseline of a middling card every factor is 1.
 *   活泼、黏人: comes nearer, reaches out sooner and further, quicker.   害羞: shoulders in, chin low, the hand stays at her own chest longer.
 *   克制、不好哄 (嘴硬): lips shut instead of open, holds stiller, the hand comes after a moment, and then does come.
 *   N up: quicker, bigger. C up: tighter shoulders and breath. O up: nearer. Sleepy: a little slower, never less there.
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood/reading';
import type { Dispositions } from '../reactions/dispositions';

export interface WorryDrive {
  size: number; speed: number;
  /** How near she comes (lean, hips, and how far she walks up). */
  near: number;
  /** How far her hand comes out to you, 0..1.2, and after how long (s). */
  reach: number; reachAfterS: number;
  /** Shut: the lips instead of an open mouth, 0..1. */
  held: number;
  shy: number; tense: number; tilt: number;
}
const clamp = (v: number, lo: number, hi: number) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
/** -1..1 around the middle of a card. */
const lean = (value: number) => clamp((value - 50) / 50, -1, 1);

export function worryDrive(d: Dispositions, mood: HerMood | null, expression = 50): WorryDrive {
  const lively = lean(d.lively), clingy = lean(d.clingy), shy = lean(d.shy), held = (lean(d.restrained) + lean(100 - d.soothable)) / 2;
  const N = liftOf(mood, 'N'), C = liftOf(mood, 'C'), O = liftOf(mood, 'O'), sleepy = sleepyOf(mood);
  return {
    size: clamp((1 + 0.003 * (clamp(expression, 0, 100) - 50)) * gain(N, 0.2, 0.85, 1.2) * (1 + 0.08 * lively - 0.08 * held), 0.78, 1.25),
    speed: clamp((1 + 0.25 * lively - 0.1 * shy) * gain(N, 0.35, 0.8, 1.35) * (1 - 0.2 * sleepy), 0.7, 1.5),
    near: clamp((1 + 0.2 * clingy + 0.12 * lively - 0.12 * shy) * gain(O, 0.35, 0.75, 1.35), 0.7, 1.45),
    reach: clamp((0.85 + 0.25 * lively + 0.2 * clingy - 0.3 * shy - 0.2 * held) * gain(O, 0.3, 0.8, 1.3), 0.4, 1.2),
    reachAfterS: clamp(0.5 + 0.9 * Math.max(0, held) + 0.8 * Math.max(0, shy) - 0.4 * lively, 0.15, 2.2),
    held: clamp(0.35 + 0.65 * held, 0, 1), shy: clamp(0.3 + 0.7 * shy, 0, 1), tense: clamp(0.5 + C, 0, 1.3), tilt: clamp(1 + 0.3 * lively - 0.4 * held, 0.5, 1.4),
  };
}
