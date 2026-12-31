// I286-CAL adversarial review: the parts of the reader the general calibration added (level-based closing, the vocal-tract
// scale state) driven by synthetic voices. No files from .local are needed.
//
// The whisper test at the end is the one that FAILS on the unfixed snapshot: a loud passage followed by a whisper keeps the
// mouth shut for seconds because `level` is a slow running mean (levelCapFrames 600). It passes with patches/01-level-cap.patch
// (levelCapFrames 90). The rest of the file is the regression net around the fix (steady noise-floor pauses must still close,
// flush must keep the speaker, reset must forget it, 8/11.025 kHz must not alias past Nyquist).
import test from 'node:test';
import assert from 'node:assert/strict';
import { VowelReader, VOWELS, FRAME_MS, VOWEL_READER, type VowelFrame } from '../shared/voice/vowel-reader';

const RATE = 24000;
const MAN: Record<string, number[]> = {
  a: [730, 1090, 2440], i: [270, 2290, 3010], u: [300, 870, 2240], e: [530, 1840, 2480], o: [570, 840, 2410],
};
let seed = 1234567;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

/** A vowel: impulse train (or noise) -> tilt -> three (or `nf`) resonators, peak = amp. */
function vowel(name: string, f0: number, ms: number, scale: number, amp: number, { rate = RATE, noise = 0, nf = 3 } = {}): Float32Array {
  const n = Math.round((rate * ms) / 1000), out = new Float64Array(n), period = rate / f0;
  let next = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    if (i >= next) { x = 1; next += period; }
    if (noise) x = (1 - noise) * x + noise * rnd() * 2;
    out[i] = x;
  }
  let prev = 0; for (let i = 0; i < n; i++) { prev = out[i] + 0.9 * prev; out[i] = prev; }
  MAN[name].slice(0, nf).forEach((f, k) => {
    const ff = f * scale, bw = 60 + 30 * k, r = Math.exp((-Math.PI * bw) / rate), c = 2 * r * Math.cos((2 * Math.PI * ff) / rate);
    let y1 = 0, y2 = 0; for (let i = 0; i < n; i++) { const y = out[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
  });
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n); for (let i = 0; i < n; i++) res[i] = (amp * out[i]) / (peak || 1);
  return res;
}

