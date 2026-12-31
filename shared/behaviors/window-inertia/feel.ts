/**
 * How much she sways and how, from who she is and how she feels now (docs/claude/2026-12-23-window-inertia.md). Everything is exactly 1 (or 0)
 * for a character in the middle at her baseline. Pure.
 */
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood';

/** The dispositions read here (0..100, 50 = the middle). */
export interface InertiaCharacter { readonly lively: number; readonly restrained: number; readonly shy: number }
export interface InertiaFeel {
  /** How far (a factor), how quick her springs are (a factor), what is added to their damping. */
  readonly size: number; readonly tempo: number; readonly damping: number;
  /** A quick yank's face, 0..1: how startled, how much of the smile after, how much of the closed lips; `eyes`: how much of it her sleepy face lets through. */
  readonly startle: number; readonly smile: number; readonly lips: number; readonly eyes: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const half = (v: number | undefined): number => typeof v === 'number' && Number.isFinite(v) ? clamp((v - 50) / 50, -1, 1) : 0;

/** `sore`: she is hurt and it shows (cross or sad), or she is crying: a yank gets no smile then, only her closed lips and a look. */
export function inertiaFeel(character: InertiaCharacter | null | undefined, mood: Readonly<HerMood> | null | undefined, sore: 'cross' | 'sad' | null = null): InertiaFeel {
  const lively = half(character?.lively), restrained = half(character?.restrained), shy = half(character?.shy), sleepy = sleepyOf(mood);
  const tense = Math.max(0, liftOf(mood, 'C')), alert = liftOf(mood, 'N'), glad = (liftOf(mood, 'D') + liftOf(mood, 'E')) / 2;
  // Out-going to quiet, 0..1: which way the face goes. The middle smiles a little.
  const open = clamp(0.5 + 0.45 * lively - 0.35 * restrained - 0.25 * shy, 0, 1), awake = 1 - sleepy;
  return {
    size: clamp((1 + 0.25 * lively - 0.28 * restrained) * (1 - 0.35 * tense) * (1 + 0.08 * sleepy), 0.5, 1.35),
    tempo: clamp((1 + 0.12 * lively) * (1 + 0.15 * tense) * (1 - 0.3 * sleepy), 0.6, 1.3),
    damping: clamp(0.12 * restrained + 0.28 * tense - 0.05 * lively, -0.08, 0.4),
    startle: clamp((0.25 + 0.75 * open) * gain(alert, 0.6, 0.4, 1.6), 0, 1),
    smile: sore ? 0 : clamp(open * gain(glad, 0.7, 0.3, 1.5) * (1 - 0.6 * tense), 0, 1),
    lips: Math.max(clamp((0.4 - open) * 3 * (1 + 0.3 * tense), 0, 1), sore === 'cross' ? 0.9 : sore ? 0.4 : 0),
    eyes: 0.15 + 0.85 * awake,
  };
}
