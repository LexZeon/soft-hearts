/**
 * I-296: the cello, her fourth instrument voice. A bowed string made from nothing but arithmetic (no recordings):
 *   - a band-limited saw (a bowed string moves as a sawtooth: Helmholtz motion), whose brightness opens as the bow takes hold;
 *   - the body: a bank of band-pass resonances (the air mode near 100 Hz, the main wood mode near 200 Hz, a broad hump near 450 Hz, the
 *     "bridge hill" near 2.4 kHz) mixed in with the string, which is what makes a saw sound like wood instead of a buzzer;
 *   - a slow bow attack with a little pitch scoop from below, a vibrato that comes in after the start, a touch of bow noise.
 * Phrasing: one bow can carry several syllables. A bow is rendered as ONE continuous sound: the
 * pitch glides from syllable to syllable (portamento) instead of restarting, and each syllable gets a small swell and a slight dip before the
 * next, so the rhythm of the sentence is still heard though the sound is not cut into one note per character. compose.ts decides which
 * syllables share a bow (cello only); the spoken notes (and so her mouth, score-mouth.ts) stay one per syllable.
 * Method notes (read, then written again here; no code copied): bowed-string synthesis as a saw into a resonator/formant bank is the
 * common "commuted/body-filter" approach (J. O. Smith, Physical Audio Signal Processing, "Bowed strings" and "Commuted synthesis"); cello body
 * mode frequencies from the violin-family acoustics literature (Woodhouse, "The acoustics of the violin", Rep. Prog. Phys. 2014; the
 * air mode A0 ~ 100 Hz and wood mode T1 ~ 190 Hz of a cello).
 */
import { bandpass, blep, rng, smooth } from './dsp';
import type { ComposedNote } from './types';

export const CELLO_TAIL_S = 0.12;
const END_FADE_S = 0.015;

/** One way of playing the cello. Numbers only; compose.ts reads `bow`, `legato` and `leap`, the renderer reads the rest. */
export interface CelloStyle {
  /** Her middle pitch (Hz) and notes a second at a calm pace. */
  base: number; speed: number;
  /** How many syllables one bow may carry: a whole number from the first to the second, drawn per bow from the text. */
  bow: readonly [number, number];
  /** How much of its slot the last syllable of a bow is held (the breath between bows); the syllables inside a bow fill their slot. */
  legato: number;
  /** Scales the size of the steps between syllables (below 1 is a smoother line). */
  leap: number;
  /** Bow attack and release, seconds. */
  attack: number; release: number;
  /** Vibrato: rate Hz, depth in semitones (peak), seconds before it starts. */
  vibratoHz: number; vibratoDepth: number; vibratoDelay: number;
  /** The string's brightness: low-pass cutoff (Hz) once the bow has taken hold. */
  bright: number;
  /** Bow noise level and the body's weight (1 is the middle). */
  noise: number; body: number;
  /** Portamento time constant between syllables of one bow (s); the swell on each syllable and the dip before the next (0 to 1). */
  glide: number; swell: number; dip: number;
  /** I-299 (the melody styles only; absent = as before, to the last sample): the release tail (s), the cut-off below which the string is thinned (Hz), how much of the two lowest body modes is kept (0 to 1), and how long the vibrato takes to come to full depth (s, 0.14 before). */
  tail?: number; lowCut?: number; bodyLow?: number; vibratoRamp?: number;
}

/**
 * The one way she plays (the user chose it from three auditions): a warm tenor cello at her pitch (C4 up the pentatonic
 * ladder), bows of one to three syllables. The other two auditioned ones (an octave lower with bows of three to six; a lighter, brighter one
 * with short bows) are in the record docs/claude/2026-12-14-i296-cello.md.
 */
export const CELLO_STYLE: CelloStyle = Object.freeze<CelloStyle>({
  base: 262, speed: 7, bow: [1, 3], legato: 0.94, leap: 0.85, attack: 0.06, release: 0.07, vibratoHz: 5.5, vibratoDepth: 0.3, vibratoDelay: 0.13,
  bright: 2600, noise: 0.03, body: 1.1, glide: 0.05, swell: 0.16, dip: 0.2,
});

/** The body: [Hz, Q, gain]. A cello body has its main air and wood resonances low, a broad hump in the middle and a bridge hill high. */
const BODY: readonly (readonly [number, number, number])[] = [[98, 6, 0.55], [190, 7, 0.8], [290, 6, 0.45], [460, 4, 0.55], [1050, 3.5, 0.32], [2400, 2.5, 0.22]];
const CHOKE_BEFORE_S = 0.01, CHOKE_OVER_S = 0.03;

/** One bow made at once (the same samples as the steps below). */
export function renderCelloBow(out: Float32Array, notes: readonly ComposedNote[], style: CelloStyle, seed: number, sampleRate: number): void {
  const steps = renderCelloBowSteps(out, notes, style, seed, sampleRate);
  while (!steps.next().done);
}

/** A bow costs about 10 ms a syllable on the window's own thread (a joined bow of several is one block): the steps pause every this many samples so the window can have its turn (say-sentence.ts). The samples are the same. */
const BOW_SLICE_SAMPLES = 2048;

