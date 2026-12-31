// I-286 S12 adversarial review (DeepSeek, 12-08): tests that reproduce the vowel-reader problems found in review.
// Two of these fail on the unfixed snapshot (frame-clock drift at 96 kHz, non-finite input) and pass with
// patches/01-vowel-reader.patch. The rest are tests the current suite lacks: they keep passing here and fail if
// Track.drop drops one entry too many, if the delay getter is off, if the online variance update is replaced by a
// plain EMA, if the +-smoothFrames average is removed, or if the F1 prominence gate is removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VowelReader, VOWELS, FRAME_MS } from '../shared/voice/vowel-reader';
import { Track } from '../shared/voice/vowel-reader/dsp';
import { VOWEL_READER } from '../shared/voice/vowel-reader/knobs';

const RATE = 24000;
const FORMANTS: Record<string, number[]> = {
  a: [730, 1090, 2440], i: [270, 2290, 3010], u: [300, 870, 2240], e: [530, 1840, 2480], o: [570, 840, 2410],
};

/** A pulse train through three resonators: one synthetic vowel (the generator the shipped test uses). */
function vowel(name: string, f0: number, rate: number, ms: number): Float32Array {
  const n = Math.round((rate * ms) / 1000), out = new Float64Array(n);
  const period = rate / f0;
  let next = 0;
  for (let i = 0; i < n; i++) if (i >= next) { out[i] = 1; next += period; }
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = out[i] + 0.9 * prev; out[i] = prev; }
  for (let k = 0; k < FORMANTS[name].length; k++) {
    const bw = 60 + 30 * k, r = Math.exp((-Math.PI * bw) / rate), c = 2 * r * Math.cos((2 * Math.PI * FORMANTS[name][k]) / rate);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = out[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n);
  for (let i = 0; i < n; i++) res[i] = (0.3 * out[i]) / peak;
  return res;
}

/** Five vowels twice, 250 ms each with 60 ms of silence between; long enough for Track.drop to run. */
function speech(rate: number, reps = 2): Float32Array {
  const parts: Float32Array[] = [];
  const gap = new Float32Array(Math.round(rate * 0.06));
  for (let rep = 0; rep < reps; rep++) for (const v of VOWELS) parts.push(vowel(v, 120, rate, 250), gap);
  const audio = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { audio.set(p, o); o += p.length; }
  return audio;
}

function readAll(audio: Float32Array, rate: number, chunk = 0): ReturnType<VowelReader['push']> {
  const reader = new VowelReader(rate);
  const out = [];
  if (chunk > 0) for (let s = 0; s < audio.length; s += chunk) out.push(...reader.push(audio.subarray(s, s + chunk)));
  else out.push(...reader.push(audio));
  out.push(...reader.flush());
  return out;
}

test('delayMs matches the measured latency of the audio each frame describes', () => {
  const audio = speech(RATE);
  const reader = new VowelReader(RATE);
  const chunk = Math.round(RATE / 1000); // 1 ms: emission time is measured to 1 ms
  const emit: number[] = [];
  let fed = 0;
  for (let s = 0; s < audio.length; s += chunk) {
    const got = reader.push(audio.subarray(s, s + chunk));
    fed += Math.min(chunk, audio.length - s);
    for (let i = 0; i < got.length; i++) emit.push((fed * 1000) / RATE);
  }
  const beforeFlush = emit.length; // flush frames are emitted at the end clock, not at their own time
  reader.flush();
  const P = Math.round(VOWEL_READER.localPeakMs / 10);
  const S = Math.round(VOWEL_READER.smoothFrames);
  const expected = P * 10 + (S + 1) * FRAME_MS;
  assert.equal(reader.delayMs, expected, 'the getter should describe the same delay as the frame pipeline');
  let worst = 0;
  for (let f = 0; f < beforeFlush; f++) worst = Math.max(worst, Math.abs((emit[f] - (f + 0.5) * FRAME_MS) - expected));
  assert.ok(worst <= 2, `streaming frames come ${worst.toFixed(1)} ms later than delayMs says`);
});

test('frame f describes (f + 0.5) * 20 ms at 96 kHz (the rounded hop must not drift)', () => {
  const rate = 96000;
  const audio = speech(rate);
  const reader = new VowelReader(rate);
  const frames = [...reader.push(audio), ...reader.flush()];
  const { H, W, rate: analysisRate } = reader as any;
  const stepStart = (j: number): number => (reader as any).stepStart(j);
  let worst = 0;
  for (let f = 0; f < frames.length; f++) {
    // a raw frame is the pair of steps 2f and 2f+1; its time is the centre of their windows
    const described = ((stepStart(2 * f) + stepStart(2 * f + 1) + W) / 2 / analysisRate) * 1000;
    worst = Math.max(worst, Math.abs(described - (f + 0.5) * FRAME_MS));
  }
  assert.ok(W + H > 0);
  assert.ok(worst <= 2, `frame time drifts by ${worst.toFixed(1)} ms over ${frames.length} frames`);
});

test('dropping old samples never changes a frame (everything still needed is kept)', () => {
  const audio = speech(RATE, 4);
  const normal = readAll(audio, RATE, 960);
  const noDrop: typeof normal = [];
  {
    const reader = new VowelReader(RATE);
    for (const name of ['raw', 'ints', 'raws'] as const) (reader as any)[name].drop = () => {};
    for (let s = 0; s < audio.length; s += 960) noDrop.push(...reader.push(audio.subarray(s, s + 960)));
    noDrop.push(...reader.flush());
  }
  assert.ok(normal.length > 300, `need enough frames to trigger drops, got ${normal.length}`);
  assert.equal(normal.length, noDrop.length);
  for (let i = 0; i < normal.length; i++) assert.deepEqual(normal[i], noDrop[i], `frame ${i}`);
});

