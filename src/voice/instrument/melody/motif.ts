/**
 * I-299: her motif, three to five notes that are hers (made from her id and her class), which opens a reply and comes back in a few of
 * the phrases after it, varied: moved up or down, turned upside down, shortened, or stretched. Offsets are scale degrees from the phrase's
 * first note, so a motif is on the scale wherever it starts.
 */
import type { MelodyWeights, MotifShape } from '../../../../shared/behaviors/instrument-melody/knobs';
import { hash, rng } from '../dsp';

export interface Motif {
  /** Degrees above the first note (the first is always 0). */
  offsets: readonly number[];
  /** How long each note lasts, relative to a plain one. */
  rhythm: readonly number[];
}
export type MotifVariation = 'same' | 'higher' | 'lower' | 'inverted' | 'shortened' | 'stretched';
const VARIATIONS: readonly MotifVariation[] = ['higher', 'lower', 'inverted', 'shortened', 'stretched', 'higher', 'inverted'];
const RHYTHMS: readonly (readonly number[])[] = [[1.5, 0.7, 1, 1.4, 1], [1, 1, 1.6, 0.6, 1.3], [0.7, 0.7, 1.6, 1, 1.5], [1.6, 0.8, 1.6, 0.8, 1]];

/** Her motif: the same id and class always make the same one. */
export function motifOf(seed: string, classId: string, weights: Pick<MelodyWeights, 'motif' | 'motifLen' | 'leap'>): Motif {
  const r = rng(hash(`${seed}|${classId}`, 299));
  const [lo, hi] = weights.motifLen, length = lo + Math.floor(r() * (hi - lo + 1));
  const offsets = [0];
  const shape: MotifShape = weights.motif;
  for (let i = 1; i < length; i++) {
    const before = offsets[i - 1], long = r() < Math.min(0.5, weights.leap * 1.5); // a class that hardly leaps has a motif that hardly leaps
    if (shape === 'rising') offsets.push(before + (long ? 2 : 1));
    else if (shape === 'falling') offsets.push(i === 1 ? before + (long ? 2 : 1) : before - (long ? 2 : 1));
    else if (shape === 'arch') offsets.push(i <= Math.ceil(length / 2) ? before + 1 : before - (long ? 2 : 1));
    else if (shape === 'skip') offsets.push(i % 2 === 1 ? before + 2 : before - 1);
    else offsets.push(i % 2 === 1 ? before + 1 : before - (i % 4 === 0 ? 2 : 1)); // wave
  }
  const base = RHYTHMS[Math.floor(r() * RHYTHMS.length)];
  return Object.freeze({ offsets: Object.freeze(offsets), rhythm: Object.freeze(offsets.map((_, i) => base[i % base.length])) });
}

/** A variation of the motif for the phrase numbered `index` of a text (the same text always chooses the same). */
export function variationFor(seed: number): MotifVariation { return VARIATIONS[seed % VARIATIONS.length]; }

/** The motif as the variation changes it: `start` is the degree of its first note, `shift` how many degrees the start moves. */
export function playMotif(motif: Motif, variation: MotifVariation): { offsets: number[]; rhythm: number[]; shift: number } {
  let offsets = [...motif.offsets], rhythm = [...motif.rhythm], shift = 0;
  if (variation === 'higher') shift = 1;
  else if (variation === 'lower') shift = -1;
  else if (variation === 'inverted') offsets = offsets.map(o => -o);
  else if (variation === 'shortened') { offsets = offsets.slice(0, Math.max(2, offsets.length - 1)); rhythm = rhythm.slice(0, offsets.length); }
  else if (variation === 'stretched') rhythm = rhythm.map(x => 1 + (x - 1) * 1.4);
  return { offsets, rhythm, shift };
}
