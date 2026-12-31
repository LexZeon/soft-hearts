// I-286 step 1: the pure parts of the lip-sync scorer (no src/ imports, no file reads), so tests can import them cheaply.
// A "predictor" is a function (samples, sampleRate, { stepMs, frames }) => per-frame class names, or per-frame weight objects
// ({ OPEN, SPREAD, ROUND, CLOSED }, the largest wins). samples: Float32Array in -1..1, mono. The scorer calls it once per sentence.

export const CLASSES = Object.freeze(['OPEN', 'SPREAD', 'ROUND', 'CLOSED']);
export const STEP_MS = 20;

/**
 * SAPI's 22 visemes (index = id) -> a mouth class the models can show, and whether it counts as a vowel frame.
 * cls null = "skip": the lips follow the neighbouring vowel (or are ambiguous), so the frame is left out of every score.
 * Reasoning for each row is in README.md.
 */
export const VISEME_TABLE = Object.freeze([
  { id: 0, ipa: 'silence', cls: 'CLOSED', vowel: false },
  { id: 1, ipa: 'ae ax ah', cls: 'OPEN', vowel: true },
  { id: 2, ipa: 'aa', cls: 'OPEN', vowel: true },
  { id: 3, ipa: 'ao', cls: 'ROUND', vowel: true },
  { id: 4, ipa: 'ey eh uh', cls: 'SPREAD', vowel: true },
  { id: 5, ipa: 'er', cls: null, vowel: false },
  { id: 6, ipa: 'y iy ih ix', cls: 'SPREAD', vowel: true },
  { id: 7, ipa: 'w uw', cls: 'ROUND', vowel: true },
  { id: 8, ipa: 'ow', cls: 'ROUND', vowel: true },
  { id: 9, ipa: 'aw', cls: null, vowel: false },
  { id: 10, ipa: 'oy', cls: null, vowel: false },
  { id: 11, ipa: 'ay', cls: null, vowel: false },
  { id: 12, ipa: 'h', cls: null, vowel: false },
  { id: 13, ipa: 'r', cls: null, vowel: false },
  { id: 14, ipa: 'l', cls: null, vowel: false },
  { id: 15, ipa: 's z', cls: null, vowel: false },
  { id: 16, ipa: 'sh ch jh zh', cls: null, vowel: false },
  { id: 17, ipa: 'th dh', cls: null, vowel: false },
  { id: 18, ipa: 'f v', cls: 'CLOSED', vowel: false },
  { id: 19, ipa: 'd t n', cls: null, vowel: false },
  { id: 20, ipa: 'k g ng', cls: null, vowel: false },
  { id: 21, ipa: 'p b m', cls: 'CLOSED', vowel: false },
]);

// Ids 101-104 are refinements of viseme 1 (ae ah ax, and the Chinese voice's unlabelled viseme-1 sound); see viseme-policy.mjs.
// Without a policy they count as OPEN vowels, exactly as viseme 1 always did.
export function visemeClass(id) {
  if (id >= 101 && id <= 104) return { cls: 'OPEN', vowel: true };
  const row = VISEME_TABLE[id];
  return row ? { cls: row.cls, vowel: row.vowel } : { cls: null, vowel: false };
}

/**
 * Ground-truth frames from a SAPI viseme timeline [[startMs, id, durMs, nextId], ...]. A viseme holds from its start until the next
 * event with a later start (reported durations are shorter than the real gaps, so they are not used); several events with the same
 * start: the last one wins. A frame is judged at its centre. Before the first event and after the end of the audio: silence.
 * `classOf` maps a viseme id to { cls, vowel } (default: visemeClass; viseme-policy.mjs has the stricter one).
 * Returns { cls: (string|null)[], vowel: boolean[], ids: number[] } of `frames` entries.
 */
export function truthFrames(visemes, durationMs, stepMs = STEP_MS, shiftMs = 0, classOf = visemeClass) {
  const frames = Math.max(0, Math.round(durationMs / stepMs));
  const events = [...visemes].map((v) => ({ at: v[0] + shiftMs, id: v[1] })).sort((a, b) => a.at - b.at);
  const cls = [], vowel = [], ids = [];
  let k = 0, id = 0;
  for (let f = 0; f < frames; f++) {
    const t = (f + 0.5) * stepMs;
    while (k < events.length && events[k].at <= t) id = events[k++].id;
    const row = classOf(id);
    cls.push(row.cls); vowel.push(row.vowel); ids.push(id);
  }
  return { cls, vowel, ids };
}

/** A predictor's per-frame output (class name, or weights) as class names; anything unusable is CLOSED. */
export function toClasses(out, frames) {
  const classes = [];
  for (let f = 0; f < frames; f++) {
    const v = out?.[f];
    if (typeof v === 'string') { classes.push(CLASSES.includes(v) ? v : 'CLOSED'); continue; }
    let best = 'CLOSED', bestW = 0; // nothing positive: unusable, lean on shut (documented above)
    if (v && typeof v === 'object') for (const c of CLASSES) { const w = Number(v[c]); if (w > bestW) { bestW = w; best = c; } }
    classes.push(best);
  }
  return classes;
}

export function emptyMatrix() { return Object.fromEntries(CLASSES.map((t) => [t, Object.fromEntries(CLASSES.map((p) => [p, 0]))])); }

/**
 * Agreement of predicted classes with the truth. `all`: every frame whose truth class is not skip; `vowel`: only vowel frames;
 * `openClosed`: only whether the mouth is shut or not (what a loudness-only mouth can hope to get right), on the `all` frames.
 * matrix[truth][predicted] counts the `all` frames.
 */
