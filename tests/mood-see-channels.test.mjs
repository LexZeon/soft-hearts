// The photo booth's numbers (scripts/dev/mood-see/channels.mjs): a wrong sign or a swing of nothing would make the whole table lie.
import assert from 'node:assert/strict';
import test from 'node:test';
import { against, angles, channelsOf, quantile, tallOf } from '../scripts/dev/mood-see/channels.mjs';

const RAD = Math.PI / 180, about = (axis, deg) => [0, 1, 2].map(i => (i === axis ? Math.sin(deg * RAD / 2) : 0)).concat(Math.cos(deg * RAD / 2));
const near = (got, want, what) => assert.ok(Math.abs(got - want) < 0.05, `${what}: ${got}, wanted ${want}`);

test('mood-see angles: down, her left and her right shoulder are plus', () => {
  near(angles(about(0, 12)).pitch, 12, 'head down'); near(angles(about(1, 20)).yaw, 20, 'to her left'); near(angles(about(2, 7)).roll, 7, 'a tilt');
});

/** A made-up take: `pitch` head down (deg), wobbling by `wobble`; hips swinging over the feet by `sway` (per mille of her height) once every `every` s. */
function rows({ pitch = 0, wobble = 1, sway = 0, every = 4, chest = 0 }) {
  const none = [0, 0, 0, 1];
  return Array.from({ length: 721 }, (_, i) => {
    const t = i / 60, x = sway / 1000 * 1.13 * 1.4 * Math.sin(t / every * 2 * Math.PI);
    return { t: t * 1000, m: { brow: 0.2 }, f: { closure: 0.1, blink: i % 240 < 6 ? 1 : 0, blush: 0, primary: 'calm' }, b: { head: [0, 1.4, 0, ...about(0, pitch + wobble * Math.sin(t * 3))], neck: [0, 1.3, 0, ...none], chest: [0, 1.1, 0, ...about(0, chest)], hips: [x, 0.8, 0, ...none],
      armL: [0.1, 1.2, 0, ...none], armR: [-0.1, 1.2, 0, ...none], footL: [0.1, 0, 0, ...none], footR: [-0.1, 0, 0, ...none] } };
  });
}

test('mood-see against calm: a drop is read in degrees and in times her own swing', () => {
  const calm = channelsOf(rows({})), sad = channelsOf(rows({ pitch: 10, chest: 5 })), got = against(sad, [calm, calm]);
  near(got.headPitch.diff, 10, 'the drop'); near(got.chestPitch.diff, 5, 'the back');
  assert.ok(got.headPitch.times > 9 && got.headPitch.times < 12, `about ten times a swing of one degree: ${got.headPitch.times}`);
  assert.ok(Number.isFinite(got.chestPitch.times), 'a channel that is still in calm has a least swing, never an endless ratio');
  assert.equal(against(calm, [calm]).headPitch.times, 0);
});

test('mood-see: takes of calm that lie apart widen what counts as ordinary', () => {
  const calms = [channelsOf(rows({ pitch: -4 })), channelsOf(rows({})), channelsOf(rows({ pitch: 4 }))], got = against(channelsOf(rows({ pitch: 4 })), calms);
  assert.ok(got.headPitch.times <= 1.05, `inside what calm does by itself: ${got.headPitch.times}`);
});

test('mood-see paces: weight changes and blinks a minute', () => {
  const still = channelsOf(rows({})), moving = channelsOf(rows({ sway: 12, every: 4 }));
  assert.equal(still.pace.shifts, 0); assert.ok(moving.pace.shifts >= 25 && moving.pace.shifts <= 30, `${moving.pace.shifts} a minute`);
  assert.ok(moving.pace.blinks >= 15 && moving.pace.blinks <= 21, `${moving.pace.blinks}`);
  assert.equal(quantile([3, 1, 2], 0.5), 2);
});

test('mood-see: she is shorter only against her calm height', () => {
  const calm = rows({}), low = rows({}).map(r => ({ ...r, b: { ...r.b, head: [r.b.head[0], 1.37, ...r.b.head.slice(2)] } })), tall = tallOf(calm);
  const got = against(channelsOf(low, tall), [channelsOf(calm, tall)]).height.diff;
  near(got, 0.03 / (1.4 * 1.13) * 1000, 'per mille of her height');
});
