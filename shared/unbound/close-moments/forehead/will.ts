/**
 * I-278: does she want her forehead against yours now? Pure. Everything is read against her own baseline (shared/mood/reading.ts), so at her usual
 * she comes when you wait for her and does not think of it by herself.
 *
 *   more    closeness and ease above her usual (O, E), longing (M), a close or comfortable character; a little sleepy leans too (A)
 *   less    tense (N and C above her usual), a cautious character, a mood that keeps away (the label: upset, afraid…), being hurt
 *   own     by herself she never starts it while hurt, upset or afraid; while you wait it only makes her want it less (I-309 B18)
 *   low     sad is not away from you: your hand held out to her is comfort, so neither the label nor her stress takes anything off then (stress is
 *           grief there, not wariness). When she still does not come (or is disappointed), she looks away quietly, with no blush and no smile
 */
import { liftOf, sleepyOf, type HerMood } from '../../../mood';
import type { MoodLabel } from '../../../foundation/mood';
import { LABEL_WARMTH, NEUTRAL_TEMPERAMENT, type CloseTemperament } from '../chooser';
import { FOREHEAD_KNOBS } from './knobs';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const clamp01 = (v: number) => clamp(v, 0, 1);
const dev = (w: number) => clamp((Number.isFinite(w) ? w : 1) - 1, -1, 1.5);

export interface ForeheadHer { mood: HerMood; label: MoodLabel | null; temperament?: CloseTemperament; /** She is hurt (also when her automatic expressions are off and her face does not show it). */ hurt?: boolean }
export interface ForeheadReading { want: number; /** How much of it is missing you (0..1). */ longing: number; tense: number; sleepy: number; cautious: number }

export function foreheadReading(her: ForeheadHer): ForeheadReading {
  const m = her.mood, w = (her.temperament ?? NEUTRAL_TEMPERAMENT).weights;
  const longing = clamp01(Math.max(0, m.M) / 60), sleepy = sleepyOf(m), cautious = Math.max(0, dev(w.cautious));
  const tense = clamp01(0.6 * Math.max(0, liftOf(m, 'C')) + 0.4 * Math.max(0, liftOf(m, 'N')));
  const label = her.label && Object.hasOwn(LABEL_WARMTH, her.label) ? LABEL_WARMTH[her.label] : 0;
  const want = clamp01(0.45 + 0.3 * liftOf(m, 'O') + 0.12 * liftOf(m, 'E') + 0.25 * longing + 0.06 * sleepy - 0.45 * tense + 0.5 * label
    + 0.08 * dev(w.close) + 0.04 * dev(w.comfortable) - 0.1 * dev(w.cautious));
  return { want, longing, tense, sleepy, cautious };
}

/** Hurt, upset or afraid: she does not start it by herself; waiting for her she may still come, and if not she looks hurt. */
const HURT_HOLDS_BACK = 0.25;
export const keepsAway = (her: ForeheadHer): boolean => her.hurt === true || her.label === 'upset' || her.label === 'afraid';

/**
 * Low, and not because of you: she lets you comfort her. The label mostly still says calm then (难过 is missing you, shared/foundation/missing-you.ts): her
 * cheer well under her usual and nothing alert about her say it.
 */
const isLow = (her: ForeheadHer): boolean => her.label === 'concerned' || ((her.label === null || her.label === 'calm') && liftOf(her.mood, 'D') <= -0.3 && liftOf(her.mood, 'N') < 0.2);
/** You wait for her: she comes, or she does not and looks away: 'shy' (a cautious or tense her, blushing) or 'hurt' (no blush, no smile). */
export function answerWait(her: ForeheadHer): 'come' | 'shy' | 'hurt' {
  const low = isLow(her);
  const want = foreheadReading(low ? { ...her, label: null, mood: { ...her.mood, C: Math.min(50, her.mood.C) } } : her).want - (her.hurt === true ? HURT_HOLDS_BACK : 0);
  if (want >= FOREHEAD_KNOBS.invitedFrom) return 'come';
  return keepsAway(her) || low || her.label === 'disappointed' ? 'hurt' : 'shy';
}

/** She comes up to you by herself: is it this, this time? `random` in [0, 1). */
export function ownForehead(her: ForeheadHer, random: number): boolean {
  if (keepsAway(her)) return false;
  const { want } = foreheadReading(her), from = FOREHEAD_KNOBS.ownFrom;
  if (want < from) return false;
  return random < FOREHEAD_KNOBS.ownShare * (0.5 + 0.5 * clamp01((want - from) / Math.max(0.05, 0.9 - from)));
}
