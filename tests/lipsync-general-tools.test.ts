// I-286 general calibration: the pure tools (viseme policy, DTW label transfer, constructed material, time warp, weighted fit).
// Nothing here reads .local data or calls Fish.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain .mjs next to the scripts, no types
import * as policy from '../scripts/voice/lipsync-eval/viseme-policy.mjs';
// @ts-expect-error plain .mjs
import * as core from '../scripts/voice/lipsync-eval/score-core.mjs';
// @ts-expect-error plain .mjs
import * as dtw from '../scripts/voice/lipsync-eval/dtw.mjs';
// @ts-expect-error plain .mjs
import * as warp from '../scripts/voice/lipsync-eval/time-warp.mjs';
// @ts-expect-error plain .mjs
import * as material from '../scripts/voice/lipsync-eval/fish-material.mjs';
// @ts-expect-error plain .mjs
import { weightedLda } from '../scripts/voice/lipsync-eval/general-fit.mjs';
// @ts-expect-error plain .mjs
import { consensus, gateSilence } from '../scripts/voice/lipsync-eval/build-fish-set.mjs';

test('viseme 1 is split by phoneme: ae, ah, ax; legacy keeps all OPEN, strict skips ax (ae and ah stay OPEN: low vowels)', () => {
  const visemes = [[0, 0, 100, 1], [100, 1, 80, 1], [200, 1, 80, 1], [300, 1, 80, 1], [400, 2, 80, 0]];
  const phonemes = ['0|100|\u0007|0', '100|80|\u000b|0', '200|80|\f|0', '300|80|\u000f|0', '400|80|\n|0']; // ae (11), ah (12), ax (15), aa (10)
  const ids = policy.refineSapiVisemes(visemes, phonemes, 'en').map((v: number[]) => v[1]);
  assert.deepEqual(ids, [0, policy.AE, policy.AH, policy.AX, 2]);
  const legacy = policy.classOfPolicy('legacy'), strict = policy.classOfPolicy('strict');
  for (const id of [policy.AE, policy.AH, policy.AX]) assert.deepEqual(legacy(id), { cls: 'OPEN', vowel: true });
  assert.deepEqual(strict(policy.AE), { cls: 'OPEN', vowel: true });
  assert.deepEqual(strict(policy.AH), { cls: 'OPEN', vowel: true });
  assert.deepEqual(strict(policy.AX), { cls: null, vowel: false });
  assert.deepEqual(strict(21), core.visemeClass(21)); // everything else is as before
  assert.throws(() => policy.classOfPolicy('nope'));
});

test('another language keeps viseme 1 as one unlabelled mid vowel: OPEN in legacy, not scored in strict', () => {
  const ids = policy.refineSapiVisemes([[0, 1, 50, 0]], [], 'zh').map((v: number[]) => v[1]);
  assert.deepEqual(ids, [policy.ZH_MID]);
  assert.equal(policy.classOfPolicy('legacy')(policy.ZH_MID).cls, 'OPEN');
  assert.equal(policy.classOfPolicy('strict')(policy.ZH_MID).cls, null);
});

test('truthFrames takes the policy: the same timeline scores differently under strict', () => {
  const events = [[0, policy.AX, 0, 0], [100, policy.AE, 0, 0]];
  const legacy = core.truthFrames(events, 200, 20, 0, policy.classOfPolicy('legacy')), strict = core.truthFrames(events, 200, 20, 0, policy.classOfPolicy('strict'));
  assert.deepEqual(legacy.cls.slice(0, 3), ['OPEN', 'OPEN', 'OPEN']);
  assert.deepEqual(strict.cls.slice(0, 3), [null, null, null]);
  assert.equal(strict.cls[7], 'OPEN');
});

// a little "speech": three tone bursts of different pitch, so MFCC frames differ between the parts
const tone = (hz: number, ms: number, rate = 16000) => Float32Array.from({ length: (rate * ms) / 1000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / rate) * (0.5 + 0.5 * Math.sin((2 * Math.PI * 5 * i) / rate)));
const cat = (...parts: Float32Array[]) => { const o = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };

test('DTW carries labels across a different pace: the transferred switch lands where the sound switches', () => {
  const rate = 16000, sil = (ms: number) => new Float32Array((rate * ms) / 1000);
  const a = cat(sil(200), tone(400, 400), tone(1500, 400), tone(700, 300), sil(100));
  // the same sounds, slower in the middle and with a longer pause
  const b = cat(sil(350), tone(400, 700), tone(1500, 500), tone(700, 250), sil(300));
  const srcEvents = [[0, 0, 0, 0], [200, 2, 0, 0], [600, 6, 0, 0], [1000, 8, 0, 0], [1300, 0, 0, 0]];
  const ids = (v: number[][], n: number, hop: number, centre: number) => core.truthFrames(v, n * hop, hop, -(centre - hop / 2)).ids;
  const r = dtw.transferSentence(a, rate, srcEvents, b, rate, ids);
  const timeOf = (id: number) => { const f = r.ids.findIndex((x: number) => x === id); return f * 10 + 12.5; };
  assert.ok(Math.abs(timeOf(2) - 350) < 80, `first vowel starts near 350 ms, got ${timeOf(2)}`);
  assert.ok(Math.abs(timeOf(6) - 1050) < 120, `second near 1050 ms, got ${timeOf(6)}`);
  assert.ok(Math.abs(timeOf(8) - 1550) < 120, `third near 1550 ms, got ${timeOf(8)}`);
  assert.ok(r.events.length >= 5);
});

