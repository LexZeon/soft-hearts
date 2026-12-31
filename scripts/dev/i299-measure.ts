// I-299: numbers for the record: how the cello's low band, attack, vibrato and tail changed, how much room each instrument gets, how long making a line takes.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i299-measure.ts
import { CELLO_STYLE } from '../../src/voice/instrument/cello';
import { LETTERS_CELLO_STYLE, MELODY_CELLO_STYLE } from '../../src/voice/instrument/melody/voices';
import { ROOMS } from '../../src/voice/instrument/melody/reverb';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import { INSTRUMENTS } from '../../src/voice/instrument/types';
import { attackMs, oneNote, vibrato } from '../../tests/helpers/cello-measure';
import { fft } from './audio-files';

const SR = 44100;
function bandShares(pcm: Float32Array, edges: readonly number[]): number[] {
  const N = 1 << 15, sums = new Array(edges.length - 1).fill(0); let all = 0;
  for (let from = 0; from + N <= pcm.length; from += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = pcm[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    for (let b = 1; b < N / 2; b++) { const f = b * SR / N, p = re[b] ** 2 + im[b] ** 2; all += p; const k = edges.findIndex((e, i) => f >= e && f < edges[i + 1]); if (k >= 0) sums[k] += p; }
  }
  return sums.map(s => s / all);
}
const line = '今天的云很软，我在窗边看了好一会儿。你今天过得怎么样？';
console.log('cello single note at 330 Hz (before / melody style):');
for (const [name, style] of [['now', CELLO_STYLE], ['melody', MELODY_CELLO_STYLE], ['letters', LETTERS_CELLO_STYLE]] as const) {
  const x = oneNote(style, 330, 1.2), v = vibrato(x, 330);
  console.log(`  ${name}: attack ${attackMs(x)} ms, vibrato ${v.hz.toFixed(1)} Hz +-${v.cents.toFixed(0)} cents`);
}
console.log('share of the energy (%) in 20-150 / 150-250 / 250-400 / 400-1000 / 1000-4000 Hz (a line, calm):');
for (const instrument of INSTRUMENTS) for (const style of [undefined, 'melody'] as const) {
  const s = synthesizeInstrumentVoice(line, { instrument, playStyle: style });
  console.log(`  ${instrument} ${style ?? 'now'}: ${bandShares(s.pcm, [20, 150, 250, 400, 1000, 4000]).map(v => (100 * v).toFixed(1)).join(' / ')}`);
}
console.log('how the tail rings: level (dB below the active level) 0.1 / 0.2 / 0.3 s after the last note ends:');
for (const instrument of INSTRUMENTS) for (const style of [undefined, 'melody'] as const) {
  const s = synthesizeInstrumentVoice('今天的云很软。', { instrument, playStyle: style }), end = s.notes.at(-1)!.endSec;
  const rms = (a: number, b: number) => { let e = 0; const i0 = Math.round(a * SR), i1 = Math.min(s.pcm.length, Math.round(b * SR)); for (let i = i0; i < i1; i++) e += s.pcm[i] ** 2; return Math.sqrt(e / Math.max(1, i1 - i0)); };
  const active = rms(0.05, end), at = (t: number) => 20 * Math.log10(rms(end + t, end + t + 0.03) / active + 1e-9);
  console.log(`  ${instrument} ${style ?? 'now'}: ${[0.1, 0.2, 0.3].map(t => at(t).toFixed(0)).join(' / ')} dB; sound ends ${(s.durationSec - end).toFixed(2)} s after the last note`);
}
console.log('rooms:', JSON.stringify(ROOMS));
console.log('time to make the line (ms, mean of 8 runs after warm-up), and its length (s):');
for (const instrument of INSTRUMENTS) for (const style of [undefined, 'melody', 'letters'] as const) {
  synthesizeInstrumentVoice(line, { instrument, playStyle: style });
  let ms = 0, d = 0; for (let k = 0; k < 8; k++) { const t0 = performance.now(); d = synthesizeInstrumentVoice(line, { instrument, playStyle: style }).durationSec; ms += performance.now() - t0; }
  console.log(`  ${instrument} ${style ?? 'now'}: ${(ms / 8).toFixed(1)} ms, ${d.toFixed(2)} s`);
}
