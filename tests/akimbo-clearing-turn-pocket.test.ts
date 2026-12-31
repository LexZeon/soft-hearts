// AKIMBO7 F39 (fixed in AKIMBO8): clearingTurn checked only the two ends of its padded range and then halved, assuming "inside at the
// near end, clear from some turn on". With both ends inside her and a clearing stretch between them (a wide hip, a coat pocket, a belt
// buckle could do it) it returned the far end, still inside. It now samples the range and halves the first crossing from inside to clear.
import assert from 'node:assert/strict';
import test from 'node:test';
import { clearingTurn } from '../src/initiative/thumb-wrap';

test('a clearing turn between the bounds is found even when the far bound is inside her again', () => {
  // Inside her beyond ±0.3 rad, clear within it: both ends of [-1, 1] are inside, the middle is clear.
  const at = (_i: number, t: number) => ({ short: Math.abs(t) < 0.3 ? -0.1 : 0.1 });
  const t = clearingTurn(1, () => true, at, -1, 1);
  assert.ok(t > -0.31 && t <= 0, `clearingTurn returned ${t.toFixed(3)} rad, not the near edge of the clearing stretch`);
  assert.ok(at(0, t).short <= 0, `the point is still ${at(0, t).short.toFixed(3)} inside her at ${t.toFixed(3)} rad`);
  assert.ok(at(0, -2).short > 0 && at(0, 2).short > 0, 'both padded ends really are inside her');
});

test('the first crossing, not just any clear turn: a nearer clear stretch wins', () => {
  // Clear only in (-0.9, -0.6) and (0.4, 0.6): the first from the low end is the negative one.
  const at = (_i: number, t: number) => ({ short: (t > -0.9 && t < -0.6) || (t > 0.4 && t < 0.6) ? -0.1 : 0.1 });
  const t = clearingTurn(1, () => true, at, -1, 1);
  assert.ok(t > -0.91 && t < -0.55, `clearingTurn returned ${t.toFixed(3)}, not the first clear stretch`);
});

test('the two ends still behave: clear at the near end returns it; inside throughout returns the far end', () => {
  assert.ok(Math.abs(clearingTurn(1, () => true, () => ({ short: -0.1 }), -1, 1) + 1) < 0.01, 'clear at the near end: it, softly');
  const inside = (_i: number, t: number) => ({ short: 0.1 + 0.01 * Math.abs(t) });
  assert.ok(clearingTurn(1, () => true, inside, -1, 1) > 0.9, 'no turn clears her: the far end (settleDigit lifts the hand)');
});
