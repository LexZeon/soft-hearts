// AKIMBO7 F38 (fixed in AKIMBO8): src/initiative/thumb-wrap.ts solved the thumb's own curl with fit-math.ts solveTurn (three linear
// Newton passes), the solver the same round replaced with clearingTurn for the thumb's *root* because the curve is not linear. Its bounds
// are [least, most]; solveTurn starts at 0 (outside them) and clamps to `least` whenever the point is still inside there, so where a
// little more curl (e.g. 34°) would clear it stops at 30° and leaves the point inside; and where `least` is already clear it curls on
// toward `most` for no reason. `settleDigit` then lifts the whole hand by the leftover instead of choosing the right curl.
//
// The fix checks the points at the curl it chooses: the first curl in [least, most] that clears every moved point, else `least`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { THUMB_WRAP, thumbWrap } from '../src/initiative/thumb-wrap';
import type { DigitShape } from '../src/initiative/digit-shape';

// A thumb with one joint past its root and one point that asks (point 0 is at the root and does not move with the wrap).
const digit = { wrap: [{ share: 1 }], points: [{}, {}] } as unknown as DigitShape;

test('the thumb curls past its least bound where more curl is what clears her', () => {
  // short = 0.3 - 0.5 * wrap: inside at 30 degrees; `most` clears, so the most curl is taken (as far as her front leaves room).
  const at = (_i: number, _t: number, wrap: number) => ({ short: 0.3 - 0.5 * wrap, rate: -0.5 });
  const wrap = thumbWrap(digit, 0, at);
  assert.ok(wrap > THUMB_WRAP.least + 0.05, `the wrap is ${wrap.toFixed(3)} rad (least ${THUMB_WRAP.least.toFixed(3)}): it stopped at the least bound`);
  assert.ok(at(1, 0, wrap).short <= 0, `the wrapped point is still ${at(1, 0, wrap).short.toFixed(3)} palm lengths inside her`);
  // 0.66 rad is the least wrap of this curve that clears; anything up to `most` would also do.
  assert.ok(at(1, 0, 0.66).short <= 0 && 0.66 < THUMB_WRAP.most);
});

test('the most curl that clears is taken when `most` itself is inside her', () => {
  // Clear only between 0.8 and 1.0 rad: `least` and `most` are both inside, and the first clear from `most` down starts at 1.0.
  const at = (_i: number, _t: number, wrap: number) => ({ short: wrap > 0.8 && wrap < 1.0 ? -0.1 : 0.1, rate: 0.5 });
  const wrap = thumbWrap(digit, 0, at);
  assert.ok(wrap > 0.95 && wrap <= 1.0, `the wrap is ${wrap.toFixed(3)} rad, not the largest clearing curl near 1.0`);
  assert.ok(at(1, 0, wrap).short <= 0, 'and it clears her');
});

test('where no curl in [least, most] clears her, the least is chosen and the whole hand lifts (not the most)', () => {
  // Increasing inside her through [least, most]: no curl in range helps (round 7's old solver went to 1.078 rad).
  const short = (wrap: number) => 0.05 + 0.3 * (wrap / THUMB_WRAP.most) ** 2;
  const at = (_i: number, _t: number, wrap: number) => ({ short: short(wrap), rate: 0.6 * wrap / THUMB_WRAP.most ** 2 });
  const wrap = thumbWrap(digit, 0, at);
  assert.ok(Math.abs(wrap - THUMB_WRAP.least) < 1e-9, `the wrap is ${wrap.toFixed(3)} rad, not the least ${THUMB_WRAP.least.toFixed(3)}`);
  assert.ok(short(wrap) > 0, 'the point is still a little inside: settleDigit lifts the whole hand by it');
});

test('the most bound is checked, not chosen blindly when it is inside her (AKIMBO7 F38 case 2)', () => {
  // Clear below 0.81 rad, inside from there to `most`; round 7's solver went to 1.078 rad, where the point is 0.079 inside. The first
  // clear from `most` down is ~0.806, where the point is on her but not in her.
  const short = (wrap: number) => -0.1 + 0.3 * (wrap / THUMB_WRAP.most) ** 2;
  const at = (_i: number, _t: number, wrap: number) => ({ short: short(wrap), rate: 0.6 * wrap / THUMB_WRAP.most ** 2 });
  const wrap = thumbWrap(digit, 0, at);
  assert.ok(short(wrap) <= 0, `the wrap is ${wrap.toFixed(3)} rad, where the point is ${short(wrap).toFixed(3)} palm lengths inside her (the most bound was not checked)`);
  assert.ok(wrap > THUMB_WRAP.least + 0.1, `the wrap is ${wrap.toFixed(3)} rad, not the largest clearing curl (~0.81)`);
});

test('a thumb already clear at `least` curls on to `most` (as far as her front leaves room)', () => {
  const short = (wrap: number) => -0.05 - 0.5 * wrap;
  const at = (_i: number, _t: number, wrap: number) => ({ short: short(wrap), rate: -0.5 });
  const wrap = thumbWrap(digit, 0, at);
  assert.ok(Math.abs(wrap - THUMB_WRAP.most) < 1e-9, `the wrap is ${wrap.toFixed(3)} rad, not the most ${THUMB_WRAP.most.toFixed(3)}`);
  assert.ok(short(wrap) <= 0, 'and it does clear her');
});
