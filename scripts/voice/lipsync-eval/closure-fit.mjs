// I-286 general calibration: fit the small "lip closure" model of the reader (p b m, f v inside speech) with logistic regression.
// Inputs per 20 ms frame are what the reader itself looks at (dip against the nearby peak, valley between louder neighbours, how far under this
// speaker's speech level, low-heavy tilt, voicing); positives are the frames the truth calls p/b/m or f/v, negatives are the speech frames that are
// neither (vowels and the other consonants, silence left out: pauses are closed by other rules). Language and voice never enter.
// Every voice weighs the same, and positives and negatives weigh the same in total (so 0.5 is "even odds"; the reader's closureP0 / closureSpan
// decide where closing starts).
import { VowelReader } from '../../../shared/voice/vowel-reader/reader';
import { truthFrames } from './score-core.mjs';

const CLOSURE_IDS = new Set([21, 18]);

/** Closure-model inputs for every labelled speech frame of the sentences. Returns [{ voice, x: number[5], y: 0|1, id }]. */
export function closureRows(list, knobs = {}) {
  const rows = [];
  for (const s of list) {
    const truth = truthFrames(s.visemes, (s.samples.length / s.sampleRate) * 1000, 20, 0, s.classOf);
    const reader = new VowelReader(s.sampleRate, { ...knobs, closureSpan: 0 });
    reader.onClosure = (f, c) => {
      if (f >= truth.cls.length) return;
      const id = truth.ids[f];
      if (truth.cls[f] === null || id === 0) return; // not sure, or a pause
      rows.push({ voice: s.voice, sid: s.id, x: [c.dip / 40, c.valley / 40, c.belowLevel / 40, c.tilt / 10, c.voicing], y: CLOSURE_IDS.has(id) ? 1 : 0, id });
    };
    reader.push(s.samples); reader.flush();
  }
  return rows;
}

/** Logistic regression by Newton steps with a small L2 term; every voice weighs the same, positives and negatives weigh the same in total. */
export function fitLogistic(rows, { lambda = 0.05, iterations = 25 } = {}) {
  const voices = new Map();
  for (const r of rows) voices.set(r.voice, (voices.get(r.voice) ?? 0) + 1);
  let posW = 0, negW = 0;
  const base = rows.map((r) => 1 / voices.get(r.voice));
  rows.forEach((r, i) => { if (r.y) posW += base[i]; else negW += base[i]; });
  const w = rows.map((r, i) => base[i] * (r.y ? 0.5 / posW : 0.5 / negW));
  const D = rows[0].x.length + 1; let beta = new Array(D).fill(0);
  const sig = (z) => 1 / (1 + Math.exp(-z));
  for (let it = 0; it < iterations; it++) {
    const g = new Array(D).fill(0), H = Array.from({ length: D }, () => new Array(D).fill(0));
    rows.forEach((r, i) => {
      const x = [1, ...r.x]; let z = 0; for (let d = 0; d < D; d++) z += beta[d] * x[d];
      const p = sig(z), e = (r.y - p) * w[i], h = p * (1 - p) * w[i];
      for (let a = 0; a < D; a++) { g[a] += e * x[a]; for (let b = 0; b < D; b++) H[a][b] += h * x[a] * x[b]; }
    });
    for (let d = 1; d < D; d++) { g[d] -= lambda * beta[d] * 1e-3; H[d][d] += lambda * 1e-3; }
    // solve H step = g (Gauss-Jordan on a small matrix)
    const A = H.map((r, i) => [...r, g[i]]);
    for (let c = 0; c < D; c++) {
      let p = c; for (let r = c + 1; r < D; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; const d0 = A[c][c] || 1e-9;
      for (let k = c; k <= D; k++) A[c][k] /= d0;
      for (let r = 0; r < D; r++) if (r !== c) { const f = A[r][c]; for (let k = c; k <= D; k++) A[r][k] -= f * A[c][k]; }
    }
    beta = beta.map((b, d) => b + A[d][D]);
  }
  const round = (x) => +x.toFixed(3);
  return { closureB: round(beta[0]), closureW: beta.slice(1).map(round) };
}