test('Track.drop(before) forgets exactly the entries before `before`', () => {
  const t = new Track(1, 4);
  for (let i = 0; i < 5000; i++) t.push(i);
  t.drop(4000);
  assert.equal(t.get(3999), 0, 'index before the cut is gone');
  assert.equal(t.get(4000), 4000, 'the first kept index is still readable');
  assert.equal(t.get(4999), 4999);
  assert.equal(t.end, 5000, 'the absolute end does not move');
});

test('the online variance matches the textbook update (not a plain EMA)', () => {
  const reader = new VowelReader(RATE);
  const norm = (reader as any).norm;
  norm.n = 1;
  norm.m.fill(0);
  norm.v.fill(0);
  const x = new Float64Array(norm.m.length);
  x[0] = 2;
  (reader as any).adapt(x);
  assert.ok(Math.abs(norm.m[0] - 1) < 1e-12, `mean ${norm.m[0]}`);
  assert.ok(Math.abs(norm.v[0] - 1) < 1e-12, `variance ${norm.v[0]} after one sample`);
  x[0] = 4;
  (reader as any).adapt(x);
  assert.ok(Math.abs(norm.m[0] - 2) < 1e-12, `mean ${norm.m[0]}`);
  assert.ok(Math.abs(norm.v[0] - 8 / 3) < 1e-12, `variance ${norm.v[0]} after two samples`);
});

test('an output frame is the triangular +-smoothFrames average of the raw frames', () => {
  const S = Math.round(VOWEL_READER.smoothFrames);
  assert.ok(S >= 1, 'this test is about the smoothing the shipped knobs ask for');
  const reader = new VowelReader(RATE);
  const readerAny = reader as any;
  const n = 2 * S + 1;
  const raws = new Track(8, n + 4);
  // closed = 0, confidence = 1, posterior one-hot: 'i' at the centre, 'a' everywhere else
  for (let g = 0; g < n; g++) raws.push([0, 1, ...(g === S ? [0, 1, 0, 0, 0] : [1, 0, 0, 0, 0]), 1]);
  readerAny.raws = raws;
  const out = readerAny.outFrame(S);
  const total = (S + 1) * (S + 1); // sum of 1, 2, ..., S+1, ..., 2, 1
  const wantI = (S + 1) / total;
  assert.ok(Math.abs(out.i - wantI) < 1e-9, `i ${out.i}, want ${wantI}`);
  assert.ok(Math.abs(out.a - (1 - wantI)) < 1e-9, `a ${out.a}, want ${1 - wantI}`);
});

/** Parallel formants: a weak 220 Hz bump before a strong 800 Hz F1. Without the prominence gate this picks 220 Hz. */
function weakLowBumpFirst(): Float32Array {
  const rate = RATE, n = Math.round((rate * 400) / 1000);
  const src = new Float64Array(n);
  const period = rate / 120;
  let next = 0;
  for (let i = 0; i < n; i++) if (i >= next) { src[i] = 1; next += period; }
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = src[i] + 0.9 * prev; src[i] = prev; }
  const out = new Float64Array(n);
  for (const { f, bw, gain } of [{ f: 220, bw: 8, gain: 0.1 }, { f: 800, bw: 80, gain: 1 }, { f: 1500, bw: 120, gain: 0.35 }]) {
    const r = Math.exp((-Math.PI * bw) / rate), c = 2 * r * Math.cos((2 * Math.PI * f) / rate);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = src[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] += gain * y; }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n);
  for (let i = 0; i < n; i++) res[i] = (0.3 * out[i]) / peak;
  return res;
}

test('the F1 peak must clear the prominence gate (a weak low bump is not F1)', () => {
  const reader = new VowelReader(RATE);
  const f1: number[] = [];
  reader.onFeatures = (_j, f) => { if (f.voicing >= 0.5 && f.eDb > -50) f1.push(f.raw[0]); };
  reader.push(weakLowBumpFirst());
  reader.flush();
  const mid = f1.slice(Math.floor(f1.length * 0.3), Math.floor(f1.length * 0.7)).sort((a, b) => a - b);
  assert.ok(mid.length > 5, `only ${mid.length} voiced steps`);
  const median = mid[mid.length >> 1];
  assert.ok(median > 500, `F1 median ${median.toFixed(0)} Hz: the weak 220 Hz bump was taken as F1`);
});

test('a non-finite input sample does not poison the frames around it', () => {
  const x = new Float32Array(RATE);
  for (let i = 0; i < x.length; i++) x[i] = 0.2 * Math.sin((2 * Math.PI * 200 * i) / RATE);
  x[12000] = NaN;
  x[13000] = Infinity;
  const frames = readAll(x, RATE);
  assert.ok(frames.length >= 50);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    for (const k of Object.keys(f)) assert.ok(Number.isFinite((f as any)[k]), `frame ${i} ${k}=${(f as any)[k]}`);
    const sum = f.a + f.i + f.u + f.e + f.o + f.closed;
    assert.ok(Math.abs(sum - 1) < 1e-9, `frame ${i} weights sum to ${sum}`);
  }
});

test('chunk invariance also holds at 8 kHz and 96 kHz', () => {
  for (const rate of [8000, 96000]) {
    const audio = speech(rate);
    const whole = readAll(audio, rate);
    for (const chunk of [37, 1001, 4096]) {
      const parts = readAll(audio, rate, chunk);
      assert.equal(parts.length, whole.length, `${rate} Hz chunk ${chunk}`);
      for (let i = 0; i < whole.length; i++) assert.deepEqual(parts[i], whole[i], `${rate} Hz chunk ${chunk} frame ${i}`);
    }
  }
});
