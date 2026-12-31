/**
 * How a sentence of her instrument voice is said, in numbers read off the made sound and its notes: where it goes at the end, how long the
 * last note is, how long she waits inside, how softly a note starts, how joined the notes are, how much the pitch moves, how long the first call is, how much
 * the second half falls away. Three more are limits: how often the same pitch starts again softly (a buzz), how many quick notes follow one another (heard as trembling), and how high and loud the highest note is.
 */
import { speechToneFor, type SpeechTone } from '../../shared/voice/speech-mood-tone';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import type { Instrument, InstrumentSpeech } from '../../src/voice/instrument/types';

export const MOODS = ['calm', 'close', 'longing', 'disappointed', 'sad', 'upset', 'happy', 'excited'] as const;
export const OTHER_MOODS = ['relieved', 'content', 'concerned', 'tense-expectation', 'afraid', 'comfort'] as const;
export type MoodName = typeof MOODS[number] | typeof OTHER_MOODS[number];
/** The tone her reply would be frozen with; `old` leaves out the way of saying it, which is how it sounded before. */
export function toneFor(mood: MoodName, old = false): SpeechTone {
  const tone = mood === 'comfort' ? speechToneFor({ primary: 'calm', context: 'concern' })
    : speechToneFor({ primary: mood, context: mood === 'happy' || mood === 'excited' ? 'positive' : 'neutral' });
  return old ? { rate: tone.rate, pitch: tone.pitch } : tone;
}
export const speak = (text: string, mood: MoodName, old = false, style: 'letters' | 'melody' = 'letters', instrument: Instrument = 'square'): InstrumentSpeech =>
  synthesizeInstrumentVoice(text, { instrument, tone: toneFor(mood, old), playStyle: style });

export const FEATURES = ['收尾走向（半音）', '尾音长（倍）', '停顿（倍）', '起音（毫秒）', '连断（响的比例）', '起伏（半音）', '首音长（倍）', '后半轻（分贝）'] as const;
/** How far apart two moods must be on a feature to count: about what an ear tells apart. Ratios are compared as ratios. */
const APART: readonly { by: number; ratio?: boolean }[] = [{ by: 1.5 }, { by: 1.4, ratio: true }, { by: 1.45, ratio: true }, { by: 12 }, { by: 0.17 }, { by: 0.9 }, { by: 1.4, ratio: true }, { by: 4 }];

