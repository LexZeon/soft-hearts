// I-286 step 2: how the vowel reader behaves (a) at other sample rates and (b) on short isolated sounds with no speaker history,
// all on the held-out sentences (15-20) and on all sentences. Also today's mouth on the same splits, and the min-hold variants.
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-robust.mjs [--dir ...]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet } from './score.mjs';
import { splitSet } from './split.mjs';
import { formantPredictor, classWeights } from './formant.mjs';
import { stability } from './formant-eval.mjs';
import { currentMouth } from './baselines.mjs';
import { VowelReader } from '../../../shared/voice/vowel-reader';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Windowed-sinc resampler (Hann, 8 lobes), cutoff just under the lower of the two Nyquists. */
export function resample(x, from, to) {
  if (from === to) return x;
  const ratio = from / to, n = Math.floor(x.length / ratio), out = new Float32Array(n);
  const cut = Math.min(1, to / from) * 0.95, lobes = 8, half = lobes / cut;
  for (let i = 0; i < n; i++) {
    const c = i * ratio; let acc = 0, norm = 0;
    for (let k = Math.ceil(c - half); k <= Math.floor(c + half); k++) {
      const d = c - k, w = 0.5 + 0.5 * Math.cos((Math.PI * d) / half);
      const s = d === 0 ? cut : (Math.sin(Math.PI * cut * d) / (Math.PI * d)) * w;
      acc += s * (k >= 0 && k < x.length ? x[k] : 0); norm += s;
    }
    out[i] = acc / (norm || 1);
  }
  return out;
}

/** Predictor: resample to `rate` first, and/or cut into clips of clipMs, each read by a fresh reader (no speaker history). */
function variant({ rate = 0, clipMs = 0, knobs = {}, hold = 0 }) {
  return (samples, sampleRate) => {
    const r = rate || sampleRate, x = resample(samples, sampleRate, r);
    const out = [];
    if (clipMs > 0) {
      const clip = Math.round((r * clipMs) / 1000);
      for (let s = 0; s < x.length; s += clip) { const rd = new VowelReader(r, knobs); out.push(...rd.push(x.subarray(s, s + clip)), ...rd.flush()); }
    } else { const rd = new VowelReader(r, knobs); out.push(...rd.push(x), ...rd.flush()); }
    return out.map(classWeights);
  };
}

const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;
const row = (name, parts, predictor) => {
  const cells = ['held', 'all'].map((k) => { const r = scoreSet(parts[k], predictor).all; return `${pct(r.vowelOk, r.vowel)} | ${pct(r.openClosedOk, r.all)} | ${pct(r.allOk, r.all)}`; });
  return `| ${name} | ${cells.join(' | ')} |`;
};

async function main() {
  const dir = path.resolve(HERE, '..', '..', '..', '.local', 'lipsync-eval');
  const parts = splitSet(loadSet(dir));
  console.log('| predictor | held vowel | held open/closed | held 4-class | all vowel | all open/closed | all 4-class |\n|---|---|---|---|---|---|---|');
  console.log(row('today: loudness mouth', parts, currentMouth()));
  console.log(row('reader, raw (24 kHz)', parts, formantPredictor()));
  for (const hold of [3, 4]) console.log(row(`reader, min hold ${hold * 20} ms`, parts, formantPredictor({}, 0, false, hold)));
  for (const rate of [12000, 16000, 22050, 44100, 48000]) console.log(row(`reader at ${rate} Hz`, parts, variant({ rate })));
  for (const clipMs of [300, 500, 800]) console.log(row(`reader, fresh on ${clipMs} ms clips`, parts, variant({ clipMs })));
  console.log(row('reader, fresh 500 ms clips at 16 kHz', parts, variant({ clipMs: 500, rate: 16000 })));
  const st = (name, p) => { const s = stability(parts.held, p); console.log(`held class switches/s ${name}: ${s.predictedPerS.toFixed(2)} (truth ${s.truthPerS.toFixed(2)})`); };
  st('raw', formantPredictor()); st('hold 60 ms', formantPredictor({}, 0, false, 3)); st('hold 80 ms', formantPredictor({}, 0, false, 4)); st('today', currentMouth());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
