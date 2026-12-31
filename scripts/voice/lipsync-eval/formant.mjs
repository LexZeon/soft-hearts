// I-286 step 2: the vowel reader as a scorer predictor (a -> OPEN, i/e -> SPREAD, u/o -> ROUND, closed -> CLOSED).
// node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/formant-eval.mjs [--hold 4]
import { VowelReader } from '../../../shared/voice/vowel-reader';
import { CLASSES } from './score-core.mjs';

/** Weights per class for one reader frame. */
export const classWeights = (f) => ({ OPEN: f.a, SPREAD: f.i + f.e, ROUND: f.u + f.o, CLOSED: f.closed });

/** The class with the largest weight. */
export const argmaxClass = (w) => CLASSES.reduce((best, c) => (w[c] > w[best] ? c : best), CLASSES[0]);

/**
 * Minimum hold: every run of one class is at least minFrames long (20 ms frames). The shortest run is merged into the neighbour
 * that is longer (ties: the earlier one), until no run is short. This is the "each shape held 60-80 ms" smoothing for step 3 to choose from.
 */
export function holdFilter(classes, minFrames) {
  if (minFrames <= 1) return [...classes];
  let runs = [];
  for (const c of classes) { const last = runs[runs.length - 1]; if (last && last.c === c) last.n++; else runs.push({ c, n: 1 }); }
  for (;;) {
    let k = -1;
    for (let i = 0; i < runs.length; i++) if (runs[i].n < minFrames && runs.length > 1 && (k < 0 || runs[i].n < runs[k].n)) k = i;
    if (k < 0) break;
    const left = runs[k - 1], right = runs[k + 1];
    const into = !right || (left && left.n >= right.n) ? left : right;
    into.n += runs[k].n;
    runs.splice(k, 1);
    for (let i = runs.length - 1; i > 0; i--) if (runs[i].c === runs[i - 1].c) { runs[i - 1].n += runs[i].n; runs.splice(i, 1); }
  }
  return runs.flatMap((r) => new Array(r.n).fill(r.c));
}

/**
 * A predictor built on a reader with the given knobs (partial), chunk size in samples (0 = whole sentence at once),
 * persist (one reader per voice for the whole run) and hold (minimum run in frames; 0 = the reader's raw output).
 */
export function formantPredictor(knobs = {}, chunk = 0, persist = false, hold = 0) {
  const readers = new Map(); // persist: the speaker normalisation carries over sentences
  return (samples, sampleRate, { sentence } = {}) => {
    let reader = persist && sentence ? readers.get(sentence.voice) : null;
    if (!reader) { reader = new VowelReader(sampleRate, knobs); if (persist && sentence) readers.set(sentence.voice, reader); }
    const out = [];
    if (chunk > 0) for (let s = 0; s < samples.length; s += chunk) out.push(...reader.push(samples.subarray(s, s + chunk)));
    else out.push(...reader.push(samples));
    out.push(...reader.flush());
    const weights = out.map(classWeights);
    return hold > 1 ? holdFilter(weights.map(argmaxClass), hold) : weights;
  };
}

export default formantPredictor();
