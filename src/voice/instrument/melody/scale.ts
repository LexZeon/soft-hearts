/**
 * I-299: the scales her tunes are written on. A tune is a list of scale degrees (whole numbers, 0 is the tonic, 7 notes up it is the octave
 * above in a seven-note scale), never a pitch in between: every note lands on a step of the mode, which is what keeps it from sounding
 * slightly off. The tonic itself is the instrument's pitch plus her register and the mood's shift.
 */
import type { MelodyModeName } from '../../../../shared/behaviors/instrument-melody/knobs';

export interface Mode {
  name: MelodyModeName;
  /** Semitones above the tonic of each step of one octave. */
  steps: readonly number[];
  /** The degrees that matter in a cadence: the second, the third, the fifth and the sixth above the tonic. */
  second: number; third: number; fifth: number; sixth: number;
}

const mode = (name: MelodyModeName, steps: readonly number[]): Mode => {
  const penta = steps.length === 5;
  return Object.freeze({ name, steps: Object.freeze(steps), second: 1, third: 2, fifth: penta ? 3 : 4, sixth: penta ? 4 : 5 });
};

export const MODES: Readonly<Record<MelodyModeName, Mode>> = Object.freeze({
  'penta-major': mode('penta-major', [0, 2, 4, 7, 9]),
  'penta-minor': mode('penta-minor', [0, 3, 5, 7, 10]),
  major: mode('major', [0, 2, 4, 5, 7, 9, 11]),
  minor: mode('minor', [0, 2, 3, 5, 7, 8, 10]),
  dorian: mode('dorian', [0, 2, 3, 5, 7, 9, 10]),
  lydian: mode('lydian', [0, 2, 4, 6, 7, 9, 11]),
});

/** Semitones above the tonic of a degree (negative degrees are below it). */
export function semitonesOf(m: Mode, degree: number): number {
  const n = m.steps.length, octave = Math.floor(degree / n);
  return octave * 12 + m.steps[((degree % n) + n) % n];
}

/** Frequency of a degree, given the tonic in Hz. */
export const frequencyOf = (m: Mode, tonicHz: number, degree: number): number => tonicHz * 2 ** (semitonesOf(m, degree) / 12);

/** Whether a frequency is a step of the mode above this tonic (to within a thousandth of a semitone): what the tests ask of every note. */
export function onScale(m: Mode, tonicHz: number, freq: number): boolean {
  const semitones = 12 * Math.log2(freq / tonicHz), inOctave = ((semitones % 12) + 12) % 12;
  return m.steps.some(step => Math.abs(inOctave - step) < 1e-3 || Math.abs(inOctave - step - 12) < 1e-3 || Math.abs(inOctave - step + 12) < 1e-3);
}
