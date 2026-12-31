/**
 * I-299: how the instruments play a note of the melodic styles (the older play style, timbres.ts, is left exactly as it was). The melody
 * engine hands over notes (a pitch on the scale, a length, a loudness, maybe a note to glide from, maybe a pickup); here each instrument is
 * made more beautiful:
 *   all      : vibrato on long notes that comes in late and deepens the longer the note is held; the pitch glides from the note before it
 *              when the two are joined; a note is quieter or louder with the phrase (the engine sets the gain);
 *   square   : the 8-bit voice with a slowly moving pulse width on long notes, a little chip vibrato late in a long note, and a quick pickup
 *              note ahead of some notes (a chip "grace");
 *   ocarina  : a breath of air at the start of each note and a little all through, a later and deeper vibrato, a soft pickup;
 *   hum      : joined notes glide into each other, a later vibrato, the vowel colour as before;
 *   cello    : cello.ts with a softer attack, a longer tail, a later and deeper vibrato and the lowest body modes thinned (the muddy band).
 */
import { renderCelloBowSteps, type CelloStyle, CELLO_STYLE } from '../cello';
import { bandpass, blep, envelope, rng, smooth } from '../dsp';
import type { ComposedNote, Instrument } from '../types';

const FORMANTS: readonly (readonly [number, number])[] = [[850, 1350], [320, 2500], [360, 900], [500, 2100], [560, 1000]];
const END_FADE_S = 0.015;
const CHOKE_S = 0.012;
/** The hum's raw level: the older style's 1.4 put the melody styles' hum (joined notes, harmony) at 2.4 times full scale before the leveler (loudness.ts) scaled it down. The leveler sets the final level, so this changes how loud the buffer is made, not how loud she is. */
const HUM_LEVEL = 0.5;
/** Seconds of release rendered after a note's own length, per instrument. */
export const MELODY_TAIL_S: Readonly<Record<Instrument, number>> = Object.freeze({ square: 0.1, ocarina: 0.16, hum: 0.16, cello: 0.26 });

/** The cello of the melody style: the same cello (cello.ts), played more softly and more beautifully. */
export const MELODY_CELLO_STYLE: CelloStyle = Object.freeze<CelloStyle>({
  ...CELLO_STYLE, attack: 0.085, release: 0.12, vibratoDelay: 0.24, vibratoDepth: 0.42, vibratoRamp: 0.35, glide: 0.06, tail: 0.26, lowCut: 130, bodyLow: 0.4,
});
/** The cello of the per-character style: short notes, so a quick attack, no vibrato, and the same thinned lows. */
export const LETTERS_CELLO_STYLE: CelloStyle = Object.freeze<CelloStyle>({
  ...CELLO_STYLE, attack: 0.03, release: 0.045, vibratoDepth: 0, glide: 0.02, swell: 0.05, dip: 0, tail: 0.1, lowCut: 130, bodyLow: 0.4,
});

/** Vibrato in semitones at time t into a note of length `dur`: none before `delay`, then deeper over `ramp`; short notes have little or none, long ones the most. */
const vibratoAt = (t: number, dur: number, delay: number, ramp: number, peak: number, phase: number, hz: number): number =>
  t <= delay ? 0 : Math.sin(2 * Math.PI * hz * (t - delay) + phase) * peak * smooth((t - delay) / ramp) * smooth((dur - 0.12) / 0.45);

/** How fast a tied run glides to its next note (s). */

export type MelodyStyleName = 'melody' | 'letters';

