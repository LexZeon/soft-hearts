/**
 * DeepSeek c592 item 3: a non-finite sample (NaN, Infinity) in a reading's PCM. Rule: it comes out as 0 and never enters a measurement
 * (peak, power, the K-weighting filter), so the rest of the reading is levelled as if it had not been there. Before: Infinity made the peak
 * cap 0 (the rest of the reading silent), NaN passed straight through, and a NaN inside the filter stayed there for good.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { LoudnessFollower } from '../src/voice/loudness/follower';
import { blockPowers, KWeighter, samplePeak } from '../src/voice/loudness/k-weighting';

const rate = 24000;
const tone = (seconds: number, amp: number) => {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(2 * Math.PI * 997 * i / rate);
  return out;
};
const rms = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); };

test('samplePeak and the filter leave non-finite samples out', () => {
  assert.equal(samplePeak([0.2, NaN, -0.5, Infinity, -Infinity]), 0.5);
  const weigher = new KWeighter(rate);
  for (const bad of [NaN, Infinity, -Infinity]) weigher.step(bad);
  const out = [...tone(0.05, 0.3)].map(v => weigher.step(v));
  assert.ok(out.every(Number.isFinite), 'a bad sample did not leave the filter state broken');
  const clean = blockPowers(tone(0.5, 0.3), rate), dirty = blockPowers((() => { const t = tone(0.5, 0.3); t[100] = NaN; t[300] = Infinity; return t; })(), rate);
  assert.ok(dirty.every(Number.isFinite), 'every block power stays a number');
  assert.ok(Math.abs(dirty[3] / clean[3] - 1) < 0.01, 'a block after the bad samples reads like the clean one');
});

test('a NaN or Infinity sample comes out as 0, nothing else passes the reach', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const follower = new LoudnessFollower();
    follower.setReach(1);
    follower.beginReading();
    const out = follower.apply(new Float32Array([0.1, 0.1, bad, 0.1, 0.1, 0.1, 0.1, 0.1]), rate);
    assert.equal(out[2], 0, `${bad} came out as ${out[2]}`);
    assert.ok(out.every(v => Number.isFinite(v) && Math.abs(v) <= 1.0001), [...out].map(String).join(', '));
    assert.ok(out[0] !== 0, 'the finite samples are still passed');
  }
});

test('one Infinity sample does not silence the rest of the reading: it is levelled as if the sample were absent', () => {
  const run = (poison: boolean) => {
    const follower = new LoudnessFollower();
    follower.setReach(1);
    follower.beginReading();
    const first = tone(0.2, 0.05);
    if (poison) { first[10] = Infinity; first[20] = NaN; }
    follower.apply(first, rate);
    const next = follower.apply(tone(0.5, 0.05), rate);
    return { next, gain: follower.reading().gain, lufs: follower.reading().lufs };
  };
  const clean = run(false), dirty = run(true);
  assert.ok(dirty.gain > 1, `the gain after the poisoned chunk is ${dirty.gain}`);
  assert.ok(Math.abs(rms(dirty.next) / rms(clean.next) - 1) < 0.02, `next chunk rms ${rms(dirty.next)} vs clean ${rms(clean.next)}`);
  assert.ok(Math.abs((dirty.lufs ?? 0) - (clean.lufs ?? 0)) < 0.3, `lufs ${dirty.lufs} vs ${clean.lufs}`);
});

test('a chunk of only non-finite samples is silence, and the reading goes on', () => {
  const follower = new LoudnessFollower();
  follower.setReach(1);
  follower.beginReading();
  const out = follower.apply(new Float32Array(2400).fill(NaN), rate);
  assert.ok(out.every(v => v === 0));
  const next = follower.apply(tone(0.5, 0.2), rate);
  assert.ok(next.some(v => Math.abs(v) > 0.05));
});
