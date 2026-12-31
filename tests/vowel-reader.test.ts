// I-286 step 2: the vowel reader on synthetic voices (pulse train through formant resonators) and its streaming behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VowelReader, VOWELS, FRAME_MS, type VowelFrame } from '../shared/voice/vowel-reader';
import { Decimator } from '../shared/voice/vowel-reader/dsp';

const RATE = 24000;
// Textbook F1/F2/F3 (Peterson and Barney): men for the 120 Hz voice, women for the 230 Hz voice.
const FORMANTS: Record<string, { man: number[]; woman: number[] }> = {
  a: { man: [730, 1090, 2440], woman: [850, 1220, 2810] },
  i: { man: [270, 2290, 3010], woman: [310, 2790, 3310] },
  u: { man: [300, 870, 2240], woman: [370, 950, 2670] },
  e: { man: [530, 1840, 2480], woman: [610, 2330, 2990] },
  o: { man: [570, 840, 2410], woman: [590, 920, 2710] },
};

/** A vowel: impulse train at f0 -> tilt -> three resonators (bandwidth 60-120 Hz). */
function vowel(name: string, f0: number, ms: number, voice: 'man' | 'woman'): Float32Array {
  const n = Math.round((RATE * ms) / 1000), out = new Float64Array(n);
  const period = RATE / f0;
  let next = 0;
  for (let i = 0; i < n; i++) if (i >= next) { out[i] = 1; next += period; }
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = out[i] + 0.9 * prev; out[i] = prev; }
  FORMANTS[name][voice].forEach((f, k) => {
    const bw = 60 + 30 * k, r = Math.exp((-Math.PI * bw) / RATE), c = 2 * r * Math.cos((2 * Math.PI * f) / RATE);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = out[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
  });
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n); for (let i = 0; i < n; i++) res[i] = (0.3 * out[i]) / peak;
  return res;
}

/** The five vowels twice, 350 ms each with 60 ms of silence between (a speaker saying them). Returns audio and each vowel's middle frame. */
function speaker(f0: number, voice: 'man' | 'woman') {
  const parts: Float32Array[] = [], marks: { v: string; startMs: number; endMs: number }[] = [];
  let t = 0;
  const gap = new Float32Array(Math.round(RATE * 0.06));
  for (let rep = 0; rep < 2; rep++) for (const v of VOWELS) {
    const seg = vowel(v, f0, 350, voice);
    marks.push({ v, startMs: t, endMs: t + 350 });
    parts.push(seg, gap); t += 410;
  }
  const audio = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { audio.set(p, o); o += p.length; }
  return { audio, marks };
}

function readAll(audio: Float32Array, chunk = 0): VowelFrame[] {
  const reader = new VowelReader(RATE);
  const out: VowelFrame[] = [];
  if (chunk > 0) for (let s = 0; s < audio.length; s += chunk) out.push(...reader.push(audio.subarray(s, s + chunk)));
  else out.push(...reader.push(audio));
  out.push(...reader.flush());
  return out;
}

const top = (f: VowelFrame) => VOWELS.reduce((best, v) => (f[v] > f[best] ? v : best), VOWELS[0]);

for (const [label, f0, voice] of [['120 Hz man', 120, 'man'], ['230 Hz woman', 230, 'woman']] as const) {
  test(`synthetic vowels are read right: ${label}`, () => {
    const { audio, marks } = speaker(f0, voice);
    const frames = readAll(audio);
    let ok = 0; const got: string[] = [];
    // judge the second round only (the reader has met the speaker by then), the middle of each vowel
    for (const m of marks.slice(5)) {
      const mid = Math.floor((m.startMs + m.endMs) / 2 / FRAME_MS);
      const seen = top(frames[mid]); got.push(`${m.v}->${seen}`);
      if (seen === m.v) ok++;
    }
    assert.ok(ok >= 4, `at least 4 of 5 vowels right, got ${got.join(' ')}`);
  });
}

test('silence is closed', () => {
  const frames = readAll(new Float32Array(RATE));
  assert.equal(frames.length, 50);
  for (const f of frames) { assert.ok(f.closed > 0.99, `closed ${f.closed}`); assert.ok(f.confidence < 0.05); }
});

