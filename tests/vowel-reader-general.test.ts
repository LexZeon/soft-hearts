// I-286 general calibration: the reader must work for any voice, so a voice that is simply a longer or shorter vocal tract must read
// the same vowels. No recorded data: synthetic vowels (impulse train through three resonators) whose formants are the textbook man's
// multiplied by 0.8 (a longer tract: a bigger man) and 1.2 (a shorter one: a child), at a fundamental that goes with it.
// The tests below do not depend on any file in .local.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VowelReader, VOWELS, FRAME_MS, type VowelFrame } from '../shared/voice/vowel-reader';

const RATE = 24000;
const MAN: Record<string, number[]> = {
  a: [730, 1090, 2440], i: [270, 2290, 3010], u: [300, 870, 2240], e: [530, 1840, 2480], o: [570, 840, 2410],
};

function vowel(name: string, f0: number, ms: number, scale: number): Float32Array {
  const n = Math.round((RATE * ms) / 1000), out = new Float64Array(n), period = RATE / f0;
  let next = 0;
  for (let i = 0; i < n; i++) if (i >= next) { out[i] = 1; next += period; }
  let prev = 0;
  for (let i = 0; i < n; i++) { prev = out[i] + 0.9 * prev; out[i] = prev; }
  MAN[name].forEach((f0k, k) => {
    const f = f0k * scale, bw = 60 + 30 * k, r = Math.exp((-Math.PI * bw) / RATE), c = 2 * r * Math.cos((2 * Math.PI * f) / RATE);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = out[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; out[i] = y; }
  });
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const res = new Float32Array(n); for (let i = 0; i < n; i++) res[i] = (0.3 * out[i]) / peak;
  return res;
}

/** The five vowels `rounds` times, 350 ms each, 60 ms of silence between. */
function speaker(scale: number, f0: number, rounds: number, order: string[] = [...VOWELS]) {
  const parts: Float32Array[] = [], marks: { v: string; startMs: number; endMs: number }[] = [], gap = new Float32Array(Math.round(RATE * 0.06));
  let t = 0;
  for (let r = 0; r < rounds; r++) for (const v of order) { parts.push(vowel(v, f0, 350, scale), gap); marks.push({ v, startMs: t, endMs: t + 350 }); t += 410; }
  const audio = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { audio.set(p, o); o += p.length; }
  return { audio, marks };
}

const top = (f: VowelFrame) => VOWELS.reduce((best, v) => (f[v] > f[best] ? v : best), VOWELS[0]);
const readAll = (audio: Float32Array) => { const r = new VowelReader(RATE); return [...r.push(audio), ...r.flush()]; };

/** Right vowels among the middle frames of the vowels in `marks`. */
function score(frames: VowelFrame[], marks: { v: string; startMs: number; endMs: number }[]) {
  let ok = 0; const got: string[] = [];
  for (const m of marks) { const seen = top(frames[Math.floor((m.startMs + m.endMs) / 2 / FRAME_MS)]); got.push(`${m.v}->${seen}`); if (seen === m.v) ok++; }
  return { ok, got: got.join(' ') };
}

for (const [label, scale, f0] of [['longer tract, formants x0.8', 0.8, 100], ['shorter tract, formants x1.2', 1.2, 260], ['child, formants x1.35', 1.35, 300]] as const) {
  test(`vowels are read right when the vocal tract is different: ${label}`, () => {
    const { audio, marks } = speaker(scale, f0, 3);
    const r = score(readAll(audio), marks.slice(5)); // the second and third round: the reader has met the voice
    assert.ok(r.ok >= 8, `at least 8 of 10 vowels right, got ${r.ok}: ${r.got}`);
  });
}

test('the same voice scaled 0.8 and 1.2 reads the same vowels in the first round too (no long warm-up needed)', () => {
  for (const [scale, f0] of [[0.8, 100], [1.2, 260]] as const) {
    const { audio, marks } = speaker(scale, f0, 1);
    const r = score(readAll(audio), marks);
    assert.ok(r.ok >= 3, `scale ${scale}: at least 3 of 5 in the very first round, got ${r.ok}: ${r.got}`);
  }
});
