// I-296: numbers about a rendered cello sound, shared by scripts/dev/cello-audition.ts and tests/i296-cello.test.ts.
import { fft } from '../../scripts/dev/audio-files';
import { renderCelloBow, type CelloStyle } from '../../src/voice/instrument/cello';

const SR = 44100;
/** One steady note of `seconds` at `freq`, rendered alone. */
export function oneNote(style: CelloStyle, freq: number, seconds = 1.2): Float32Array {
  const out = new Float32Array(Math.ceil((seconds + 0.4) * SR));
  renderCelloBow(out, [{ start: 0.05, dur: seconds, freq, endFreq: freq, gain: 1, vowel: 0, text: 'x' }], style, 7, SR);
  return out;
}
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] ** 2; return Math.sqrt(s / Math.max(1, b - a)); };

/** Milliseconds for the level to rise from 10 % to 90 % of its steady value. */
export function attackMs(x: Float32Array): number {
  const win = Math.round(0.004 * SR), env: number[] = [];
  for (let i = 0; i + win < x.length; i += win) env.push(rms(x, i, i + win));
  const ref = env.slice(Math.round(0.3 * SR / win), Math.round(0.6 * SR / win)).reduce((a, b) => a + b, 0) / Math.max(1, Math.round(0.3 * SR / win));
  const first = env.findIndex(v => v > 0.1 * ref), ninety = env.findIndex(v => v > 0.9 * ref);
  return (ninety - first) * 4;
}

/** Levels (dB below the strongest) of the first `count` harmonics of `freq`, in a window of the steady part, and the spectral centroid (Hz). */
export function harmonics(x: Float32Array, freq: number, count = 12): { db: number[]; centroid: number } {
  const N = 16384, from = Math.round(0.35 * SR), re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  fft(re, im);
  const mag = (bin: number) => Math.hypot(re[bin], im[bin]), bins = N / 2, peaks: number[] = [];
  for (let h = 1; h <= count; h++) { const c = Math.round(h * freq * N / SR); let m = 0; for (let b = Math.max(1, c - 6); b <= Math.min(bins - 1, c + 6); b++) m = Math.max(m, mag(b)); peaks.push(m); }
  const top = Math.max(...peaks);
  let num = 0, den = 0; for (let b = 1; b < bins; b++) { num += b * SR / N * mag(b) ** 2; den += mag(b) ** 2; }
  return { db: peaks.map(p => 20 * Math.log10(p / top + 1e-9)), centroid: num / den };
}

/** Vibrato of a steady note: the rate (Hz) and the depth (cents, peak), from the pitch read off successive stretches of the sound. */
export function vibrato(x: Float32Array, freq: number): { hz: number; cents: number } {
  const hop = Math.round(0.005 * SR), win = Math.round(0.04 * SR), track: number[] = [];
  for (let i = Math.round(0.3 * SR); i + win + hop < Math.round(1.2 * SR); i += hop) {
    const lagLow = Math.round(SR / (freq * 1.05)), lagHigh = Math.round(SR / (freq * 0.95)); let best = lagLow, score = -Infinity;
    for (let lag = lagLow; lag <= lagHigh; lag++) { let c = 0; for (let j = 0; j < win; j++) c += x[i + j] * x[i + j + lag]; if (c > score) { score = c; best = lag; } }
    track.push(1200 * Math.log2(SR / best / freq));
  }
  const mean = track.reduce((a, b) => a + b, 0) / track.length, dev = track.map(v => v - mean);
  const N = 256, re = new Float64Array(N), im = new Float64Array(N); dev.slice(0, N).forEach((v, i) => { re[i] = v; });
  fft(re, im);
  let bestBin = 2, bestMag = 0; for (let b = 2; b < N / 2; b++) { const m = Math.hypot(re[b], im[b]); if (m > bestMag) { bestMag = m; bestBin = b; } }
  return { hz: bestBin * (SR / hop) / N, cents: Math.max(...dev.map(Math.abs)) };
}

/**
 * How much bigger the jump between two neighbouring samples is at note starts and ends (within 3 ms of any time in `times`) than anywhere
 * else in the sound. A smooth fade gives about 1 or less (the waveform's own steepest slope is somewhere in the middle of a note); a click or
 * a step at an edge gives well over 1.
 */
export function edgeStepRatio(pcm: Float32Array, times: readonly number[]): number {
  const w = Math.round(0.003 * SR), near = new Uint8Array(pcm.length);
  for (const t of times) for (let i = Math.max(1, Math.round(t * SR) - w); i < Math.min(pcm.length, Math.round(t * SR) + w); i++) near[i] = 1;
  let edge = 0, rest = 0;
  for (let i = 1; i < pcm.length; i++) { const d = Math.abs(pcm[i] - pcm[i - 1]); if (near[i]) edge = Math.max(edge, d); else rest = Math.max(rest, d); }
  return edge / rest;
}
