/**
 * I-288: how one note sounds on each of the instruments (the cello's bows are in cello.ts), added into `out` (the whole sound's samples). Everything is computed
 * from the note: no recordings, no sample files. Every note ends in a short fade and is choked just before the next note of its phrase,
 * so no note stops on a step; the first few milliseconds of each are shaped by an attack, so none starts on one.
 *   square  : a band-limited square wave, softened, a quick pitch dip into each note (the 8-bit voice);
 *   ocarina : a triangle wave with a touch of sine, slow vibrato after the start and a breath of noise;
 *   hum     : a saw through a low-pass and two vowel-coloured band-passes, gentle vibrato (the mouth shape follows the note's vowel).
 */
import { CELLO_STYLE, renderCelloBow } from './cello';
import { bandpass, blep, envelope, rng, smooth } from './dsp';
import type { ComposedNote, Instrument } from './types';

/** First and second formant (Hz) of the five pseudo-vowels a, i, u, e, o. */
const FORMANTS: readonly (readonly [number, number])[] = [[850, 1350], [320, 2500], [360, 900], [500, 2100], [560, 1000]];
/** Seconds of release rendered after a note's own length. */
export const TAIL_S = 0.12;
const END_FADE_S = 0.015;
const CHOKE_S = 0.012;

export function renderNote(out: Float32Array, note: ComposedNote, instrument: Instrument, seed: number, sampleRate: number): void {
  if (instrument === 'cello') return renderCelloBow(out, [note], CELLO_STYLE, seed, sampleRate); // a bow of one syllable (cello.ts)
  const start = Math.round(note.start * sampleRate);
  const r = rng(seed);
  const length = Math.round((note.dur + TAIL_S) * sampleRate);
  const total = note.dur + TAIL_S;
  const glide = (t: number) => note.freq * (note.endFreq / note.freq) ** Math.min(1, t / Math.max(note.dur, 1e-3));
  const choke = (t: number) => note.cut === undefined ? 1 : 1 - smooth((t - (note.cut - CHOKE_S)) / CHOKE_S);
  const ending = (t: number) => smooth((total - t) / END_FADE_S);
  let phase = 0, lp = 0, lp2 = 0, breath = 0;
  const [f1, f2] = FORMANTS[note.vowel % FORMANTS.length];
  const bp1 = bandpass(f1 * (note.freq > 330 ? 1.08 : 1), 7, sampleRate), bp2 = bandpass(f2 * 1.05, 9, sampleRate);
  const jitter = r() * Math.PI * 2;
  for (let i = 0; i < length && start + i < out.length; i++) {
    const t = i / sampleRate;
    let f = glide(t);
    let v = 0;
    if (instrument === 'square') {
      f *= 2 ** ((1 - smooth(t / 0.02)) * 1.2 / 12);
      const dt = f / sampleRate;
      v = (phase < 0.5 ? 1 : -1) + blep(phase, dt) - blep((phase + 0.5) % 1, dt);
      lp += (1 - Math.exp(-2 * Math.PI * 5200 / sampleRate)) * (v - lp);
      v = lp * 0.42 * envelope(t, note.dur, 0.003, 0.018, 0.65, 0.05);
      phase = (phase + dt) % 1;
    } else if (instrument === 'ocarina') {
      const vibrato = t > 0.07 ? Math.sin(2 * Math.PI * 5.4 * t + jitter) * 0.14 * smooth((t - 0.07) / 0.08) : 0;
      f *= 2 ** (vibrato / 12);
      const triangle = 1 - 4 * Math.abs(phase - 0.5);
      breath += 0.08 * ((r() * 2 - 1) - breath);
      v = (triangle * 0.95 + Math.sin(2 * Math.PI * phase) * 0.25 + breath * 0.07) * 0.55 * envelope(t, note.dur, 0.016, 0.04, 0.85, 0.08);
      phase = (phase + f / sampleRate) % 1;
    } else {
      const vibrato = t > 0.06 ? Math.sin(2 * Math.PI * 5 * t + jitter) * 0.18 * smooth((t - 0.06) / 0.1) : 0;
      f *= 2 ** (vibrato / 12);
      const dt = f / sampleRate;
      const saw = 2 * phase - 1 - blep(phase, dt);
      const k = 1 - Math.exp(-2 * Math.PI * 1300 / sampleRate);
      lp += k * (saw - lp); lp2 += k * (lp - lp2);
      v = (bp1(lp) * 1.6 + bp2(lp) * 0.9 + lp2 * 0.35) * 1.4 * envelope(t, note.dur, 0.02, 0.035, 0.9, 0.1);
      phase = (phase + dt) % 1;
    }
    out[start + i] += v * note.gain * choke(t) * ending(t);
  }
}
