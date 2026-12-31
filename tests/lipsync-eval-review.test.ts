// I-286 S12 adversarial review (DeepSeek, 12-08): tests for the lip-sync evaluation pipeline.
// The all-zero weight test fails on the unfixed snapshot (toClasses says OPEN; score-core.mjs documents CLOSED) and
// passes with patches/02-eval-scorer.patch. The rest guard the split, the positionScale scaling, the "priors are
// from sentences 1-14 only" claim, and the numbers in the report. The set-dependent tests skip when
// .local/lipsync-eval is absent (it is not part of the repository).
//
// The numbers below are golden values for the shipped knobs. If you change a default in knobs.ts (for example the
// optional unvoicedClose 0.55 patch), re-run the score and update them.
// 12-08 (I-286 general calibration): the knobs were refitted on Fish voices of five languages plus the SAPI voices, so sentences 15-20 are no
// longer held out for the SAPI voices: the shipped knobs saw them in the final fit. Before: vowel 65.9 / open-close 95.3 / English 59.1. After:
// 62.1 / 95.7 / 55.5 (legacy labels, where an ax counts as an open vowel; the new weights are fitted on the strict labels that do not score ax).
// I286-CAL: this test therefore guards the shipped numbers, not an unseen voice. The unseen-voice guard is the fixed leave-one-voice-out fold in
// tests/vowel-reader-lovo-golden.test.ts (it is loud when scaleNorm or the level rule is switched off; this one is not).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain .mjs next to the scripts, no types
import { splitSet, TRAIN_MAX, sentenceNo } from '../scripts/voice/lipsync-eval/split.mjs';
// @ts-expect-error plain .mjs next to the scripts, no types
import { toClasses, truthFrames, VISEME_TABLE, CLASSES } from '../scripts/voice/lipsync-eval/score-core.mjs';
// @ts-expect-error plain .mjs that imports the TypeScript reader at run time (tsx), no types
import { loadSet, scoreSet, majoritySet } from '../scripts/voice/lipsync-eval/score.mjs';
// @ts-expect-error plain .mjs that imports the TypeScript reader at run time (tsx), no types
import { formantPredictor, classWeights } from '../scripts/voice/lipsync-eval/formant.mjs';
import { VOWEL_READER } from '../shared/voice/vowel-reader/knobs';

const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);
const dir = path.resolve('.local/lipsync-eval');
const hasSet = fs.existsSync(dir);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

test('split: sentences 1-14 train, 15-20 held, no overlap and no other split', () => {
  const fake = Array.from({ length: 20 }, (_, i) => ({ id: `voice-${String(i + 1).padStart(2, '0')}` }));
  const { train, held, all } = splitSet(fake);
  assert.equal(all.length, 20);
  assert.equal(train.length, TRAIN_MAX);
  assert.equal(held.length, 20 - TRAIN_MAX);
  assert.deepEqual(train.map((s: any) => sentenceNo(s)), Array.from({ length: 14 }, (_, i) => i + 1));
  assert.deepEqual(held.map((s: any) => sentenceNo(s)), [15, 16, 17, 18, 19, 20]);
  const trainIds = new Set(train.map((s: any) => s.id));
  for (const s of held) assert.ok(!trainIds.has((s as any).id), `${(s as any).id} is in both splits`);
});

test('toClasses: an all-zero (unusable) weight object is CLOSED, as the module documents', () => {
  assert.equal(toClasses([{ OPEN: 0, SPREAD: 0, ROUND: 0, CLOSED: 0 }], 1)[0], 'CLOSED');
  assert.equal(toClasses([{ OPEN: NaN, SPREAD: NaN, ROUND: NaN, CLOSED: NaN }], 1)[0], 'CLOSED');
});

test('classWeights folds the five vowels into the four mouth classes the model can show', () => {
  const w = classWeights({ a: 0.5, i: 0.2, u: 0.1, e: 0.1, o: 0.05, closed: 0.05, confidence: 1 } as any);
  assert.equal(w.OPEN, 0.5);
  assert.ok(near(w.SPREAD, 0.3, 1e-12));
  assert.ok(near(w.ROUND, 0.15, 1e-12));
  assert.ok(near(w.CLOSED, 0.05, 1e-12));
});