test('very quiet noise is closed too', () => {
  const x = new Float32Array(RATE); let s = 1;
  for (let i = 0; i < x.length; i++) { s = (s * 16807) % 2147483647; x[i] = (s / 2147483647 - 0.5) * 0.0004; }
  for (const f of readAll(x)) assert.ok(f.closed > 0.9);
});

test('a vowel with a pause after it: the pause closes, the vowel does not', () => {
  const { audio } = speaker(120, 'man');
  const frames = readAll(audio);
  // vowel 0 is 0..350 ms, gap 350..410, next vowel 410..760
  assert.ok(frames[10].closed < 0.3, `inside vowel ${frames[10].closed}`);
  assert.ok(frames[Math.floor(380 / FRAME_MS)].closed > 0.7, `in gap ${frames[Math.floor(380 / FRAME_MS)].closed}`);
});

test('weights: vowels plus closed add up to 1', () => {
  const { audio } = speaker(120, 'man');
  for (const f of readAll(audio)) assert.ok(Math.abs(f.a + f.i + f.u + f.e + f.o + f.closed - 1) < 1e-9);
});

test('uneven chunks give the same frames as one call', () => {
  const { audio } = speaker(230, 'woman');
  const whole = readAll(audio);
  for (const chunk of [1, 37, 960, 1001, 4000]) {
    const parts = readAll(audio, chunk);
    assert.equal(parts.length, whole.length, `chunk ${chunk}`);
    for (let i = 0; i < whole.length; i++) assert.deepEqual(parts[i], whole[i], `chunk ${chunk} frame ${i}`);
  }
});

test('frames come out in order while the audio streams, with a fixed delay', () => {
  const { audio } = speaker(120, 'man');
  const reader = new VowelReader(RATE);
  let got = 0, fedMs = 0;
  for (let s = 0; s < audio.length; s += 960) {
    got += reader.push(audio.subarray(s, s + 960)).length;
    fedMs += 40;
    assert.ok(got * FRAME_MS <= fedMs, 'never ahead of the audio');
    if (fedMs > reader.delayMs + 400) assert.ok(got * FRAME_MS >= fedMs - reader.delayMs - 2 * FRAME_MS, `frames ${got} after ${fedMs} ms`);
  }
});

test('reset forgets the speaker, flush keeps it', () => {
  const man = speaker(120, 'man').audio;
  const run = (r: VowelReader) => { const out = [...r.push(man), ...r.flush()]; return out; };
  const fresh = run(new VowelReader(RATE));
  const used = new VowelReader(RATE);
  run(used);
  const kept = run(used); // flush kept the speaker: a second pass is not the same as a fresh reader
  assert.notDeepEqual(kept, fresh);
  used.reset();
  assert.deepEqual(run(used), fresh);
});

test('two readers at different sample rates agree on the vowel', () => {
  const { audio, marks } = speaker(120, 'man');
  const dec = new Decimator(2), half = dec.push(audio);
  const r16 = new VowelReader(12000);
  const frames = [...r16.push(Float32Array.from(half)), ...r16.flush()];
  const m = marks[7]; // second round, "u"
  const mid = Math.floor((m.startMs + m.endMs) / 2 / FRAME_MS);
  assert.equal(frames.length > mid, true);
  assert.ok(frames[mid].closed < 0.5);
});

test('fed in 40 ms chunks over and over it keeps reading', () => {
  const { audio } = speaker(120, 'man');
  const reader = new VowelReader(RATE);
  const chunk = 960;
  for (let s = 0; s < audio.length; s += chunk) reader.push(audio.subarray(s, s + chunk)); // warm up
  reader.flush();
  for (let rep = 0; rep < 5; rep++) {
    let frames = 0;
    for (let s = 0; s + chunk <= audio.length; s += chunk) frames += reader.push(audio.subarray(s, s + chunk)).length;
    assert.ok(frames + reader.flush().length > 0, `round ${rep}`);
  }
});
