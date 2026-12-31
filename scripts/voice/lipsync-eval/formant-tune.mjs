// I-286 step 2: coordinate-descent tuning of the vowel reader's knobs on the TRAINING sentences only (1-14 of each voice).
// Objective = 4-class agreement over all frames + vowel-frame agreement - a penalty for class switches beyond the truth's rate.
// The classifier (feature priors and linear discriminant) is refitted for every candidate. Prints the best knobs as JSON.
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-tune.mjs [--rounds 2]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet } from './score.mjs';
import { splitSet } from './split.mjs';
import { formantPredictor } from './formant.mjs';
import { stability } from './formant-eval.mjs';
import { fit } from './formant-fit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GRID = {
  closedDb: [12, 16, 20, 24, 30, 40],
  openDb: [4, 8, 12, 16],
  silenceDb: [-70, -62, -55, -50],
  unvoicedClose: [0, 0.3, 0.55, 0.8],
  smoothFrames: [1, 2, 3, 4, 5],
  vowelSpread: [0.5, 1, 1.5, 2],
  leanToAUnder: [0.2, 0.35, 0.5, 0.7],
  localPeakMs: [60, 100, 150, 200],
  voicingMin: [0.25, 0.35, 0.5],
  voicingFull: [0.55, 0.7, 0.85],
  priorFrames: [20, 60, 150],
};

export function evaluate(train, knobs, ridge = 0.1) {
  const f = fit(train, knobs, { ridge });
  const k = { ...knobs, featureMean: f.featureMean, featureStd: f.featureStd, classifier: f.classifier };
  const predictor = formantPredictor(k);
  const r = scoreSet(train, predictor).all;
  const st = stability(train, predictor);
  const extra = Math.max(0, st.predictedPerS - st.truthPerS * 1.2) * 0.01;
  return { score: r.allOk / r.all + r.vowelOk / r.vowel - extra, vowel: r.vowelOk / r.vowel, all: r.allOk / r.all, oc: r.openClosedOk / r.all, sw: st.predictedPerS, knobs: k };
}

async function main() {
  const args = process.argv.slice(2);
  const rounds = Number(args[args.indexOf('--rounds') + 1] || 2);
  const dir = path.resolve(HERE, '..', '..', '..', '.local', 'lipsync-eval');
  const { train } = splitSet(loadSet(dir));
  let knobs = JSON.parse(args.includes('--start') ? args[args.indexOf('--start') + 1] : '{}');
  let best = evaluate(train, knobs);
  console.error('start', best.score.toFixed(4), best.vowel.toFixed(3), best.all.toFixed(3));
  for (let round = 0; round < rounds; round++) {
    for (const [name, values] of Object.entries(GRID)) {
      for (const v of values) {
        const trial = { ...knobs, [name]: v };
        const r = evaluate(train, trial);
        if (r.score > best.score + 1e-6) { best = r; knobs = trial; console.error(`round ${round} ${name}=${v}: score ${r.score.toFixed(4)} vowel ${r.vowel.toFixed(3)} all ${r.all.toFixed(3)} oc ${r.oc.toFixed(3)} sw ${r.sw.toFixed(2)}`); }
      }
    }
  }
  console.log(JSON.stringify(knobs));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
