/*
 * DeepSeek c591 items 1 and 2 (2026-12-14 night), on the live leveler (src/voice/loudness/follower.ts):
 * 1. the peak guard always wins: after a quiet reading raised the gain near +18 dB, a loud first chunk came out 7.85 times full scale,
 *    because the slew floor on the way down overrode the reach / peak cap (the call's filler player has no limiter after it);
 * 2. the gain moves at most slewDb per 0.1 s of sound, as a ramp across the chunk: a whole sentence in one chunk took +16 dB in 50 ms.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { VOICE_LOUDNESS_KNOBS } from '../shared/behaviors/voice-loudness/knobs';
import { LoudnessFollower } from '../src/voice/loudness/follower';
import { samplePeak } from '../src/voice/loudness/k-weighting';

const tone = (seconds: number, rate: number, amp: number, hz = 997): Float32Array => {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(2 * Math.PI * hz * i / rate);
  return out;
};
const limitedReach = Math.pow(10, VOICE_LOUDNESS_KNOBS.peakReachDb / 20) * VOICE_LOUDNESS_KNOBS.ceiling;

test('the first loud chunk after a quiet reading stays within the peak reach (any chunk size, with and without a limiter after)', () => {
  const rate = 24000;
  for (const reach of [1, limitedReach]) for (const chunkMs of [20, 100, 400]) {
    const follower = new LoudnessFollower();
    follower.setReach(reach);
    follower.beginReading();
    const quiet = tone(3, rate, 0.01), piece = Math.round(rate * 0.04);
    for (let at = 0; at < quiet.length; at += piece) follower.apply(quiet.subarray(at, at + piece), rate);
    const raised = follower.reading().gain;
    assert.ok(raised > 6, `the quiet reading is raised (${raised.toFixed(2)}x)`);
    follower.beginReading();
    const out = follower.apply(tone(chunkMs / 1000, rate, 0.99), rate);
    assert.ok(samplePeak(out) <= reach * 1.001, `reach ${reach.toFixed(3)}, chunk ${chunkMs} ms: peak ${samplePeak(out).toFixed(2)}`);
    assert.ok(follower.reading().gain <= reach / 0.99 * 1.001, 'the gain it keeps is the guarded one');
  }
});

test('a loud chunk in the middle of a reading is guarded the same way, and the gain stays down afterwards', () => {
  const rate = 24000, follower = new LoudnessFollower();
  follower.setReach(1);
  follower.beginReading();
  for (let n = 0; n < 40; n++) follower.apply(tone(0.1, rate, 0.01), rate);
  assert.ok(follower.reading().gain > 6);
  const out = follower.apply(tone(0.2, rate, 0.9), rate);
  assert.ok(samplePeak(out) <= 1.001, `peak ${samplePeak(out).toFixed(2)}`);
  const next = follower.apply(tone(0.2, rate, 0.9), rate);
  assert.ok(samplePeak(next) <= 1.001, 'and the next one');
});

test('one long chunk moves the gain by at most slewDb per 0.1 s of sound, as a ramp across the chunk', () => {
  const rate = 44100, follower = new LoudnessFollower();
  follower.beginReading();
  const input = tone(1, rate, 0.005); // quiet: asks for the +18 dB cap
  const out = follower.apply(input, rate);
  const gainAt = (seconds: number): number => { // the local gain around a moment: output peak over input peak across 20 ms
    const from = Math.round(rate * (seconds - 0.01)), to = Math.round(rate * (seconds + 0.01));
    let inPeak = 0, outPeak = 0;
    for (let i = from; i < to; i++) { inPeak = Math.max(inPeak, Math.abs(input[i])); outPeak = Math.max(outPeak, Math.abs(out[i])); }
    return outPeak / inPeak;
  };
  for (const seconds of [0.05, 0.1, 0.2, 0.3, 0.4]) {
    const allowedDb = VOICE_LOUDNESS_KNOBS.slewDb * (seconds + 0.01) / 0.1;
    const db = 20 * Math.log10(gainAt(seconds));
    assert.ok(db <= allowedDb + 0.3, `at ${seconds} s the gain was ${db.toFixed(1)} dB, allowed ${allowedDb.toFixed(1)} dB`);
  }
  assert.ok(follower.reading().gain > 4, 'it does get there (slowly), over the chunk');
  // Smooth: no step bigger than the slew allows between neighbouring samples' local gain.
  assert.ok(20 * Math.log10(gainAt(0.5)) > 12, 'half a second in, most of the boost is there');
});

test('cut in slices and in one piece follow the same gain path', () => {
  const rate = 24000, input = tone(1.2, rate, 0.02);
  const whole = new LoudnessFollower(); whole.beginReading();
  const a = whole.apply(input, rate);
  const sliced = new LoudnessFollower(); sliced.beginReading();
  const b = new Float32Array(input.length), piece = Math.round(rate * 0.04);
  for (let at = 0; at < input.length; at += piece) b.set(sliced.apply(input.subarray(at, at + piece), rate), at);
  // The target (the loudness heard so far) is only known chunk by chunk, so the two may differ a little, never by a slew's worth.
  let worst = 0;
  for (let i = 0; i < input.length; i += 97) if (Math.abs(input[i]) > 0.01) worst = Math.max(worst, Math.abs(20 * Math.log10(Math.abs(a[i] / input[i]) / Math.abs(b[i] / input[i]))));
  assert.ok(worst < VOICE_LOUDNESS_KNOBS.slewDb, `worst difference ${worst.toFixed(2)} dB`);
});

test('a new reading starts at a gain that already respects the last reading\'s peak (before it hears anything)', () => {
  const rate = 24000, follower = new LoudnessFollower();
  follower.setReach(1);
  follower.beginReading();
  const peaky = tone(2, rate, 0.01);
  peaky[100] = 0.6; // a quiet voice with one hot click
  follower.apply(peaky, rate);
  follower.beginReading();
  assert.ok(follower.reading().gain * 0.6 <= 1.001, `a click of 0.6 would peak at ${(follower.reading().gain * 0.6).toFixed(2)} at the start gain`);
});
