// I-286 general calibration: carry viseme labels from one recording of a sentence to another recording of the same sentence
// (another voice, another engine) by dynamic time warping on speaker-normalised MFCCs. Pure functions; no file reads.
// Used to put SAPI's frame labels on Fish audio (build-fish-set.mjs), and checked SAPI -> SAPI where both sides have the true labels.

const TWO_PI = 2 * Math.PI;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TWO_PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const hz2mel = (f) => 2595 * Math.log10(1 + f / 700), mel2hz = (m) => 700 * (10 ** (m / 2595) - 1);

/**
 * MFCC-like features every `hopMs`: 25 ms Hamming window, 26 mel bands 80 Hz..7.2 kHz, c1..c6 (fewer coefficients carry less speaker
 * identity: 6 beat 12 on SAPI David <-> Zira) plus the frame's log energy, then
 * per-utterance mean and variance normalisation (this removes most of the channel and a part of the speaker difference).
 * Returns { feats: Float64Array[], hopMs }.
 */
export function mfccFrames(samples, sampleRate, { hopMs = 10, winMs = 25, bands = 26, coefs = 6, energyWeight = 1, firstCoef = 1 } = {}) {
  const hop = Math.round((sampleRate * hopMs) / 1000), win = Math.round((sampleRate * winMs) / 1000);
  let nfft = 256; while (nfft < win) nfft <<= 1;
  const fmax = Math.min(7200, sampleRate / 2 - 100), edges = [];
  for (let b = 0; b <= bands + 1; b++) edges.push(mel2hz(hz2mel(80) + ((hz2mel(fmax) - hz2mel(80)) * b) / (bands + 1)));
  const bins = edges.map((f) => (f * nfft) / sampleRate);
  const ham = Float64Array.from({ length: win }, (_, n) => 0.54 - 0.46 * Math.cos((TWO_PI * n) / (win - 1)));
  const dct = Array.from({ length: coefs }, (_, c) => Float64Array.from({ length: bands }, (_, b) => Math.cos((Math.PI * (c + firstCoef) * (b + 0.5)) / bands)));
  const feats = [], re = new Float64Array(nfft), im = new Float64Array(nfft), mel = new Float64Array(bands);
  const frames = Math.max(1, Math.floor((samples.length - win) / hop) + 1);
  for (let f = 0; f < frames; f++) {
    const s0 = f * hop; re.fill(0); im.fill(0);
    let prev = 0, e = 0;
    for (let n = 0; n < win; n++) { const x = samples[s0 + n] ?? 0, y = x - 0.97 * prev; prev = x; re[n] = y * ham[n]; e += x * x; }
    fft(re, im);
    for (let b = 0; b < bands; b++) {
      const lo = bins[b], mid = bins[b + 1], hi = bins[b + 2]; let acc = 0;
      for (let k = Math.ceil(lo); k <= Math.floor(hi) && k < nfft / 2; k++) { const w = k <= mid ? (k - lo) / Math.max(1e-9, mid - lo) : (hi - k) / Math.max(1e-9, hi - mid); acc += Math.max(0, w) * (re[k] * re[k] + im[k] * im[k]); }
      mel[b] = Math.log(acc + 1e-10);
    }
    const v = new Float64Array(coefs + 1);
    for (let c = 0; c < coefs; c++) { let a = 0; for (let b = 0; b < bands; b++) a += dct[c][b] * mel[b]; v[c] = a; }
    v[coefs] = Math.log(e / win + 1e-10) * energyWeight;
    feats.push(v);
  }
  const D = coefs + 1, mean = new Float64Array(D), sd = new Float64Array(D);
  for (const v of feats) for (let d = 0; d < D; d++) mean[d] += v[d] / feats.length;
  for (const v of feats) for (let d = 0; d < D; d++) sd[d] += (v[d] - mean[d]) ** 2 / feats.length;
  for (let d = 0; d < D; d++) sd[d] = Math.sqrt(sd[d]) || 1;
  for (const v of feats) for (let d = 0; d < D; d++) v[d] = (v[d] - mean[d]) / sd[d];
  return { feats, hopMs };
}

/**
 * Dynamic time warping of two feature sequences (Euclidean frame distance, symmetric steps: diagonal costs twice, so the
 * total is normalised by N + M). Every non-diagonal step also costs `stepPenalty`: without it the cross-speaker path wanders (vowel frames
 * 45% right on SAPI David -> Zira; with 4, about 91%). `bandFrac` limits how far the path may wander from the straight line (fraction of the longer length).
 * Returns { path: [[i, j]...] from start to end, cost: mean per step }.
 */
