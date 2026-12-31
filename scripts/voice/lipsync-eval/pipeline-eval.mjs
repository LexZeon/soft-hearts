// I-286 step 3: how well the shape her mouth actually shows (after the minimum hold, cross-fade, trust and the loudness' share of the
// opening) agrees with the SAPI ground truth, next to the reader's raw output of step 2 and today's loudness-only mouth; then (step 4) the
// free system voice: today's beat and the shadow's vowels (needs word-marks.ps1 run once: words/<id>.json). Run through tsx:
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/pipeline-eval.mjs [--dir ...] [--split held|all]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, scoreSet } from './score.mjs';
import { splitSet } from './split.mjs';
import { formantPredictor } from './formant.mjs';
import { stability } from './formant-eval.mjs';
import { currentMouth } from './baselines.mjs';
import { pipelineMouth } from './pipeline.mjs';
import { systemShadowMouth } from './system-shadow.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  const parts = splitSet(loadSet(dir));
  const rows = [
    ['today: loudness mouth (step 1)', currentMouth()],
    ['reader raw output (step 2, a fresh reader per sentence)', formantPredictor()],
    ['reader raw output, one reader per voice kept across sentences (as she does)', formantPredictor({}, 0, true)],
    ['reader, min hold 60 ms (step 2)', formantPredictor({}, 0, false, 3)],
    ['her mouth with vowels off (the new chunked path, loudness only)', pipelineMouth({ vowels: false })],
    ['her mouth with vowels (PCM arrives 2.5x faster than it plays)', pipelineMouth()],
    ['her mouth with vowels (PCM arrives as it plays: frames late at every start)', pipelineMouth({ speed: 1 })],
    ['her mouth with vowels (PCM 4x faster)', pipelineMouth({ speed: 4 })],
    ['her mouth, hold 0.05 s', pipelineMouth({ knobs: { holdMinS: 0.05 } })],
    ['her mouth, hold 0.09 s', pipelineMouth({ knobs: { holdMinS: 0.09 } })],
    ['her mouth, closedTrust 0 (shape only)', pipelineMouth({ knobs: { closedTrust: 0 } })],
    ['her mouth, closedTrust 1', pipelineMouth({ knobs: { closedTrust: 1 } })],
    ['her mouth, vowelLeadS 0', pipelineMouth({ knobs: { vowelLeadS: 0 } })],
  ];
  const which = opt('split', 'held');
  const list = parts[which];
  console.log(`| ${which} (${list.length} sentences) | vowel frames | open/closed | 4-class | switches per s (truth) | timing median ms |\n|---|---|---|---|---|---|`);
  const line = (name, r, st) => console.log(`| ${name} | ${pct(r.vowelOk, r.vowel)} | ${pct(r.openClosedOk, r.all)} | ${pct(r.allOk, r.all)} | ${st.predictedPerS.toFixed(2)} (${st.truthPerS.toFixed(2)}) | ${r.timing.medianMs === null ? 'n/a' : Math.round(r.timing.medianMs)} |`);
  for (const [name, predictor] of rows) line(name, scoreSet(list, predictor).all, stability(list, predictor));
  // I-286 step 4: the system voice (no PCM in the window: the beat, then the shadow's vowels and closedness on it). Fresh predictors per pass.
  if (!fs.existsSync(path.join(dir, 'words'))) { console.log('\n(system voice rows: run word-marks.ps1 first)'); return; }
  const system = [
    ['system voice today: the beat', { shadow: 'none' }],
    ['system voice + shadow, vowels only (step 4: no loudness, the opening from the reader\'s closedness)', { loudness: false }],
    ['system voice + shadow (ready before the sound; the reader kept per voice)', {}],
    ['system voice + shadow, a fresh reader per sentence', { reader: 'cold' }],
    ['system voice + shadow 600 ms late (engine started while she thought)', { shadow: 600 }],
    ['system voice + shadow 1800 ms late (engine cold)', { shadow: 1800 }],
    ['system voice + shadow, no word boundaries (start only)', { words: false }],
    ['system voice + shadow, start reported 100 ms late', { startLagMs: 100 }],
    ['system voice + shadow, start 100 ms late and no word boundaries', { startLagMs: 100, words: false }],
    ['system voice + shadow, beatClosedTrust 0 (vowels on the plain beat)', { knobs: { beatClosedTrust: 0 } }],
  ];
  console.log(`\n| ${which}: system voice | vowel frames | open/closed | 4-class | switches per s (truth) | timing median ms |\n|---|---|---|---|---|---|`);
  for (const [name, options] of system) line(name, scoreSet(list, systemShadowMouth({ dir, ...options })).all, stability(list, systemShadowMouth({ dir, ...options })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