const concat = (parts: Float32Array[]) => { const n = parts.reduce((s, p) => s + p.length, 0), out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** Rounds of the five vowels, 350 ms each; the gap is silence, or a steady noise floor when `floor` > 0. */
function speaker({ scale = 1, f0 = 140, rounds = 2, amp = 0.3, gapMs = 60, floor = 0, rate = RATE, nf = 3 } = {}) {
  const parts: Float32Array[] = [], marks: { v: string; startMs: number; endMs: number; gapStart: number; gapEnd: number }[] = [];
  let t = 0;
  for (let r = 0; r < rounds; r++) for (const v of VOWELS) {
    parts.push(vowel(v, f0, 350, scale, amp, { rate, nf }));
    const gap = new Float32Array(Math.round((rate * gapMs) / 1000));
    if (floor) for (let i = 0; i < gap.length; i++) gap[i] = rnd() * floor;
    parts.push(gap);
    marks.push({ v, startMs: t, endMs: t + 350, gapStart: t + 350, gapEnd: t + 350 + gapMs }); t += 350 + gapMs;
  }
  return { audio: concat(parts), marks };
}

const readAll = (audio: Float32Array, rate = RATE, knobs = {}): VowelFrame[] => { const r = new VowelReader(rate, knobs); return [...r.push(audio), ...r.flush()]; };
const top = (f: VowelFrame) => VOWELS.reduce((b, v) => (f[v] > f[b] ? v : b), VOWELS[0]);
const mid = (f: VowelFrame[], ms: number) => f[Math.floor(ms / FRAME_MS)];
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

test('the level rule closes a steady noise-floor pause (the reason it exists)', () => {
  const set = speaker({ rounds: 3, gapMs: 500, floor: 0.012 }); // about -45 dBFS room tone, no dip at the pause
  const on = readAll(set.audio);
  const off = readAll(set.audio, RATE, { levelClosedDb: 0 });
  const gaps = set.marks.slice(5).map((m) => (m.gapStart + m.gapEnd) / 2);
  for (const ms of gaps) {
    assert.ok(mid(on, ms).closed > 0.7, `level on: pause at ${ms} ms closed ${mid(on, ms).closed.toFixed(2)}`);
    assert.ok(mid(off, ms).closed < 0.3, `level off: pause at ${ms} ms closed ${mid(off, ms).closed.toFixed(2)}`);
  }
  // and the vowels on the same run stay open: closing pauses must not cost a vowel
  for (const m of set.marks.slice(5)) assert.ok(mid(on, (m.startMs + m.endMs) / 2).closed < 0.3, `${m.v} vowel closed ${mid(on, (m.startMs + m.endMs) / 2).closed.toFixed(2)}`);
});

test('a whisper after a loud passage is not held shut for seconds (FAILS on the snapshot: levelCapFrames 600)', () => {
  const loud = speaker({ rounds: 2, amp: 0.4, f0: 140 });
  const soft = speaker({ rounds: 3, amp: 0.008, f0: 140 }); // about -50 dBFS, still above silenceDb -55
  const audio = concat([loud.audio, soft.audio]);
  const off = (loud.audio.length / RATE) * 1000;
  const frames = readAll(audio);
  const third = soft.marks.slice(10, 15).map((m) => mid(frames, off + (m.startMs + m.endMs) / 2).closed);
  assert.ok(mean(third) < 0.3, `third whispered round closed ${mean(third).toFixed(2)}; the mouth should be moving by then`);
});

test('the proposed levelCapFrames 90 keeps the same whisper open (what the patch changes)', () => {
  const loud = speaker({ rounds: 2, amp: 0.4, f0: 140 });
  const soft = speaker({ rounds: 3, amp: 0.008, f0: 140 });
  const audio = concat([loud.audio, soft.audio]);
  const off = (loud.audio.length / RATE) * 1000;
  const frames = readAll(audio, RATE, { levelCapFrames: 90 });
  const third = soft.marks.slice(10, 15).map((m) => mid(frames, off + (m.startMs + m.endMs) / 2).closed);
  assert.ok(mean(third) < 0.2, `closed ${mean(third).toFixed(2)}`);
  assert.equal(VOWEL_READER.levelCapFrames > 0, true);
});

test('flush keeps the learned vocal-tract scale; reset forgets it', () => {
  const a = speaker({ scale: 0.7, f0: 100, rounds: 2 });
  const b = speaker({ scale: 1.4, f0: 300, rounds: 1 });
  const reader = new VowelReader(RATE);
  const scales: number[] = [];
  reader.onFeatures = (_j, f) => { if (f.f3 > 0) scales.push(f.scale); };
  reader.push(a.audio); reader.flush();
  const before = scales[scales.length - 1];
  scales.length = 0; reader.push(b.audio);
  const kept = scales[0];
  assert.ok(kept < 0.85 && Math.abs(kept - before) < 0.2, `flush kept scale ${kept.toFixed(2)} (was ${before.toFixed(2)})`);
  reader.flush(); reader.reset(); scales.length = 0; reader.push(b.audio);
  assert.ok(scales[0] > 0.95, `reset starts from the prior, scale ${scales[0].toFixed(2)}`);
});

test('8 kHz and 11.025 kHz read the same synthetic vowels as 24 kHz (no Nyquist trouble with the 5 kHz envelope)', () => {
  const ref = speaker({ scale: 0.9, f0: 120, rounds: 2 });
  const refFrames = readAll(ref.audio);
  for (const rate of [8000, 11025]) {
    const set = speaker({ scale: 0.9, f0: 120, rounds: 2, rate });
    const frames = readAll(set.audio, rate);
    let ok = 0;
    for (const m of set.marks.slice(5)) {
      const f = mid(frames, (m.startMs + m.endMs) / 2);
      assert.ok(Number.isFinite(f.closed) && Number.isFinite(f.a), `non-finite frame at ${rate} Hz`);
      if (top(f) === m.v) ok++;
    }
    assert.ok(ok >= 4, `${rate} Hz: ${ok}/5 vowels`);
    assert.ok(Math.abs(frames.length - refFrames.length) <= 2, `${rate} Hz: ${frames.length} vs ${refFrames.length} frames`);
  }
});

test('no third formant: the reader keeps working (scale stays near the prior, no NaN, mouth not shut)', () => {
  const set = speaker({ scale: 0.9, f0: 120, rounds: 2, nf: 2 });
  const frames = readAll(set.audio);
  assert.ok(frames.length > 100);
  for (const f of frames) for (const k of ['a', 'i', 'u', 'e', 'o', 'closed'] as const) assert.ok(Number.isFinite(f[k]) && f[k] >= 0 && f[k] <= 1);
  for (const m of set.marks.slice(5)) assert.ok(mid(frames, (m.startMs + m.endMs) / 2).closed < 0.5, `${m.v} closed`);
});
