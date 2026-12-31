// I-286 general calibration: put a fit (the JSON that general-lovo.mjs --mode exam --print-fit prints) into shared/voice/vowel-reader/knobs.ts,
// so no number is typed by hand. Only the fitted values and the switches named in the JSON are touched; every comment stays.
//   node scripts/voice/lipsync-eval/write-knobs.mjs fit.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KNOBS = path.join(HERE, '..', '..', '..', 'shared', 'voice', 'vowel-reader', 'knobs.ts');

const SCALARS = ['scaleNorm', 'f3Hz', 'levelClosedDb', 'levelOpenDb', 'closureSpan', 'closureP0', 'closureB'];

/** The source text of knobs.ts with the values from `fit` written in. */
export function patchKnobs(src, fit) {
  let out = src;
  for (const key of SCALARS) {
    if (fit[key] === undefined) continue;
    const re = new RegExp(`^(  ${key}: )[-0-9.]+(,)$`, 'm');
    if (!re.test(out)) throw new Error(`knob ${key} not found in knobs.ts`);
    out = out.replace(re, `$1${fit[key]}$2`);
  }
  const arrays = { featureMean: fit.featureMean, featureStd: fit.featureStd, closureW: fit.closureW };
  for (const [key, arr] of Object.entries(arrays)) {
    if (!arr) continue;
    const re = new RegExp(`^(  ${key}: )\\[[^\\]]*\\]( as number\\[\\])?(,)$`, 'm');
    if (!re.test(out)) throw new Error(`knob ${key} not found in knobs.ts`);
    out = out.replace(re, `$1[${arr.join(', ')}]$2$3`);
  }
  if (fit.classifier) {
    const re = /(  classifier: \{\n    w: \[\n)[\s\S]*?(\n    \],\n    b: )\[[^\]]*\](,\n  \},)/;
    if (!re.test(out)) throw new Error('classifier not found in knobs.ts');
    out = out.replace(re, (_m, a, b, c) => `${a}${fit.classifier.w.map((r) => `      [${r.join(', ')}],`).join('\n')}${b}[${fit.classifier.b.join(', ')}]${c}`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('usage: write-knobs.mjs fit.json'); process.exit(2); }
  const fit = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(KNOBS, patchKnobs(fs.readFileSync(KNOBS, 'utf8'), fit));
  console.log(`knobs.ts updated from ${file}`);
}
