// I-306: the one reading of her present mood every feature takes (shared/mood/reading.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gain, liftOf, herMoodNow, sleepyOf, type HerMoodSource } from '../shared/mood';
import { peekMoodFrom } from '../electron/unbound/peek';

const base = { D: 60, O: 70, E: 45, N: 40, C: 35 };
const view = (values: Partial<typeof base> = {}, more: Partial<{ boredom: number; longing: number; A: number }> = {}): HerMoodSource => ({
  snapshot: { values: { ...base, ...values }, boredom: more.boredom ?? 0, longing: more.longing ?? 0 },
  parameters: { baseline: base, evidence: { level: 1 } }, fatigue: { A: more.A ?? 0.1, sleeping: false } });

test('at her own baseline she reads as usual, whatever the card says', () => {
  const now = herMoodNow(view())!;
  assert.deepEqual([now.D, now.O, now.E, now.N, now.C], [50, 50, 50, 50, 50]);
  assert.equal(gain(liftOf(now, 'O'), 0.3, 0.8, 1.2), 1);
  assert.equal(sleepyOf(now), 0);
});

test('sleepiness, boredom and longing are part of the reading', () => {
  const now = herMoodNow(view({}, { boredom: 90, longing: 70, A: 0.8 }))!;
  assert.deepEqual([now.A, now.B, now.M], [0.8, 90, 70]);
  assert.equal(sleepyOf(now), 1);
  assert.equal(sleepyOf({ A: 0.525 }).toFixed(3), '0.500');
});

test('a gain follows her and stays within its limits', () => {
  const close = herMoodNow(view({ O: 100 }))!, low = herMoodNow(view({ D: 0 }))!;
  assert.equal(liftOf(close, 'O'), 1);
  assert.equal(liftOf(low, 'D'), -1);
  assert.equal(gain(liftOf(close, 'O'), 0.5, 0.8, 1.2), 1.2);
  assert.equal(gain(liftOf(low, 'D'), 0.1, 0.8, 1.2), 0.9);
});

test('nothing to read is nothing changed; a broken number is her usual', () => {
  assert.equal(herMoodNow(null), null);
  assert.equal(liftOf(null, 'O'), 0);
  assert.equal(gain(liftOf(null, 'O'), 0.5, 0.8, 1.2), 1);
  assert.equal(herMoodNow(view({ O: Number.NaN }))!.O, 50);
});

test('the full-screen director reads the very same numbers', () => {
  const one = view({ O: 88, C: 60 }, { boredom: 30, longing: 12, A: 0.5 });
  assert.deepEqual(peekMoodFrom(one), herMoodNow(one));
});

test('a card baseline at the very end of the scale (broken: cards hold 5 to 95) still reads as her usual, never NaN', () => {
  for (const extreme of [0, 100]) {
    const all = { D: extreme, O: extreme, E: extreme, N: extreme, C: extreme };
    const now = herMoodNow({ snapshot: { values: all, boredom: 0, longing: 0 }, parameters: { baseline: all, evidence: { level: 1 } } })!;
    assert.deepEqual([now.D, now.O, now.E, now.N, now.C], [50, 50, 50, 50, 50], `baseline ${extreme}`);
  }
});