const median = (values: number[]): number => { const s = [...values].sort((a, b) => a - b); return !s.length ? 0 : s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const semis = (hz: number) => 12 * Math.log2(hz);
/** Loudness every 5 ms (10 ms windows: a low square's own waves are evened out). */
function loudnessOf(speech: InstrumentSpeech, from: number, to: number): number[] {
  const size = Math.round(speech.sampleRate * 0.01), step = Math.round(speech.sampleRate * 0.005), out: number[] = [];
  for (let a = Math.round(from * speech.sampleRate); a + size <= Math.min(speech.pcm.length, Math.round(to * speech.sampleRate)); a += step) {
    let e = 0; for (let j = a; j < a + size; j++) e += speech.pcm[j] ** 2; out.push(Math.sqrt(e / size));
  }
  return out;
}
const rms = (values: readonly number[]) => Math.sqrt(values.reduce((a, v) => a + v * v, 0) / Math.max(1, values.length));

/** The pitch (Hz) of a stretch of sound, by autocorrelation around the pitch the note was written with. */
function pitchAt(pcm: Float32Array, sampleRate: number, from: number, length: number, near: number): number {
  const a = Math.round(from * sampleRate), n = Math.round(length * sampleRate);
  const lo = Math.floor(sampleRate / (near * 1.35)), hi = Math.ceil(sampleRate / (near * 0.65));
  let best = lo, score = -Infinity;
  const scores = new Map<number, number>();
  for (let lag = lo; lag <= hi; lag++) {
    let sum = 0, p = 0, q = 0;
    for (let i = a; i < a + n && i + lag < pcm.length; i++) { sum += pcm[i] * pcm[i + lag]; p += pcm[i] ** 2; q += pcm[i + lag] ** 2; }
    const v = sum / (Math.sqrt(p * q) || 1);
    scores.set(lag, v);
    if (v > score) { score = v; best = lag; }
  }
  const l = scores.get(best - 1), r = scores.get(best + 1), bend = l !== undefined && r !== undefined && l - 2 * score + r !== 0 ? 0.5 * (l - r) / (l - 2 * score + r) : 0;
  return sampleRate / (best + bend);
}

export function featuresOf(speech: InstrumentSpeech): number[] {
  const { notes, pcm, sampleRate } = speech, n = notes.length, last = notes[n - 1];
  const before = notes.slice(Math.max(0, n - 4), n - 1).map(x => semis(x.freq));
  const late = semis(pitchAt(pcm, sampleRate, last.startSec + (last.endSec - last.startSec) * 0.62, Math.min(0.03, (last.endSec - last.startSec) * 0.35), last.freq));
  const lengths = notes.slice(0, -1).map(x => x.endSec - x.startSec), rest = notes.slice(1).map(x => x.endSec - x.startSec);
  const slots = notes.slice(1).map((x, i) => x.startSec - notes[i].startSec), slot = median(slots);
  const envs = notes.map(x => loudnessOf(speech, x.startSec, x.endSec));
  const attacks = envs.map(env => { const top = Math.max(0, ...env); return Math.max(0, env.findIndex(v => v >= top * 0.75)) * 5; });
  const join = median(slots.map((s, i) => Math.min(1, (notes[i].endSec - notes[i].startSec) / s)));
  const move = notes.slice(1).map((x, i) => Math.abs(semis(x.freq) - semis(notes[i].freq)));
  const half = Math.ceil(n / 2), level = (from: number, to: number) => rms(envs.slice(from, to).flat());
  return [
    late - median(before),
    (last.endSec - last.startSec) / median(lengths),
    Math.max(...slots) / slot,
    median(attacks),
    join,
    move.reduce((a, b) => a + b, 0) / move.length,
    (notes[0].endSec - notes[0].startSec) / median(rest),
    n > 1 ? Math.max(-30, 20 * Math.log10((level(0, half) + 1e-9) / (level(half, n) + 1e-9))) : 0,
  ];
}
/** The features on which two sentences differ by enough to be told apart. */
export function apart(a: readonly number[], b: readonly number[]): string[] {
  return APART.flatMap(({ by, ratio }, i) => {
    const d = ratio ? Math.max(a[i], b[i]) / Math.max(1e-6, Math.min(a[i], b[i])) : Math.abs(a[i] - b[i]);
    return d >= by ? [FEATURES[i]] : [];
  });
}
/** Seconds a note takes to reach most of its loudness. */
function attackOf(speech: InstrumentSpeech, i: number): number {
  const env = loudnessOf(speech, speech.notes[i].startSec, speech.notes[i].endSec), top = Math.max(0, ...env);
  return Math.max(0, env.findIndex(v => v >= top * 0.75)) * 0.005;
}
/** Buzzes a second: the same pitch starting again softly, right after itself. Many in a row were heard as a broken, buzzing current. */
export function buzzOf(speech: InstrumentSpeech): number {
  const { notes } = speech;
  let n = 0;
  for (let i = 1; i < notes.length; i++)
    if (notes[i].startSec - notes[i - 1].endSec < 0.025 && Math.abs(semis(notes[i].freq) - semis(notes[i - 1].freq)) < 1.2 && attackOf(speech, i) >= 0.02) n++;
  return n < 2 ? 0 : n / Math.max(0.5, speech.durationSec); // one soft start again is a note, not a buzz
}
/** The longest run of quick notes (each within 0.12 s of the one before, a small step away): listeners called it trembling or shaking. */
export function trembleOf(speech: InstrumentSpeech): number {
  const { notes } = speech;
  let run = 1, most = notes.length ? 1 : 0;
  for (let i = 1; i < notes.length; i++) {
    run = notes[i].startSec - notes[i - 1].startSec < 0.12 - 1e-6 && Math.abs(semis(notes[i].freq) - semis(notes[i - 1].freq)) <= 4 ? run + 1 : 1;
    most = Math.max(most, run);
  }
  return most;
}
/** The highest note: its pitch (semitones, from 1 Hz) and how loud it sounds (dB of full scale). */
export function highestOf(speech: InstrumentSpeech): { semitones: number; db: number } {
  const levels = speech.notes.map(x => rms(loudnessOf(speech, x.startSec, x.endSec)));
  const top = speech.notes.reduce((best, x, i) => x.freq > speech.notes[best].freq ? i : best, 0);
  return { semitones: semis(speech.notes[top].freq), db: 20 * Math.log10(levels[top] + 1e-9) };
}