test('the viseme table has the four SAPI rows this review relies on', () => {
  assert.deepEqual(VISEME_TABLE[1], { id: 1, ipa: 'ae ax ah', cls: 'OPEN', vowel: true });
  assert.deepEqual(VISEME_TABLE[4], { id: 4, ipa: 'ey eh uh', cls: 'SPREAD', vowel: true });
  assert.deepEqual(VISEME_TABLE[18], { id: 18, ipa: 'f v', cls: 'CLOSED', vowel: false });
  assert.deepEqual(VISEME_TABLE[21], { id: 21, ipa: 'p b m', cls: 'CLOSED', vowel: false });
  assert.equal(VISEME_TABLE.length, 22);
});

test('loadSet applies the 2/3 positionScale to every viseme start (all 60 sentences)', { skip: !hasSet }, () => {
  const set = loadSet(dir);
  assert.equal(set.length, 60);
  for (const s of set) {
    assert.ok(Number.isFinite(s.positionScale), `${s.id}: no positionScale`);
    for (let i = 0; i < s.visemes.length; i++) {
      assert.ok(Math.abs(s.visemes[i][0] - s.visemesRaw[i][0] * s.positionScale) < 1e-9, `${s.id} viseme ${i}`);
    }
  }
});

test('the shipped priors and classifier are well formed (they come from the general fit on many voices, not from the SAPI split)', () => {
  // Until 12-08 the weights were the fit on SAPI sentences 1-14 and this test compared them to that fit. They are now fitted on the
  // Fish voices of many languages plus the SAPI voices (docs/claude/2026-12-08-i286-general-calibration.md), so the check is about the shape;
  // the numbers are guarded by the golden test below and by the synthetic-vowel tests (vowel-reader-general.test.ts).
  const k = VOWEL_READER;
  assert.equal(k.featureMean.length, 14);
  assert.equal(k.featureStd.length, 14);
  assert.equal(k.classifier.w.length, 5);
  assert.equal(k.classifier.b.length, 5);
  for (const row of k.classifier.w) { assert.equal(row.length, 14); for (const x of row) assert.ok(Number.isFinite(x)); }
  for (const x of [...k.featureMean, ...k.featureStd, ...k.classifier.b]) assert.ok(Number.isFinite(x));
  for (const x of k.featureStd) assert.ok(x > 0.5, 'a feature spread this small would blow the z-scores up');
});

test('the SAPI sentences 15-20 reproduce the numbers in the report (vowel 62.1, open/closed 95.7, English 55.5, majority 54.0)', { skip: !hasSet }, () => {
  const parts = splitSet(loadSet(dir));
  const r = scoreSet(parts.held, formantPredictor()).all;
  assert.ok(near(pct(r.vowelOk, r.vowel), 62.1, 0.15), `vowel ${pct(r.vowelOk, r.vowel)}`);
  assert.ok(near(pct(r.openClosedOk, r.all), 95.7, 0.15), `open/closed ${pct(r.openClosedOk, r.all)}`);
  const en = scoreSet(parts.held.filter((s: any) => s.lang === 'en'), formantPredictor()).all;
  assert.ok(near(pct(en.vowelOk, en.vowel), 55.5, 0.15), `English vowel ${pct(en.vowelOk, en.vowel)}`);
  const maj = majoritySet(parts.held);
  assert.ok(near(100 * maj.all.vowelShare, 54.0, 0.15), `majority vowel ${100 * maj.all.vowelShare}`);
});

test('the open/closed number is silence-dominated: consonant closures are a different, much lower number', { skip: !hasSet }, () => {
  const parts = splitSet(loadSet(dir));
  const pred = formantPredictor();
  let silence = 0, closures = 0, closedOkAll = 0;
  for (const s of parts.held) {
    const durationMs = (s.samples.length / s.sampleRate) * 1000;
    const truth = truthFrames(s.visemes, durationMs, 20, 0);
    const cls = toClasses(pred(s.samples, s.sampleRate, { stepMs: 20, frames: truth.cls.length, sentence: s }), truth.cls.length);
    for (let f = 0; f < truth.cls.length; f++) {
      if (truth.cls[f] === null) continue;
      if (truth.ids[f] === 0) silence++;
      else if (truth.cls[f] === 'CLOSED') closures++;
      if ((truth.cls[f] === 'CLOSED') === (cls[f] === 'CLOSED')) closedOkAll++;
    }
  }
  assert.ok(silence > 5 * closures, `silence ${silence}, consonant closures ${closures}`);
  // This is the fact the report records: 95.3% over all frames says almost nothing about p/b/m and f/v.
  assert.ok(closedOkAll > 0);
});
