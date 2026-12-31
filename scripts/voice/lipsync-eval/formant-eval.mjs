// I-286 step 2: score the vowel reader on the evaluation set with the hold-out split (tune on sentences 1-14 of each voice,
// sentences 15-20 are the final numbers). Run through tsx:
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-eval.mjs [--dir ...] [--knobs '{"closedDb":14}'] [--matrix] [--split train|held|all] [--hold 4] [--persist] [--refit]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet, majoritySet, formatTable, formatMatrix } from './score.mjs';
import { STEP_MS, truthFrames, toClasses, fillSkips, changes } from './score-core.mjs';
import { formantPredictor } from './formant.mjs';
import { splitSet } from './split.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Class switches per second of the prediction and of the truth (skips carried forward), pooled over a list of sentences. */
export function stability(list, predictor) {
  let pSwitch = 0, tSwitch = 0, seconds = 0;
  for (const s of list) {
    const durationMs = (s.samples.length / s.sampleRate) * 1000;
    const truth = truthFrames(s.visemes, durationMs, STEP_MS, 0, s.classOf);
    const pred = toClasses(predictor(s.samples, s.sampleRate, { stepMs: STEP_MS, frames: truth.cls.length, sentence: s }), truth.cls.length);
    pSwitch += changes(pred).length; tSwitch += changes(fillSkips(truth.cls)).length; seconds += durationMs / 1000;
  }
  return { predictedPerS: pSwitch / seconds, truthPerS: tSwitch / seconds };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  let knobs = JSON.parse(opt('knobs', '{}'));
  const parts = splitSet(loadSet(dir, { policy: opt('policy', 'legacy') }));
  if (args.includes('--refit')) { const { fit } = await import('./formant-fit.mjs'); const f = fit(parts.train, knobs, { ridge: Number(opt('ridge', 0.1)), priorPower: Number(opt('priorPower', 1)) }); knobs = { ...knobs, featureMean: f.featureMean, featureStd: f.featureStd, classifier: f.classifier }; if (args.includes('--print-fit')) console.log(JSON.stringify(f)); }
  const which = opt('split', 'all') === 'all' ? ['train', 'held', 'all'] : [opt('split')];
  for (const name of which) {
    const list = parts[name];
    // One predictor per split: with --persist the reader still starts this split fresh. A predictor created once
    // outside this loop makes the held split adapt on the training split before it is scored (+3.2 vowel points).
    const predictor = formantPredictor(knobs, Number(opt('chunk', 0)), args.includes('--persist'), Number(opt('hold', 0)));
    const res = scoreSet(list, predictor);
    console.log(formatTable(`formant, ${name} (${list.length} sentences)`, res, majoritySet(list))); console.log();
    const st = stability(list, predictor);
    console.log(`class switches per second: prediction ${st.predictedPerS.toFixed(2)}, truth ${st.truthPerS.toFixed(2)}`); console.log();
    if (args.includes('--matrix')) for (const k of Object.keys(res).sort()) { console.log(formatMatrix(`${name} / ${k}`, res[k].matrix)); console.log(); }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