export function renderMelodyNote(out: Float32Array, note: ComposedNote, instrument: Exclude<Instrument, 'cello'>, seed: number, sampleRate: number, style: MelodyStyleName): void {
  const letters = style === 'letters';
  const start = Math.round(note.start * sampleRate), r = rng(seed);
  const sounds = note.dur;
  const total = sounds + MELODY_TAIL_S[instrument], length = Math.round(total * sampleRate);
  const choke = (t: number) => note.cut === undefined ? 1 : 1 - smooth((t - (note.cut - CHOKE_S)) / CHOKE_S);
  const ending = (t: number) => smooth((total - t) / END_FADE_S);
  const from = note.fromFreq && !letters ? note.fromFreq : note.freq, glideTau = instrument === 'hum' ? 0.045 : 0.025;
  const [f1, f2] = FORMANTS[note.vowel % FORMANTS.length];
  const bp1 = bandpass(f1 * (note.freq > 330 ? 1.08 : 1), 7, sampleRate), bp2 = bandpass(f2 * 1.05, 9, sampleRate);
  const air = bandpass(2300, 1.4, sampleRate);
  const jitter = r() * Math.PI * 2;
  let phase = 0, lp = 0, lp2 = 0, breath = 0;
  for (let i = 0; i < length && start + i < out.length; i++) {
    const t = i / sampleRate;
    let f = from === note.freq || t > glideTau * 7 ? note.freq : note.freq * (from / note.freq) ** Math.exp(-t / glideTau); // arrives from the note before it
    if (note.grace && !letters && t < 0.04) f = instrument === 'hum' ? f : note.grace; // a quick pickup ahead of the note
    const slide = note.slide ?? 0;
    if (slide) f *= 2 ** (slide * smooth(t / Math.max(sounds, 1e-3)) / 12);
    const soft = note.attack ?? 0;
    let v = 0;
    if (instrument === 'square') {
      if (t < 0.02) f *= 2 ** ((1 - smooth(t / 0.02)) * 1.2 / 12);
      if (!letters) f *= 2 ** (vibratoAt(t, note.dur, 0.26, 0.2, 0.22, jitter, 6.2) / 12);
      const dt = f / sampleRate, duty = 0.5 - (letters ? 0 : 0.1 * smooth(t / Math.max(0.2, note.dur)));
      v = (phase < duty ? 1 : -1) + blep(phase, dt) - blep((phase + 1 - duty) % 1, dt);
      lp += (1 - Math.exp(-2 * Math.PI * (note.dark ?? 5200) / sampleRate)) * (v - lp);
      v = lp * 0.42 * envelope(t, sounds, 0.003 + soft, 0.018, 0.65, 0.05);
      phase = (phase + dt) % 1;
    } else if (instrument === 'ocarina') {
      if (t > 0.17) f *= 2 ** (vibratoAt(t, note.dur, 0.17, 0.3, 0.3, jitter, 5.4) / 12);
      const triangle = 1 - 4 * Math.abs(phase - 0.5);
      breath += 0.08 * ((r() * 2 - 1) - breath);
      const chiff = air(r() * 2 - 1) * Math.exp(-t / 0.03) * 0.5; // a puff of air as the note begins
      v = (triangle * 0.95 + Math.sin(2 * Math.PI * phase) * 0.25 + breath * 0.1 + chiff) * 0.55 * envelope(t, sounds, (letters ? 0.01 : 0.022) + soft, 0.05, 0.85, 0.08);
      phase = (phase + f / sampleRate) % 1;
    } else {
      if (t > 0.2) f *= 2 ** (vibratoAt(t, note.dur, 0.2, 0.32, 0.3, jitter, 5) / 12);
      const dt = f / sampleRate;
      const saw = 2 * phase - 1 - blep(phase, dt);
      const k = 1 - Math.exp(-2 * Math.PI * 1300 / sampleRate);
      lp += k * (saw - lp); lp2 += k * (lp - lp2);
      v = (bp1(lp) * 1.6 + bp2(lp) * 0.9 + lp2 * 0.35) * HUM_LEVEL * envelope(t, sounds, (letters ? 0.012 : 0.026) + soft, 0.045, 0.9, 0.1);
      phase = (phase + dt) % 1;
    }
    const fallen = note.fall ? Math.exp(-note.fall * Math.min(1, t / Math.max(sounds, 1e-3))) : 1;
    out[start + i] += v * note.gain * fallen * choke(t) * ending(t);
  }
}

/** Plays every note of a melodic style into `out` (the cello's joined notes as one bow each). */
export function* renderMelodyNotes(out: Float32Array, notes: readonly ComposedNote[], instrument: Instrument, style: MelodyStyleName, baseSeed: (note: ComposedNote, index: number) => number, sampleRate: number): Generator<void, void, void> {
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (instrument === 'cello') {
      let j = i + 1;
      while (note.bow !== undefined && j < notes.length && notes[j].bow === note.bow) j++;
      const bowed = style === 'letters' ? LETTERS_CELLO_STYLE : MELODY_CELLO_STYLE, bow = notes.slice(i, j);
      const own = note.attack ? { ...bowed, attack: bowed.attack + note.attack } : bowed;
      yield* renderCelloBowSteps(out, bow, own, baseSeed(note, i), sampleRate);
      i = j - 1;
    } else {
      renderMelodyNote(out, note, instrument, baseSeed(note, i), sampleRate, style);
    }
    yield;
  }
}
