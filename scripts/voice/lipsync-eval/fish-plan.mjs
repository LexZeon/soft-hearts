// I-286 general calibration: write the lines file for the Fish batch tool (does not call Fish; nothing is spent here).
//   node scripts/voice/lipsync-eval/fish-plan.mjs --dir <.local/lipsync-eval-fish> --name A [--voices en-f-young-soft,zh-...] [--per 10] [--exam]
// Then (paid, capped): powershell -NoProfile -File <fish-tts-batch.ps1> -LinesFile <dir>/work/A.lines.json -OutDir <dir> -MaxBytes N
// --exam: the user's own character voices from <dir>/work/exam-voices.json ([{ key, id, lang }], id '' = Fish default) instead of the fit voices.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planFish, writePlan } from './fish-material.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const dir = opt('dir');
if (!dir) { console.error('--dir is required'); process.exit(2); }
const sentences = JSON.parse(fs.readFileSync(path.join(HERE, 'sentences.json'), 'utf8'));
let voices = args.includes('--exam')
  ? JSON.parse(fs.readFileSync(path.join(dir, 'work', 'exam-voices.json'), 'utf8'))
  : JSON.parse(fs.readFileSync(path.join(HERE, 'fish-voices.json'), 'utf8')).fit;
const only = opt('voices');
if (only) { const keys = only.split(','); voices = voices.filter((v) => keys.includes(v.key)); }
const plan = planFish(voices, sentences, { perVoice: Number(opt('per', Infinity)) });
const r = writePlan(plan, dir, opt('name', 'plan'));
console.log(`${plan.lines.length} lines, ${r.bytes} UTF-8 bytes -> ${r.file}`);
