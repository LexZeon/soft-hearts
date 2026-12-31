// I-286 step 2: fit the "average person" feature priors and the five vowel prototypes from the TRAINING sentences only
// (1-14 of each voice). Two passes: (1) mean and spread of every feature over voiced steps -> featureMean / featureStd;
// (2) with those priors, the normalised features of steps inside each truth vowel -> prototypes (z, s).
// Prints a block for shared/voice/vowel-reader/knobs.ts.
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-fit.mjs [--knobs '{...}'] [--ridge 0.1] [--priorPower 1]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet } from './score.mjs';
import { truthFrames } from './score-core.mjs';
import { splitSet } from './split.mjs';
import { VowelReader } from '../../../shared/voice/vowel-reader';
import { vowelLetterOf } from './viseme-policy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// SAPI viseme id -> vowel letter (ids that are not a single vowel are left out): vowelLetterOf(policy) in viseme-policy.mjs

/** Run the reader over the sentences; calls onStep(feat, vowelLetterOrUndefined, sentence) for every voiced, non-silent 10 ms step. */
export function steps(list, knobs, onStep) {
  for (const s of list) {
    const durationMs = (s.samples.length / s.sampleRate) * 1000;
    const truth = truthFrames(s.visemes, durationMs, 10, 0, s.classOf), letterOf = vowelLetterOf(s.policy);
    const reader = new VowelReader(s.sampleRate, knobs);
    reader.onFeatures = (j, f) => { if (f.voicing >= 0.5 && f.eDb > -50) onStep(f, letterOf(truth.ids[j]), s); };
    reader.push(s.samples); reader.flush();
  }
}

const round = (x, p = 2) => +x.toFixed(p);

/** Gauss-Jordan inverse of a small symmetric matrix. */
function invert(m) {
  const n = m.length, a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c]; for (let k = 0; k < 2 * n; k++) a[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; if (f) for (let k = 0; k < 2 * n; k++) a[r][k] -= f * a[c][k]; }
  }
  return a.map((r) => r.slice(n));
}

/** Linear discriminant (shared covariance, ridge) from per-vowel rows of normalised features. */
export function lda(rows, ridge = 0.1, priorPower = 1) {
  const names = ['a', 'i', 'u', 'e', 'o'], D = rows.a[0].length;
  const total = names.reduce((s, v) => s + rows[v].length, 0);
  const mu = names.map((v) => Array.from({ length: D }, (_, d) => rows[v].reduce((a, x) => a + x[d], 0) / rows[v].length));
  const cov = Array.from({ length: D }, () => new Array(D).fill(0));
  names.forEach((v, c) => { for (const x of rows[v]) for (let p = 0; p < D; p++) for (let q = p; q < D; q++) cov[p][q] += (x[p] - mu[c][p]) * (x[q] - mu[c][q]); });
  for (let p = 0; p < D; p++) for (let q = p; q < D; q++) { cov[p][q] /= total; cov[q][p] = cov[p][q]; }
  for (let p = 0; p < D; p++) cov[p][p] += ridge;
  const inv = invert(cov);
  const w = mu.map((m) => inv.map((r) => r.reduce((a, x, k) => a + x * m[k], 0)));
  const b = names.map((v, c) => -0.5 * mu[c].reduce((a, x, k) => a + x * w[c][k], 0) + priorPower * Math.log(rows[v].length / total));
  return { w: w.map((r) => r.map((x) => round(x, 3))), b: b.map((x) => round(x, 3)) };
}

export function fit(list, knobs = {}, { ridge = 0.1, priorPower = 1 } = {}) {
  const sum = [], sq = []; let n = 0;
  steps(list, knobs, (f) => { n++; f.raw.forEach((x, d) => { sum[d] = (sum[d] ?? 0) + x; sq[d] = (sq[d] ?? 0) + x * x; }); });
  const featureMean = sum.map((x) => x / n), featureStd = sq.map((x, d) => Math.sqrt(x / n - featureMean[d] ** 2));
  const rows = { a: [], i: [], u: [], e: [], o: [] };
  const fm = featureMean.map((x) => round(x, 1)), fs = featureStd.map((x) => round(x, 1));
  steps(list, { ...knobs, featureMean: fm, featureStd: fs }, (f, v) => { if (v) rows[v].push(f.z); });
  return { featureMean: fm, featureStd: fs, classifier: lda(rows, ridge, priorPower), counts: Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.length])) };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  const { train } = splitSet(loadSet(dir));
  console.log(JSON.stringify(fit(train, JSON.parse(opt('knobs', '{}')), { ridge: Number(opt('ridge', 0.1)), priorPower: Number(opt('priorPower', 1)) })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
