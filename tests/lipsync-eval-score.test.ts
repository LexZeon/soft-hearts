// I-286 step 1: the lip-sync scorer's pure functions (scripts/voice/lipsync-eval/score-core.mjs). No audio, no SAPI.
import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error plain .mjs next to the scripts, no types
import * as core from '../scripts/voice/lipsync-eval/score-core.mjs';

test('the viseme table has all 22 SAPI visemes and only the four mouth classes', () => {
  assert.equal(core.VISEME_TABLE.length, 22);
  core.VISEME_TABLE.forEach((row: { id: number; cls: string | null }, i: number) => {
    assert.equal(row.id, i);
    assert.ok(row.cls === null || core.CLASSES.includes(row.cls));
  });
  assert.deepEqual(core.visemeClass(21), { cls: 'CLOSED', vowel: false }); // p b m
  assert.deepEqual(core.visemeClass(2), { cls: 'OPEN', vowel: true });     // aa
  assert.deepEqual(core.visemeClass(19), { cls: null, vowel: false });     // d t n: skipped
});

test('truthFrames holds a viseme until the next start; same-start events: the last one wins', () => {
  const t = core.truthFrames([[0, 0, 0, 0], [40, 2, 0, 0], [40, 6, 0, 0], [100, 21, 0, 0]], 160, 20);
  // frames centred at 10, 30, 50, 70, 90, 110, 130, 150
  assert.deepEqual(t.ids, [0, 0, 6, 6, 6, 21, 21, 21]);
  assert.deepEqual(t.cls, ['CLOSED', 'CLOSED', 'SPREAD', 'SPREAD', 'SPREAD', 'CLOSED', 'CLOSED', 'CLOSED']);
  assert.deepEqual(t.vowel, [false, false, true, true, true, false, false, false]);
});

test('agreement: skip frames are left out; vowel score counts vowel frames only; matrix rows are truth', () => {
  const truth = { cls: ['OPEN', 'ROUND', null, 'CLOSED', 'SPREAD'], vowel: [true, true, false, false, true], ids: [] };
  const a = core.agreement(truth, ['OPEN', 'OPEN', 'OPEN', 'CLOSED', 'SPREAD']);
  assert.equal(a.all, 4); assert.equal(a.allOk, 3);
  assert.equal(a.vowel, 3); assert.equal(a.vowelOk, 2);
  assert.equal(a.openClosedOk, 4); // OPEN/ROUND/SPREAD are all "not shut" for the open-or-shut score
  assert.equal(a.matrix.ROUND.OPEN, 1);
  const pooled = core.addAgreement(a, a);
  assert.equal(pooled.all, 8); assert.equal(pooled.matrix.ROUND.OPEN, 2);
});

test('a perfect predictor scores 100% and the majority class is the most common scored class', () => {
  const t = core.truthFrames([[0, 0, 0, 0], [200, 2, 0, 0], [300, 0, 0, 0]], 400, 20);
  const perfect = core.agreement(t, t.cls);
  assert.equal(perfect.allOk, perfect.all);
  assert.equal(perfect.vowelOk, perfect.vowel);
  const m = core.majority([t]);
  assert.equal(m.allClass, 'CLOSED'); assert.equal(m.vowelClass, 'OPEN');
  assert.ok(Math.abs(m.allShare - 0.75) < 1e-9); // 15 closed frames of 20 (the open vowel holds 200..300 ms)
});

test('toClasses accepts names and weight objects, and treats junk as CLOSED', () => {
  assert.deepEqual(core.toClasses(['OPEN', { OPEN: 0.1, ROUND: 0.7, SPREAD: 0.2, CLOSED: 0 }, 'nope', null], 5), ['OPEN', 'ROUND', 'CLOSED', 'CLOSED', 'CLOSED']);
});

test('timing: a prediction that changes 40 ms early gives a median offset of -40 ms; unmatched changes are not counted', () => {
  const truth = ['CLOSED', 'CLOSED', 'CLOSED', 'CLOSED', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'CLOSED', 'CLOSED'];
  const early = ['CLOSED', 'CLOSED', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'CLOSED', 'CLOSED', 'CLOSED', 'CLOSED'];
  const t = core.timing(truth, early, 20);
  assert.equal(t.truthChanges, 2); assert.equal(t.matched, 2);
  assert.equal(t.medianMs, -40); assert.equal(t.medianAbsMs, 40);
  const none = core.timing(truth, new Array(10).fill('CLOSED'), 20);
  assert.equal(none.matched, 0); assert.equal(none.medianMs, null);
});

test('fillSkips carries the previous class over skipped frames', () => {
  assert.deepEqual(core.fillSkips([null, 'OPEN', null, null, 'CLOSED', null]), ['OPEN', 'OPEN', 'OPEN', 'OPEN', 'CLOSED', 'CLOSED']);
});

test('alignmentCheck finds a known shift between a timeline and the audio energy', () => {
  const rate = 24000, samples = new Float32Array(rate); // 1 s of silence with a loud burst 300..600 ms
  for (let i = 0.3 * rate; i < 0.6 * rate; i++) samples[i] = 0.5 * Math.sin(i / 7);
  const visemes = [[0, 0, 0, 0], [200, 2, 0, 0], [500, 0, 0, 0]]; // the timeline puts the burst 100 ms too early
  const a = core.alignmentCheck(visemes, samples, rate, 20, 200);
  assert.equal(a.bestLagMs, 100);
  assert.ok(a.bestAgreement > a.agreementAtZero);
});