export function agreement(truth, predicted) {
  const matrix = emptyMatrix();
  let all = 0, allOk = 0, vowel = 0, vowelOk = 0, oc = 0;
  const n = Math.min(truth.cls.length, predicted.length);
  for (let f = 0; f < n; f++) {
    const t = truth.cls[f]; if (t === null) continue;
    const p = predicted[f];
    matrix[t][p]++;
    all++; if (t === p) allOk++;
    if ((t === 'CLOSED') === (p === 'CLOSED')) oc++;
    if (truth.vowel[f]) { vowel++; if (t === p) vowelOk++; }
  }
  return { all, allOk, vowel, vowelOk, openClosedOk: oc, matrix };
}

/** Add b's counts into a (for pooling sentences). */
export function addAgreement(a, b) {
  const out = { all: a.all + b.all, allOk: a.allOk + b.allOk, vowel: a.vowel + b.vowel, vowelOk: a.vowelOk + b.vowelOk, openClosedOk: a.openClosedOk + b.openClosedOk, matrix: emptyMatrix() };
  for (const t of CLASSES) for (const p of CLASSES) out.matrix[t][p] = a.matrix[t][p] + b.matrix[t][p];
  return out;
}
export const zeroAgreement = () => ({ all: 0, allOk: 0, vowel: 0, vowelOk: 0, openClosedOk: 0, matrix: emptyMatrix() });

/** The class that most scored frames of the truth have, and how many frames it takes (chance level for a predictor that says one thing). */
export function majority(truthList) {
  const count = Object.fromEntries(CLASSES.map((c) => [c, 0])), vcount = { ...count };
  for (const t of truthList) for (let f = 0; f < t.cls.length; f++) { if (t.cls[f] === null) continue; count[t.cls[f]]++; if (t.vowel[f]) vcount[t.cls[f]]++; }
  const top = (m) => CLASSES.reduce((best, c) => (m[c] > m[best] ? c : best), CLASSES[0]);
  const sum = (m) => CLASSES.reduce((s, c) => s + m[c], 0);
  const all = top(count), vow = top(vcount);
  return { allClass: all, allShare: count[all] / Math.max(1, sum(count)), vowelClass: vow, vowelShare: vcount[vow] / Math.max(1, sum(vcount)) };
}

/** A class series with skip (null) frames carrying the previous known class forward (leading skips take the first known class). */
export function fillSkips(cls) {
  const out = []; let last = null;
  const first = cls.find((c) => c !== null) ?? 'CLOSED';
  for (const c of cls) { if (c !== null) last = c; out.push(last ?? first); }
  return out;
}

/** Frame indices where the series changes class, with the class it changes to. */
export function changes(series) {
  const out = [];
  for (let f = 1; f < series.length; f++) if (series[f] !== series[f - 1]) out.push({ f, to: series[f] });
  return out;
}

const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Timing: for every change in the truth to class C, the nearest change in the prediction to the same class within +-windowMs.
 * offset = predicted - truth (negative: the prediction moves first). Returns { truthChanges, matched, medianMs, medianAbsMs, offsets }.
 */
export function timing(truthCls, predicted, stepMs = STEP_MS, windowMs = 200) {
  const tc = changes(fillSkips(truthCls)), pc = changes(predicted);
  const offsets = [];
  for (const t of tc) {
    let best = null;
    for (const p of pc) {
      if (p.to !== t.to) continue;
      const d = (p.f - t.f) * stepMs;
      if (Math.abs(d) <= windowMs && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) offsets.push(best);
  }
  return { truthChanges: tc.length, matched: offsets.length, medianMs: median(offsets), medianAbsMs: median(offsets.map(Math.abs)), offsets };
}

/** Pool timing offsets from several sentences. */
export function poolTiming(parts) {
  const offsets = parts.flatMap((p) => p.offsets);
  return { truthChanges: parts.reduce((s, p) => s + p.truthChanges, 0), matched: offsets.length, medianMs: median(offsets), medianAbsMs: median(offsets.map(Math.abs)) };
}

/** Per-frame RMS of PCM at stepMs (non-overlapping), for the alignment check. */
export function frameRms(samples, sampleRate, stepMs = STEP_MS) {
  const size = Math.max(1, Math.round((sampleRate * stepMs) / 1000)), out = [];
  for (let s = 0; s < samples.length; s += size) {
    const e = Math.min(samples.length, s + size); let sum = 0;
    for (let i = s; i < e; i++) sum += samples[i] * samples[i];
    out.push(Math.sqrt(sum / Math.max(1, e - s)));
  }
  return out;
}

/**
 * Does the truth's timeline line up with the audio? Compares "viseme is not silence" with "frame is louder than a fraction of the
 * loudest" at lags -maxLagMs..+maxLagMs; returns the lag (ms, truth moved later) with the best agreement and the agreement at lag 0.
 */
export function alignmentCheck(visemes, samples, sampleRate, stepMs = STEP_MS, maxLagMs = 200, fraction = 0.06) {
  const rms = frameRms(samples, sampleRate, stepMs), peak = Math.max(...rms, 1e-9);
  const loud = rms.map((r) => r > fraction * peak);
  const score = (lag) => {
    const t = truthFrames(visemes, rms.length * stepMs, stepMs, lag); let ok = 0;
    for (let f = 0; f < loud.length; f++) if ((t.ids[f] !== 0) === loud[f]) ok++;
    return ok / loud.length;
  };
  let bestLag = 0, best = -1;
  for (let lag = -maxLagMs; lag <= maxLagMs; lag += stepMs) { const s = score(lag); if (s > best) { best = s; bestLag = lag; } }
  return { bestLagMs: bestLag, bestAgreement: best, agreementAtZero: score(0) };
}
