// I-286 general calibration: fit the reader's priors and classifier on MANY voices, each voice weighing the same however much it says.
//   featureMean / featureStd: the mean of the per-voice means and of the per-voice standard deviations (the "average person");
//   classifier: linear discriminant on the normalised features, every voice's rows weighted so that each voice adds the same total weight.
// Pure given the sentences (loadSet / loadAll output); the reader is the real VowelReader. Used by general-lovo.mjs and the final fit.
import { VowelReader, FEATURES } from '../../../shared/voice/vowel-reader/reader';
import { truthFrames } from './score-core.mjs';
import { vowelLetterOf } from './viseme-policy.mjs';

const round = (x, p = 2) => +x.toFixed(p);
const NAMES = ['a', 'i', 'u', 'e', 'o'];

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

/** Weighted linear discriminant (shared covariance, ridge). rows[v] = [[x..., weight]...]; the weights add up per vowel into the class prior. */
export function weightedLda(rows, ridge = 0.1, priorPower = 1) {
  const D = rows.a[0].length - 1;
  const wsum = NAMES.map((v) => rows[v].reduce((s, r) => s + r[D], 0)), total = wsum.reduce((a, b) => a + b, 0);
  const mu = NAMES.map((v, c) => Array.from({ length: D }, (_, d) => rows[v].reduce((a, r) => a + r[d] * r[D], 0) / wsum[c]));
  const cov = Array.from({ length: D }, () => new Array(D).fill(0));
  NAMES.forEach((v, c) => { for (const r of rows[v]) for (let p = 0; p < D; p++) for (let q = p; q < D; q++) cov[p][q] += r[D] * (r[p] - mu[c][p]) * (r[q] - mu[c][q]); });
  for (let p = 0; p < D; p++) for (let q = p; q < D; q++) { cov[p][q] /= total; cov[q][p] = cov[p][q]; }
  for (let p = 0; p < D; p++) cov[p][p] += ridge;
  const inv = invert(cov);
  const w = mu.map((m) => inv.map((r) => r.reduce((a, x, k) => a + x * m[k], 0)));
  const b = NAMES.map((v, c) => -0.5 * mu[c].reduce((a, x, k) => a + x * w[c][k], 0) + priorPower * Math.log(wsum[c] / total));
  return { w: w.map((r) => r.map((x) => round(x, 3))), b: b.map((x) => round(x, 3)) };
}

/** Run the reader over sentences; onStep(features, vowelLetter|undefined, sentence) for every voiced, loud 10 ms step. */
export function stepsOf(list, knobs, onStep) {
  for (const s of list) {
    const truth = truthFrames(s.visemes, (s.samples.length / s.sampleRate) * 1000, 10, 0, s.classOf), letterOf = vowelLetterOf(s.policy);
    const reader = new VowelReader(s.sampleRate, knobs);
    reader.onFeatures = (j, f) => { if (f.voicing >= 0.5 && f.eDb > -50) onStep(f, letterOf(truth.ids[j]), s); };
    reader.push(s.samples); reader.flush();
  }
}

/**
 * Fit on `list` (sentences from several voices). opts: ridge, priorPower, knobs (base knobs to run the reader with).
 * Returns { featureMean, featureStd, classifier, voices, counts }.
 */
export function fitGeneral(list, { ridge = 0.1, priorPower = 1, knobs = {} } = {}) {
  const voices = [...new Set(list.map((s) => s.voice))];
  const D = FEATURES;
  // pass 0 (only with the vocal-tract scale on): where the "average person's" third formant is, from the per-voice mean of ln F3.
  // It is only the reference the scale is measured against, so the voices count equally here too.
  if (knobs.scaleNorm > 0) {
    const f3 = new Map(voices.map((v) => [v, { n: 0, sum: 0 }]));
    stepsOf(list, { ...knobs, scaleNorm: 0 }, (f, _l, s) => { if (f.f3 > 0) { const a = f3.get(s.voice); a.n++; a.sum += Math.log(f.f3); } });
    const ms = voices.filter((v) => f3.get(v).n > 50).map((v) => f3.get(v).sum / f3.get(v).n);
    if (ms.length) knobs = { ...knobs, f3Hz: Math.round(Math.exp(ms.reduce((a, b) => a + b, 0) / ms.length)) };
  }
  // pass 1: per-voice mean and std of every feature over voiced steps
  const acc = new Map(voices.map((v) => [v, { n: 0, sum: new Float64Array(D), sq: new Float64Array(D) }]));
  stepsOf(list, knobs, (f, _l, s) => { const a = acc.get(s.voice); a.n++; for (let d = 0; d < D; d++) { a.sum[d] += f.raw[d]; a.sq[d] += f.raw[d] * f.raw[d]; } });
  const used = voices.filter((v) => acc.get(v).n > 50);
  const featureMean = Array.from({ length: D }, (_, d) => used.reduce((s, v) => s + acc.get(v).sum[d] / acc.get(v).n, 0) / used.length);
  const featureStd = Array.from({ length: D }, (_, d) => used.reduce((s, v) => { const a = acc.get(v), m = a.sum[d] / a.n; return s + Math.sqrt(Math.max(1e-6, a.sq[d] / a.n - m * m)); }, 0) / used.length);
  const fm = featureMean.map((x) => round(x, 1)), fs = featureStd.map((x) => round(x, 1));
  // pass 2: normalised features of the steps inside each truth vowel, each voice weighing the same
  const perVoice = new Map(voices.map((v) => [v, { a: [], i: [], u: [], e: [], o: [] }]));
  stepsOf(list, { ...knobs, featureMean: fm, featureStd: fs }, (f, letter, s) => { if (letter) perVoice.get(s.voice)[letter].push(f.z); });
  const rows = { a: [], i: [], u: [], e: [], o: [] }, counts = {};
  for (const v of used) {
    const pv = perVoice.get(v), n = NAMES.reduce((s, k) => s + pv[k].length, 0);
    if (!n) continue;
    for (const k of NAMES) for (const z of pv[k]) rows[k].push([...z, 1 / n]);
    counts[v] = n;
  }
  for (const k of NAMES) if (!rows[k].length) throw new Error(`no ${k} frames to fit on`);
  return { featureMean: fm, featureStd: fs, classifier: weightedLda(rows, ridge, priorPower), f3Hz: knobs.f3Hz, voices: used, counts };
}

/** The reader knobs with a fit's priors and classifier (and the third-formant reference) applied on top of `base`. */
export const applyFit = (base, f) => ({ ...base, featureMean: f.featureMean, featureStd: f.featureStd, classifier: f.classifier, ...(f.f3Hz ? { f3Hz: f.f3Hz } : {}) });