export function dtw(A, B, { bandFrac = 0.35, stepPenalty = 4 } = {}) {
  const N = A.length, M = B.length, D = A[0].length;
  const band = Math.max(20, Math.ceil(bandFrac * Math.max(N, M)));
  const INF = 1e30, cost = new Float32Array((N + 1) * (M + 1)).fill(INF), back = new Uint8Array((N + 1) * (M + 1));
  const W = M + 1; cost[0] = 0;
  for (let i = 1; i <= N; i++) {
    const centre = (i * M) / N, jLo = Math.max(1, Math.floor(centre - band)), jHi = Math.min(M, Math.ceil(centre + band));
    const a = A[i - 1];
    for (let j = jLo; j <= jHi; j++) {
      const b = B[j - 1]; let d = 0;
      for (let k = 0; k < D; k++) { const t = a[k] - b[k]; d += t * t; }
      d = Math.sqrt(d);
      const diag = cost[(i - 1) * W + j - 1] + 2 * d, up = cost[(i - 1) * W + j] + d + stepPenalty, left = cost[i * W + j - 1] + d + stepPenalty;
      let best = diag, from = 0;
      if (up < best) { best = up; from = 1; }
      if (left < best) { best = left; from = 2; }
      cost[i * W + j] = best; back[i * W + j] = from;
    }
  }
  const path = []; let i = N, j = M;
  while (i > 0 && j > 0) { path.push([i - 1, j - 1]); const f = back[i * W + j]; if (f === 0) { i--; j--; } else if (f === 1) i--; else j--; }
  path.reverse();
  return { path, cost: cost[N * W + M] / (N + M) };
}

/**
 * Carry per-frame labels of A (srcIds, one per A frame) onto B's `nB` frames along a DTW path. A B frame several A frames map to
 * takes the middle one's label. Also returns the local slope (A frames per B frame) around every B frame, for spotting stretches.
 */
export function transferLabels(srcIds, path, nB) {
  const mapped = Array.from({ length: nB }, () => []);
  for (const [i, j] of path) mapped[j].push(i);
  const ids = new Array(nB).fill(0), slope = new Array(nB).fill(1);
  for (let j = 0; j < nB; j++) { const m = mapped[j]; if (m.length) ids[j] = srcIds[m[m.length >> 1]] ?? 0; }
  for (let j = 0; j < nB; j++) {
    const lo = Math.max(0, j - 10), hi = Math.min(nB - 1, j + 10);
    const a0 = mapped[lo][0] ?? 0, a1 = mapped[hi][mapped[hi].length - 1] ?? a0;
    slope[j] = (a1 - a0 + 1) / (hi - lo + 1);
  }
  return { ids, slope };
}

/** Run-length events [startMs, id, durMs, nextId] from per-frame ids (frames of stepMs). */
export function idsToEvents(ids, stepMs = 10) {
  const ev = []; let s = 0;
  for (let k = 1; k <= ids.length; k++) if (k === ids.length || ids[k] !== ids[s]) { ev.push([s * stepMs, ids[s], (k - s) * stepMs, k < ids.length ? ids[k] : 0]); s = k; }
  return ev;
}

/** Run-length events from per-frame ids whose frames are centred at (j * hopMs + centreMs); the event starts half a hop before its first frame's centre. */
export function idsToEventsAt(ids, hopMs = 10, centreMs = 12.5) {
  return idsToEvents(ids, hopMs).map((e) => [e[0] + centreMs - hopMs / 2, e[1], e[2], e[3]]);
}

/**
 * Put the viseme labels of source recording A on recording B of the same text.
 * srcVisemes: [[startMs, id, dur, next]...] at true time. Returns { ids (per B hop frame), events (true time, for a set file), cost, stretch }
 * where stretch is the largest local slope away from 1 (a sentence where the two readings differ a lot has a big one).
 */
export function transferSentence(srcSamples, srcRate, srcVisemes, tgtSamples, tgtRate, truthIdsAt, opt = {}) {
  const A = mfccFrames(srcSamples, srcRate, opt), B = mfccFrames(tgtSamples, tgtRate, opt);
  const { path, cost } = dtw(A.feats, B.feats, opt);
  const srcIds = truthIdsAt(srcVisemes, A.feats.length, A.hopMs, 12.5);
  const { ids, slope } = transferLabels(srcIds, path, B.feats.length);
  let stretch = 1; for (const s of slope) { const r = s > 1 ? s : 1 / Math.max(s, 1e-3); if (r > stretch) stretch = r; }
  return { ids, events: idsToEventsAt(ids, B.hopMs, 12.5), cost, stretch, frames: B.feats.length };
}
