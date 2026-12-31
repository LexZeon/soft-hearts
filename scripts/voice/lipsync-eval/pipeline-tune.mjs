// I-286 step 3: one-at-a-time sweep of the mouth's render-side knobs (src/unbound/voice-mouth/knobs.ts) on the TRAINING sentences (1-14 of
// each voice) only; the held-out sentences (15-20) are for pipeline-eval.mjs and are never looked at while choosing. Run through tsx:
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/pipeline-tune.mjs [--dir ...] [--knobs '{"closedTrust":0.7}']
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet } from './score.mjs';
import { splitSet } from './split.mjs';
import { stability } from './formant-eval.mjs';
import { pipelineMouth } from './pipeline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GRID = {
  vowelLeadS: [0.03, 0.04, 0.05],
  shapeRate: [18, 26, 36, 50],
  clarityLow: [0.1, 0.25, 0.4],
  clarityHigh: [0.45, 0.6, 0.8],
  closedTrust: [0.4, 0.55, 0.7, 0.85],
  holdMinS: [0.06, 0.07, 0.08],
  trustRate: [6, 10, 16],
};
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  const base = JSON.parse(opt('knobs', '{}'));
  const train = splitSet(loadSet(dir)).train;
  console.log(`train (${train.length} sentences), base ${JSON.stringify(base)}\n| knob | value | vowel frames | open/closed | 4-class | switches per s |\n|---|---|---|---|---|---|`);
  const row = (name, value, knobs) => {
    const predictor = pipelineMouth({ knobs });
    const r = scoreSet(train, predictor).all, st = stability(train, predictor);
    console.log(`| ${name} | ${value} | ${pct(r.vowelOk, r.vowel)} | ${pct(r.openClosedOk, r.all)} | ${pct(r.allOk, r.all)} | ${st.predictedPerS.toFixed(2)} (truth ${st.truthPerS.toFixed(2)}) |`);
  };
  row('(base)', '', base);
  if (args.includes('--base-only')) return;
  for (const [name, values] of Object.entries(GRID)) for (const value of values) row(name, value, { ...base, [name]: value });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
