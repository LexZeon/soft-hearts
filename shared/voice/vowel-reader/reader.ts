// I-286 step 2: the streaming vowel reader. Float32 PCM chunks of any length in; per 20 ms frame out: weights for a i u e o and
// `closed`, plus a confidence. Reads the voice itself (formants from LPC), no text, any language.
// Output frames come a fixed delay after the audio they describe (the lookahead for "dip against the nearby peak" and smoothing,
// about 100 ms + smoothFrames * 20 ms); flush() hands out the rest. See README.md.
import { VOWEL_READER, type VowelReaderKnobs } from './knobs';
import { Decimator, Track, levinson, envelopeGrid, logEnvelope, envelopePeaks, periodicity, type Peak, type EnvelopeGrid } from './dsp';

export const FRAME_MS = 20;
const HOP_MS = 10; // internal analysis hop; two per reported frame
const WINDOW_MS = 30;
const PITCH_RATE_HZ = 3000;
const PITCH_MIN_HZ = 70, PITCH_MAX_HZ = 400;
const PRE_EMPHASIS = 0.97;
const ENVELOPE_GRID_HZ = 25, ENVELOPE_MAX_HZ = 5000; // 5 kHz: F3 of a small vocal tract and the warped band edges reach past 4 kHz
const F1_MIN_HZ = 200, F1_MAX_HZ = 1100, F2_MAX_HZ = 3200, F2_GAP_HZ = 200;
const F3_GAP_HZ = 300, F3_MAX_HZ = 4800, F3_MIN_PROMINENCE_DB = 1;
const SCALE_MIN = 0.6, SCALE_MAX = 1.8; // the speaker's vocal-tract scale (estimated from F3) is kept inside this range
const MIN_PROMINENCE_DB = 1.5;
// Band edges (Hz) for the spectral-shape features: mean log envelope per band minus the mean over all bands.
const BAND_EDGES = [200, 300, 400, 520, 650, 800, 1000, 1250, 1500, 1850, 2200, 2700, 3200];
const BANDS = BAND_EDGES.length - 1;
export const FEATURES = 2 + BANDS; // F1, F2, then the band levels

export const VOWELS = ['a', 'i', 'u', 'e', 'o'] as const;
export type Vowel = (typeof VOWELS)[number];

export interface VowelFrame {
  a: number; i: number; u: number; e: number; o: number;
  /** 0..1, how shut the mouth is; the five vowel weights add up to 1 - closed. */
  closed: number;
  /** 0..1, how sure the reader is that this is a clear vowel; low = lean on the plain open mouth. */
  confidence: number;
}

/** What the analyser saw in one 10 ms step (exposed for tuning and tests). f3: third formant in Hz (0 = not found); scale: the vocal-tract scale in use. */
export interface Features { eDb: number; voicing: number; quality: number; raw: number[]; z: number[]; f3: number; scale: number }

/** What the closure decision saw in one 20 ms frame (exposed for fitting the closure model). */
export interface ClosureInputs { dip: number; valley: number; belowLevel: number; tilt: number; voicing: number; eDb: number; closedBase: number }

export const CLOSURE_INPUTS = 5; // dip, valley, belowLevel, tilt, voicing: the inputs of the closure model, in this order

