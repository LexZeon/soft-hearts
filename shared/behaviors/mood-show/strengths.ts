/**
 * From her numbers to how strongly each of the seven ways shows (0..1 each, several at once, together at most 1). No mood name is read: a
 * number that moves a little moves the look a little, and nothing switches. Everything is against her own baseline (herMoodNow): at her
 * baseline, whoever she is, all are exactly 0. Pure.
 */
import { sleepyOf, type HerMood } from '../../mood/reading';
import { MOOD_SHOW_KNOBS as K, SHOW_MOODS, type ShowMood } from './knobs';

export type ShowStrengths = Record<ShowMood, number>;
export const noStrengths = (): ShowStrengths => Object.fromEntries(SHOW_MOODS.map(m => [m, 0])) as ShowStrengths;

/** 0 up to `from`, 1 from `to`, smooth at both ends. */
export function ramp(x: number, [from, to]: readonly [number, number]): number {
  const u = Number.isFinite(x) ? Math.min(1, Math.max(0, (x - from) / (to - from))) : 0;
  return u * u * (3 - 2 * u);
}

export function showStrengths(mood: Readonly<HerMood> | null | undefined): ShowStrengths {
  if (!mood) return noStrengths();
  const F = K.from, d = mood.D - 50, o = mood.O - 50, e = mood.E - 50, c = mood.C - 50;
  // On edge: tense, with little joy or little closeness. The same tension with closeness is shyness.
  const tense = ramp(c, F.tenseC) * ramp(Math.max(-d, -o), F.tenseLow);
  const heavy = 1 - (1 - ramp(mood.M, F.heavyM)) * (1 - ramp(-d, F.heavyD) * (1 - 0.8 * tense));
  const shy = ramp(c, F.shyC) * ramp(o, F.shyO) * (1 - heavy);
  const bright = ramp(0.7 * d + 0.3 * e, F.brightDE) * (1 - heavy) * (1 - shy) * (1 - tense);
  const missing = ramp(mood.M, F.missingM) * (1 - ramp(mood.M, F.missingGivesWay)) * (1 - 0.7 * bright) * (1 - heavy);
  const sleepy = sleepyOf(mood) * (1 - 0.6 * tense);
  // Boredom is what is left when nothing else is going on in her.
  const bored = ramp(mood.B, F.boredB) * [tense, heavy, shy, bright, missing, sleepy].reduce((left, s) => left * (1 - s), 1);
  const all: ShowStrengths = { heavy, bright, tense, missing, sleepy, bored, shy };
  const sum = SHOW_MOODS.reduce((total, m) => total + all[m], 0);
  if (sum > 1) for (const m of SHOW_MOODS) all[m] /= sum;
  return all;
}

/** How big it is on her: a restrained card smaller, a lively one bigger, never so small that nothing shows. */
export function showSize(intensity: { expression?: number; posture?: number } | null | undefined): number {
  const of = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : 50, C = K.character;
  return Math.min(C.high, Math.max(C.low, C.base + C.perPoint * ((of(intensity?.expression) + of(intensity?.posture)) / 2 - 50)));
}