test('a time warp is monotone, invertible and moves events with the audio', () => {
  const knots = warp.makeWarp(3000, 7);
  assert.equal(knots[0][0], 0); assert.ok(knots.every((k: number[], i: number) => i === 0 || (k[0] > knots[i - 1][0] && k[1] > knots[i - 1][1])));
  for (const t of [0, 400, 1234, 2999]) assert.ok(Math.abs(warp.outToSrc(knots, warp.srcToOut(knots, t)) - t) < 1e-6);
  const audio = warp.warpAudio(new Float32Array(24000).fill(0.1), 24000, knots);
  assert.ok(Math.abs(audio.length - (knots[knots.length - 1][0] / 1000) * 24000) <= 1);
  const ev = warp.warpEvents([[1000, 2, 0, 0]], knots);
  assert.ok(Math.abs(ev[0][0] - warp.srcToOut(knots, 1000)) < 1e-9);
});

test('constructed lines: every line has the vowels of its text, the lists are fixed, and the truth follows the energy', () => {
  for (const lang of material.CONSTRUCTED_LANGS) {
    const lines = material.constructedLines(lang);
    assert.ok(lines.length >= 12, lang);
    assert.deepEqual(lines, material.constructedLines(lang)); // deterministic
    for (const l of lines) { assert.equal(l.tokens.length, 5); for (const t of l.tokens) assert.ok(material.VOWEL_CLASS[t.vowel], `${lang} ${t.syl}`); }
  }
  assert.deepEqual(material.constructedLines('ja')[0].tokens.map((t: { vowel: string }) => t.vowel), ['a', 'i', 'u', 'e', 'o']);
  assert.equal(material.constructedLines('ja')[0].text, 'あ、い、う、え、お。');
  // five bursts separated by silence: five segments, steady parts labelled with the vowel
  const rate = 16000, burst = (amp: number) => Float32Array.from({ length: 4800 }, (_, i) => amp * Math.sin((2 * Math.PI * 200 * i) / rate));
  const gap = new Float32Array(2400), parts: Float32Array[] = [gap];
  for (let k = 0; k < 5; k++) parts.push(burst(0.3), gap);
  const db = material.stepDb(cat(...parts), rate);
  const tokens = ['a', 'i', 'u', 'e', 'o'].map((v) => ({ vowel: v }));
  const t = material.constructedTruth(db, tokens);
  assert.ok(t.ok, `segments ${t.segments}`);
  const truth = core.truthFrames(t.events, db.length * 10, 20);
  assert.equal(truth.ids[0], 0); // leading silence
  assert.ok(truth.ids.includes(2) && truth.ids.includes(6) && truth.ids.includes(8));
  // one syllable too few: not usable, and says so
  assert.equal(material.constructedTruth(db, tokens.slice(0, 4)).ok, false);
});

test('planFish: ids are unique, safe for the batch tool, and zh/en use the shared sentences while ja/es/ko use constructed lines', () => {
  const sentences = { zh: [{ text: '你好' }, { text: '再见' }], en: [{ text: 'hello' }] };
  const plan = material.planFish([{ key: 'zh-x', id: 'abc', lang: 'zh' }, { key: 'en-y', id: 'def', lang: 'en' }, { key: 'ja-z', id: 'ghi', lang: 'ja' }], sentences, { perVoice: 3 });
  assert.equal(new Set(plan.lines.map((l: { id: string }) => l.id)).size, plan.lines.length);
  for (const l of plan.lines) assert.match(l.id, /^[A-Za-z0-9._-]+$/);
  assert.equal(plan.lines.filter((l: { id: string }) => l.id.startsWith('zh-x')).length, 2);
  assert.equal(plan.meta.get('ja-z-ja-01').kind, 'constructed');
  assert.equal(plan.meta.get('en-y-en-01').kind, 'sentence');
});

test('consensus keeps a label only where every transfer agrees; silence gating follows the audio', () => {
  assert.deepEqual(consensus([[1, 2, 3, 4], [1, 2, 9, 4]]), [1, 2, 5, 4]);
  const rate = 8000, loud = Float32Array.from({ length: 1600 }, (_, i) => 0.4 * Math.sin(i / 3)), quiet = new Float32Array(1600);
  const audio = cat(quiet, loud, quiet);
  const ids = gateSilence(new Array(60).fill(2), audio, rate);
  assert.equal(ids[0], 0); assert.equal(ids[30], 2); assert.equal(ids[58], 0); // silent audio becomes silence whatever the label said
  const wrong = gateSilence(new Array(60).fill(0), audio, rate);
  assert.equal(wrong[30], 5); // loud audio labelled silence: skipped, not trusted
});

test('weighted discriminant: a voice that says more does not outweigh the others, and separable vowels are separated', () => {
  const rows: Record<string, number[][]> = { a: [], i: [], u: [], e: [], o: [] };
  const centre: Record<string, number[]> = { a: [2, 0], i: [-2, 0], u: [0, 2], e: [0, -2], o: [3, 3] };
  let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.3; };
  for (const v of Object.keys(rows)) for (let k = 0; k < 40; k++) rows[v].push([centre[v][0] + noise(), centre[v][1] + noise(), 1 / 40]);
  const c = weightedLda(rows, 0.01);
  const score = (x: number[], v: number) => c.w[v][0] * x[0] + c.w[v][1] * x[1] + c.b[v];
  ['a', 'i', 'u', 'e', 'o'].forEach((v, idx) => {
    const x = centre[v], best = [0, 1, 2, 3, 4].reduce((b, k) => (score(x, k) > score(x, b) ? k : b), 0);
    assert.equal(best, idx, `vowel ${v}`);
  });
});