// eDb, voicing, quality, pa pi pu pe po, the normalised features, then tilt (dB, low bands minus high bands) and the running speech level (dB)
const INT_STRIDE = 8 + FEATURES + 2;
const TILT_AT = 8 + FEATURES, LEVEL_AT = 9 + FEATURES;
const RAW_STRIDE = 8; // closed, conf, pa pi pu pe po, weight

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class VowelReader {
  readonly sampleRate: number;
  private readonly k: VowelReaderKnobs;
  private readonly dec: Decimator;
  private readonly rate: number; // analysis rate after decimation
  private readonly H: number; private readonly W: number; private readonly order: number;
  private readonly grid: EnvelopeGrid;
  private readonly pitchBlock: number;
  private readonly P: number; private readonly S: number;

  private raw = new Track(1, 8192);
  private ints = new Track(INT_STRIDE, 2048);
  private raws = new Track(RAW_STRIDE, 1024);
  private totalIn = 0;
  private nextInt = 0; private nextRaw = 0; private nextOut = 0;
  private finalFrames = -1;
  private norm = { n: 0, m: new Float64Array(FEATURES), v: new Float64Array(FEATURES) };
  private scale = { n: 0, m: 0 }; // running mean of ln(F3) over voiced steps: the speaker's vocal-tract scale
  private level = { n: 0, m: 0 }; // running mean of the loudness (dB) of voiced steps: how loud this speaker's speech is
  private readonly feat = new Float64Array(FEATURES);

  private readonly win: Float64Array; private readonly hamming: Float64Array;
  private readonly r: Float64Array; private readonly a: Float64Array; private readonly tmp: Float64Array;
  private readonly env: Float64Array; private readonly peaks: Peak[] = [];
  private readonly pitchBuf: Float64Array;

  /** Called for every analysed 10 ms step (tuning only). */
  onFeatures: ((j: number, f: Features) => void) | null = null;
  /** Called for every 20 ms frame with what the closure decision looked at (tuning only). */
  onClosure: ((f: number, c: ClosureInputs) => void) | null = null;

  constructor(sampleRate: number, knobs: Partial<VowelReaderKnobs> = {}) {
    this.sampleRate = sampleRate;
    this.k = { ...VOWEL_READER, ...knobs } as VowelReaderKnobs;
    this.dec = new Decimator(Math.max(1, Math.round(sampleRate / this.k.analysisRateHz)));
    this.rate = sampleRate / this.dec.factor;
    this.H = Math.round((this.rate * HOP_MS) / 1000);
    this.W = Math.round((this.rate * WINDOW_MS) / 1000);
    this.order = Math.round(this.rate / 1000) + 2;
    this.grid = envelopeGrid(this.rate, this.order, ENVELOPE_GRID_HZ, ENVELOPE_MAX_HZ);
    this.pitchBlock = Math.max(1, Math.round(this.rate / PITCH_RATE_HZ));
    this.P = Math.max(1, Math.round(this.k.localPeakMs / HOP_MS));
    this.S = Math.max(0, Math.round(this.k.smoothFrames));
    this.win = new Float64Array(this.W);
    this.hamming = new Float64Array(this.W);
    for (let n = 0; n < this.W; n++) this.hamming[n] = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (this.W - 1));
    this.r = new Float64Array(this.order + 1); this.a = new Float64Array(this.order + 1); this.tmp = new Float64Array(this.order + 1);
    this.env = new Float64Array(this.grid.points);
    this.pitchBuf = new Float64Array(Math.ceil(this.W / this.pitchBlock) + 2);
    this.resetNorm();
  }

  /** Frames come out about this long after the audio they describe (ms). */
  get delayMs(): number { return this.P * HOP_MS + (this.S + 1) * FRAME_MS; }

  private resetNorm(): void {
    const k = this.k;
    this.norm.n = k.priorFrames;
    for (let d = 0; d < FEATURES; d++) { this.norm.m[d] = k.featureMean[d]; this.norm.v[d] = k.featureStd[d] ** 2; }
    this.scale.n = k.scalePriorFrames; this.scale.m = Math.log(k.f3Hz);
    this.level.n = k.levelPriorFrames; this.level.m = k.levelDbPrior;
  }

  /** Forget everything, the learned speaker too (use when the voice changes). */
  reset(): void { this.restartStream(); this.resetNorm(); }

  private restartStream(): void {
    this.dec.reset(); this.raw.clear(); this.ints.clear(); this.raws.clear();
    this.totalIn = 0; this.nextInt = 0; this.nextRaw = 0; this.nextOut = 0; this.finalFrames = -1;
  }

  /** Feed PCM (-1..1); returns the frames that are now complete. */
  push(samples: Float32Array): VowelFrame[] {
    // One non-finite sample (a decoder glitch, a broken resampler) would otherwise poison every feature through the
    // LPC and the softmax for the frames around it; treat non-finite input as silence.
    let clean = samples;
    for (let i = 0; i < samples.length; i++) if (!Number.isFinite(samples[i])) {
      clean = samples.slice();
      for (let k = 0; k < clean.length; k++) if (!Number.isFinite(clean[k])) clean[k] = 0;
      break;
    }
    this.totalIn += samples.length;
    this.raw.pushMany(this.dec.push(clean));
    return this.run();
  }

  /** End of this audio: returns the remaining frames and starts a fresh stream (the learned speaker is kept). */
  flush(): VowelFrame[] {
    const frames = Math.ceil(((this.totalIn / this.sampleRate) * 1000) / FRAME_MS);
    this.finalFrames = frames;
    const need = this.stepStart(2 * frames + this.P + 2) + this.W;
    while (this.raw.end < need) this.raw.push(0);
    const out = this.run();
    this.restartStream();
    return out;
  }

  private run(): VowelFrame[] {
    const final = this.finalFrames >= 0;
    const frames: VowelFrame[] = [];
    // 1. analyse 10 ms steps while their whole window is available
    const limitInt = final ? 2 * this.finalFrames + this.P + 1 : Infinity;
    while (this.nextInt < limitInt && this.stepStart(this.nextInt) + this.W <= this.raw.end) this.analyse(this.nextInt++);
    // 2. raw frames (need P steps of lookahead)
    const rawLimit = final ? this.finalFrames : Infinity;
    while (this.nextRaw < rawLimit && (final || this.nextInt >= 2 * this.nextRaw + 2 + this.P)) this.rawFrame(this.nextRaw++);
    // 3. smoothed output (needs S raw frames of lookahead)
    const outLimit = final ? this.finalFrames : Infinity;
    while (this.nextOut < outLimit && (final || this.nextRaw >= this.nextOut + 1 + this.S)) frames.push(this.outFrame(this.nextOut++));
    this.raw.drop(this.stepStart(this.nextInt) - 1);
    this.ints.drop(2 * this.nextRaw - this.P - 4);
    this.raws.drop(this.nextOut - this.S - 2);
    return frames;
  }

  private stepStart(j: number): number {
    // Exact time rather than a whole number of decimated samples: step j is centred at (10j + 5) ms, so frame f is
    // always centred at (f + 0.5) * 20 ms even when the decimated rate is not a multiple of 100 Hz (44100, 96000...).
    return Math.round(((j * HOP_MS + HOP_MS / 2 - WINDOW_MS / 2) * this.rate) / 1000);
  }

  private analyse(j: number): void {
    const { W, order, k, norm, feat } = this;
    const s0 = this.stepStart(j);
    let sum = 0;
    for (let n = 0; n < W; n++) { const v = this.raw.get(s0 + n); sum += v * v; }
    const eDb = 10 * Math.log10(sum / W + 1e-12);
    const rec = new Array<number>(INT_STRIDE).fill(0);
    rec[0] = eDb; rec[3] = 1;
    let scaleUsed = 1, f3Seen = 0;
    feat.fill(0);
    if (eDb > k.silenceDb - 6) {
      for (let n = 0; n < W; n++) this.win[n] = (this.raw.get(s0 + n) - PRE_EMPHASIS * this.raw.get(s0 + n - 1)) * this.hamming[n];
      for (let lag = 0; lag <= order; lag++) {
        let acc = 0;
        for (let n = 0; n + lag < W; n++) acc += this.win[n] * this.win[n + lag];
        this.r[lag] = acc;
      }
      this.r[0] = this.r[0] * 1.0001 + 1e-9;
      levinson(this.r, order, this.a, this.tmp);
      logEnvelope(this.a, this.grid, this.env);
      // Vocal-tract scale: a longer tract (a man, a big voice) puts every formant lower, a child's higher. F3 hardly depends on the vowel, so
      // its running mean says how much to stretch the frequency axis (formants and band edges) before reading the vowel. 1 when scaleNorm is 0.
      const sc = k.scaleNorm > 0 ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.exp(this.scale.m - Math.log(k.f3Hz)))) : 1;
      // formants: the first two (and for the scale the third) envelope peaks
      const np = envelopePeaks(this.env, this.grid.points, ENVELOPE_GRID_HZ, F1_MIN_HZ, ENVELOPE_MAX_HZ, this.peaks);
      let i1 = -1, f3 = 0;
      for (let p = 0; p < np; p++) if (this.peaks[p].hz <= F1_MAX_HZ && this.peaks[p].prominence >= MIN_PROMINENCE_DB) { i1 = p; break; }
      let peakQuality = 0;
      if (i1 >= 0) {
        const f1 = this.peaks[i1].hz;
        let i2 = -1;
        for (let p = i1 + 1; p < np; p++) if (this.peaks[p].hz >= f1 + F2_GAP_HZ && this.peaks[p].hz <= F2_MAX_HZ && this.peaks[p].prominence >= MIN_PROMINENCE_DB) { i2 = p; break; }
        feat[0] = f1 / sc;
        if (i2 >= 0) {
          feat[1] = this.peaks[i2].hz / sc; peakQuality = clamp01(Math.min(this.peaks[i1].prominence, this.peaks[i2].prominence) / 6);
          for (let p = i2 + 1; p < np; p++) if (this.peaks[p].hz >= this.peaks[i2].hz + F3_GAP_HZ && this.peaks[p].hz <= F3_MAX_HZ && this.peaks[p].prominence >= F3_MIN_PROMINENCE_DB) { f3 = this.peaks[p].hz; break; }
        } else { feat[1] = Math.max(f1 * 1.3, f1 + F2_GAP_HZ) / sc; peakQuality = 0.25; }
      } else { feat[0] = k.featureMean[0]; feat[1] = k.featureMean[1]; }
      // spectral shape: mean log envelope (dB) in each band (edges stretched by the scale), relative to the mean of the band means
      const dbPer = 10 / Math.LN10;
      let all = 0;
      for (let b = 0; b < BANDS; b++) {
        const g0 = Math.max(0, Math.min(this.grid.points - 1, Math.round((BAND_EDGES[b] * sc) / ENVELOPE_GRID_HZ))), g1 = Math.max(g0, Math.min(this.grid.points - 1, Math.round((BAND_EDGES[b + 1] * sc) / ENVELOPE_GRID_HZ)));
        let acc = 0; for (let g = g0; g <= g1; g++) acc += this.env[g];
        feat[2 + b] = (acc / (g1 - g0 + 1)) * dbPer; all += feat[2 + b];
      }
      all /= BANDS;
      for (let b = 0; b < BANDS; b++) feat[2 + b] -= all;
      // tilt: how much louder the lowest three bands are than the highest four (a nasal murmur or a lip closure is low-heavy)
      rec[TILT_AT] = (feat[2] + feat[3] + feat[4]) / 3 - (feat[2 + BANDS - 4] + feat[2 + BANDS - 3] + feat[2 + BANDS - 2] + feat[2 + BANDS - 1]) / 4;
      // voicing: periodicity of the low part of the signal
      const blk = this.pitchBlock, cnt = Math.floor(W / blk);
      for (let b = 0; b < cnt; b++) { let acc = 0; for (let q = 0; q < blk; q++) acc += this.raw.get(s0 + b * blk + q); this.pitchBuf[b] = acc / blk; }
      let mean = 0; for (let b = 0; b < cnt; b++) mean += this.pitchBuf[b]; mean /= cnt;
      for (let b = 0; b < cnt; b++) this.pitchBuf[b] -= mean;
      const voicing = periodicity(this.pitchBuf, 0, cnt, this.rate / blk, PITCH_MIN_HZ, PITCH_MAX_HZ);
      const quality = 0.5 + 0.5 * peakQuality;
      rec[1] = voicing; rec[2] = quality;
      const z = new Array<number>(FEATURES);
      for (let d = 0; d < FEATURES; d++) z[d] = (feat[d] - norm.m[d]) / Math.sqrt(norm.v[d]);
      this.posterior(z, rec);
      for (let d = 0; d < FEATURES; d++) rec[8 + d] = z[d];
      rec[LEVEL_AT] = this.level.m; // the level this step is judged against is the one before it counted itself
      if (voicing >= k.voicingMin && eDb > k.silenceDb + 6) {
        this.adapt(feat);
        this.level.n = Math.min(this.level.n + 1, k.levelCapFrames); this.level.m += (eDb - this.level.m) / this.level.n;
        if (f3 > 0) { this.scale.n = Math.min(this.scale.n + 1, k.scaleCapFrames); this.scale.m += (Math.log(f3) - this.scale.m) / this.scale.n; }
      }
      scaleUsed = sc; f3Seen = f3;
    } else rec[LEVEL_AT] = this.level.m;
    this.ints.push(rec);
    this.onFeatures?.(j, { eDb, voicing: rec[1], quality: rec[2], raw: Array.from(feat), z: rec.slice(8, 8 + FEATURES), f3: f3Seen, scale: scaleUsed });
  }

  private adapt(x: Float64Array): void {
    const n = this.norm;
    n.n = Math.min(n.n + 1, this.k.adaptCapFrames);
    const al = 1 / n.n;
    for (let d = 0; d < FEATURES; d++) {
      const dd = x[d] - n.m[d];
      n.m[d] += al * dd;
      n.v[d] = (1 - al) * (n.v[d] + al * dd * dd);
    }
  }

  /** Linear discriminant on the normalised features: one weight row and one offset per vowel (fitted, see knobs.ts), softmax over the five. */
  private posterior(z: number[], rec: number[]): void {
    const { w, b } = this.k.classifier, T = this.k.vowelSpread;
    let best = -Infinity; const l = [0, 0, 0, 0, 0];
    for (let v = 0; v < 5; v++) {
      let acc = b[v];
      const row = w[v];
      for (let d = 0; d < FEATURES; d++) acc += row[d] * z[d];
      l[v] = acc / T;
      if (l[v] > best) best = l[v];
    }
    let sum = 0;
    for (let v = 0; v < 5; v++) { l[v] = Math.exp(l[v] - best); sum += l[v]; }
    for (let v = 0; v < 5; v++) rec[3 + v] = l[v] / sum;
  }

  private rawFrame(f: number): void {
    const k = this.k, P = this.P;
    const j0 = 2 * f, j1 = 2 * f + 1;
    const e = Math.max(this.ints.get(j0, 0), this.ints.get(j1, 0));
    let localMax = -200;
    for (let j = j1 - P; j <= j0 + P; j++) { if (j < 0) continue; const v = this.ints.get(j, 0); if (v > localMax && j < this.ints.end) localMax = v; }
    const below = Math.max(0, localMax - e);
    const byEnergy = clamp01((below - k.openDb) / Math.max(1e-6, k.closedDb - k.openDb));
    const voice = (this.ints.get(j0, 1) + this.ints.get(j1, 1)) / 2;
    const half = clamp01(below / k.closedDb);
    let closed = e < k.silenceDb ? 1 : clamp01(byEnergy + k.unvoicedClose * (1 - clamp01(voice / k.voicingFull)) * half);
    // Two more reasons to close, both about the speaker rather than the neighbourhood (so they work for any voice and any noise floor):
    //  - far below this speaker's usual speech level (a pause that holds a steady noise floor has no louder neighbour to dip against)
    //  - a short lip closure (p b m, f v) inside speech, recognised by a small model on the dip, the valley between louder neighbours,
    //    how far below the speech level, the low-heavy tilt and the voicing (fitted on many voices, see closure-fit.mjs)
    const lvl = (this.ints.get(j0, LEVEL_AT) + this.ints.get(j1, LEVEL_AT)) / 2, belowLevel = lvl - e;
    if (k.levelClosedDb > 0 && closed < 1) closed = Math.max(closed, clamp01((belowLevel - k.levelOpenDb) / Math.max(1e-6, k.levelClosedDb - k.levelOpenDb)));
    if (k.closureSpan > 0 || this.onClosure) {
      let lMax = e, rMax = e;
      for (let j = j0 - P; j < j0; j++) { if (j < 0) continue; const v = this.ints.get(j, 0); if (v > lMax) lMax = v; }
      for (let j = j1 + 1; j <= j1 + P; j++) { if (j >= this.ints.end) break; const v = this.ints.get(j, 0); if (v > rMax) rMax = v; }
      const valley = Math.max(0, Math.min(lMax, rMax) - e), tilt = (this.ints.get(j0, TILT_AT) + this.ints.get(j1, TILT_AT)) / 2;
      this.onClosure?.(f, { dip: below, valley, belowLevel, tilt, voicing: voice, eDb: e, closedBase: closed });
      if (k.closureSpan > 0 && closed < 1) {
        const x = [below / 40, valley / 40, belowLevel / 40, tilt / 10, voice];
        let logit = k.closureB; for (let q = 0; q < CLOSURE_INPUTS; q++) logit += k.closureW[q] * x[q];
        closed = Math.max(closed, clamp01((1 / (1 + Math.exp(-logit)) - k.closureP0) / k.closureSpan));
      }
    }
    const post = [0, 0, 0, 0, 0]; let wsum = 0;
    for (const j of [j0, j1]) {
      const vc = clamp01((this.ints.get(j, 1) - k.voicingMin) / Math.max(1e-6, k.voicingFull - k.voicingMin));
      const w = vc * this.ints.get(j, 2);
      if (w <= 0) continue;
      wsum += w;
      for (let v = 0; v < 5; v++) post[v] += w * this.ints.get(j, 3 + v);
    }
    if (wsum > 0) for (let v = 0; v < 5; v++) post[v] /= wsum; else post[0] = 1;
    const conf = clamp01((wsum / 2)) * (1 - closed);
    this.raws.push([closed, conf, post[0], post[1], post[2], post[3], post[4], wsum]);
  }

  private outFrame(f: number): VowelFrame {
    const k = this.k, S = this.S;
    const closed = this.raws.get(f, 0);
    const acc = [0, 0, 0, 0, 0]; let cw = 0, wt = 0, tot = 0;
    for (let d = -S; d <= S; d++) {
      const g = f + d;
      if (g < 0 || g >= this.raws.end) continue;
      const w = S + 1 - Math.abs(d);
      tot += w;
      const c = this.raws.get(g, 1);
      cw += w * c;
      if (c > 0) { wt += w * c; for (let v = 0; v < 5; v++) acc[v] += w * c * this.raws.get(g, 2 + v); }
    }
    const confidence = tot > 0 ? cw / tot : 0;
    const post = [1, 0, 0, 0, 0];
    if (wt > 0) for (let v = 0; v < 5; v++) post[v] = acc[v] / wt;
    const lean = clamp01(confidence / Math.max(1e-6, k.leanToAUnder));
    const open = 1 - closed;
    const w = (v: number) => open * (lean * post[v] + (v === 0 ? 1 - lean : 0));
    return { a: w(0), i: w(1), u: w(2), e: w(3), o: w(4), closed, confidence };
  }
}
