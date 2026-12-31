// I-286 step 2: leave one voice out. Refit the feature priors and the classifier on the TRAINING sentences (1-14) of two voices,
// score the HELD-OUT sentences (15-20) of the third voice, which the fit never heard. This is the nearest we have to "a new voice".
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-loo.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet } from './score.mjs';
import { splitSet } from './split.mjs';
import { formantPredictor } from './formant.mjs';
import { fit } from './formant-fit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;

async function main() {
  const { train, held } = splitSet(loadSet(path.resolve(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  const voices = [...new Set(train.map((s) => s.voice))];
  console.log('| left-out voice | held vowel | held open/closed | held 4-class | vowel, same voice in the fit |\n|---|---|---|---|---|');
  for (const v of voices) {
    const f = fit(train.filter((s) => s.voice !== v));
    const knobs = { featureMean: f.featureMean, featureStd: f.featureStd, classifier: f.classifier };
    const r = scoreSet(held.filter((s) => s.voice === v), formantPredictor(knobs)).all;
    const own = scoreSet(held.filter((s) => s.voice === v), formantPredictor()).all;
    console.log(`| ${v} | ${pct(r.vowelOk, r.vowel)} | ${pct(r.openClosedOk, r.all)} | ${pct(r.allOk, r.all)} | ${pct(own.vowelOk, own.vowel)} |`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