/** One bow: `notes` are consecutive syllables of one phrase (the first starts the sound, the last ends it); added into `out`. Pauses (yields) every BOW_SLICE_SAMPLES samples. */
export function* renderCelloBowSteps(out: Float32Array, notes: readonly ComposedNote[], style: CelloStyle, seed: number, sampleRate: number): Generator<void, void, void> {
  const first = notes[0], last = notes[notes.length - 1];
  const tail = style.tail ?? CELLO_TAIL_S, ramp = style.vibratoRamp ?? 0.14, lowScale = [style.bodyLow ?? 1, style.bodyLow === undefined ? 1 : (1 + style.bodyLow) / 2];
  const hpK = style.lowCut === undefined ? 0 : Math.exp(-2 * Math.PI * style.lowCut / sampleRate);
  let hx1 = 0, hy1 = 0, hx2 = 0, hy2 = 0;
  const s0 = first.start, bowEnd = Math.max(...notes.map(n => n.start + n.dur)) - s0, total = bowEnd + tail;
  const start = Math.round(s0 * sampleRate), length = Math.round(total * sampleRate);
  const r = rng(seed), jitter = r() * Math.PI * 2;
  const cutAt = last.cut === undefined ? Infinity : last.start - s0 + last.cut;
  const choke = (t: number) => 1 - smooth((t - (cutAt - CHOKE_BEFORE_S)) / CHOKE_OVER_S);
  const filters = BODY.map(([hz, q]) => bandpass(hz, q, sampleRate));
  const kAmp = 1 - Math.exp(-1 / (0.015 * sampleRate)), kPitch = 1 - Math.exp(-1 / (style.glide / 1.6 * sampleRate));
  const lpK = (fc: number) => 1 - Math.exp(-2 * Math.PI * fc / sampleRate);
  let phase = 0, lp = 0, lp2 = 0, lp3 = 0, noiseLp = 0, noiseLp2 = 0, noiseHp = 0, idx = 0, amp = first.gain;
  let logF = Math.log2(first.freq) - 0.35 / 12, logF2 = logF; // the bow scoops up into the first pitch
  let vibPhase = jitter;
  for (let i = 0; i < length && start + i < out.length; i++) {
    const t = i / sampleRate;
    while (idx + 1 < notes.length && notes[idx + 1].start - s0 <= t) idx++;
    const note = notes[idx], local = t - (note.start - s0), next = notes[idx + 1];
    const slot = next ? next.start - note.start : note.dur;
    const target = note.freq * (note.endFreq / note.freq) ** Math.min(1, local / Math.max(note.dur, 1e-3));
    logF += kPitch * (Math.log2(target) - logF); logF2 += kPitch * (logF - logF2); // two poles: the slide eases in and out
    vibPhase += 2 * Math.PI * style.vibratoHz * (1 + 0.04 * Math.sin(2 * Math.PI * 0.7 * t + jitter)) / sampleRate; // a living hand: rate and depth drift a little
    const vib = t > style.vibratoDelay ? Math.sin(vibPhase) * style.vibratoDepth * (1 + 0.1 * Math.sin(2 * Math.PI * 0.45 * t + jitter)) * smooth((t - style.vibratoDelay) / ramp) : 0;
    const f = 2 ** (logF2 + vib / 12), dt = f / sampleRate;
    const saw = 2 * phase - 1 - blep(phase, dt);
    phase = (phase + dt) % 1;
    const fc = style.bright * (0.5 + 0.5 * smooth(t / (style.attack * 2 + 0.06)));
    const k = lpK(fc);
    lp += k * (saw - lp); lp2 += k * (lp - lp2); lp3 += k * (lp2 - lp3); // three poles: the string's top end falls away steeply
    let body = 0;
    for (let b = 0; b < filters.length; b++) body += filters[b](lp3) * (b < 2 ? BODY[b][2] * lowScale[b] : BODY[b][2]);
    let string = lp3 * 0.5 + body * style.body;
    if (hpK) { // two one-pole high-passes: the thin end of the string and the body below the cut-off is let go
      const y1 = hpK * (hy1 + string - hx1); hx1 = string; hy1 = y1;
      const y2 = hpK * (hy2 + y1 - hx2); hx2 = y1; hy2 = y2; string = y2;
    }
    // bow noise: white noise, band-limited to the middle of the ear's range, loudest as the bow bites
    const white = r() * 2 - 1;
    noiseLp += 0.25 * (white - noiseLp); noiseLp2 += 0.25 * (noiseLp - noiseLp2); noiseHp += 0.07 * (noiseLp2 - noiseHp); // about 700 Hz to 2.5 kHz
    const hiss = (noiseLp2 - noiseHp) * style.noise * (0.5 + 1.5 * Math.exp(-t / 0.06)) * (idx > 0 ? 1 + 1.2 * Math.exp(-local / 0.03) : 1); // loudest as a bow bites, and at each new syllable
    amp += kAmp * (note.gain - amp);
    const swell = idx > 0 ? 1 + style.swell * Math.exp(-local / 0.06) * smooth(local / 0.01) : 1;
    // the dip is one soft trough centred on each syllable boundary (a bump on either side of it, equal there), so the level never steps
    const trough = (away: number) => Math.exp(-(away * away) / (2 * 0.022 * 0.022));
    const dip = 1 - style.dip * ((next ? trough(slot - local) : 0) + (idx > 0 ? trough(local) : 0));
    // the release dies away like a bow lifted, and is exactly zero by the end of the tail (no cut-off left for the closing fade to do)
    const bowEnv = smooth(t / style.attack) * (t <= bowEnd ? 1 : Math.exp(-(t - bowEnd) / style.release) * (1 - smooth((t - bowEnd) / (tail - END_FADE_S))));
    const v = (string + hiss) * amp * swell * dip * bowEnv * 0.5;
    out[start + i] += v * choke(t) * smooth((total - t) / END_FADE_S);
    if ((i + 1) % BOW_SLICE_SAMPLES === 0) yield;
  }
}
