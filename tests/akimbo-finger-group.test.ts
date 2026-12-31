// 叉腰 round five (docs/claude/2026-12-09-akimbo-round5.md): the four fingers stay together on her (src/initiative/finger-group.ts):
// none curls far past the least curled one, only ever by curling less (so nothing goes into her), smoothly, and the thumb is left alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { keepTogether } from '../src/initiative/finger-group';

const DEG = Math.PI / 180, SPREAD = 8 * DEG, SOFT = 2 * DEG;

test('a fan of fingers (One: the index straightened 12°, the little finger curled 35°) is brought within the spread, by curling less', () => {
  // Lifting terms: a larger lift curls less. Thumb first (not a finger), then index … little.
  const before = [0.5, 12 * DEG, -10 * DEG, -28 * DEG, -35 * DEG], lifts = [...before];
  keepTogether(lifts, [false, true, true, true, true], SPREAD, SOFT);
  assert.equal(lifts[0], before[0], 'the thumb is left alone');
  for (let j = 1; j < 5; j++) assert.ok(lifts[j] >= before[j] - 1e-12, `finger ${j} curls no more than it did`);
  const fingers = lifts.slice(1), spread = Math.max(...fingers) - Math.min(...fingers);
  // Soft: the least curled is eased up a fraction of a degree too, so "within the spread" holds to half a degree.
  assert.ok(spread < SPREAD + 0.5 * DEG, `the fingers within ${(spread / DEG).toFixed(2)}° of each other (about ${SPREAD / DEG}°)`);
  assert.ok(Math.abs(lifts[1] - before[1]) < 0.5 * DEG, `the least curled stays where it was (${(lifts[1] / DEG).toFixed(2)}°)`);
});

test('fingers already together are left (nearly) as they were, and one finger alone is not moved', () => {
  const lifts = [-10 * DEG, -11 * DEG, -12 * DEG, -10.5 * DEG];
  keepTogether(lifts, [true, true, true, true], 20 * DEG, SOFT);
  for (const [j, x] of [-10, -11, -12, -10.5].entries()) assert.ok(Math.abs(lifts[j] - x * DEG) < 0.05 * DEG, `finger ${j}: ${(lifts[j] / DEG).toFixed(3)}°`);
  const one = [-30 * DEG, 5 * DEG];
  keepTogether(one, [true, false], SPREAD, SOFT);
  assert.deepEqual(one, [-30 * DEG, 5 * DEG]);
});

test('as one finger curls further, the others never jump (smooth in its turn)', () => {
  let last: number[] | null = null;
  for (let k = 0; k <= 400; k++) {
    const lifts = [5 * DEG, -2 * DEG, -40 * DEG * k / 400, -6 * DEG];
    keepTogether(lifts, [true, true, true, true], SPREAD, SOFT);
    if (last) for (let j = 0; j < 4; j++) assert.ok(Math.abs(lifts[j] - last[j]) < 0.2 * DEG, `step ${k} finger ${j}: ${((lifts[j] - last[j]) / DEG).toFixed(3)}°`);
    last = lifts;
  }
});

// AKIMBO5 F28 (DeepSeek): the sweep above never changes which finger is the least curled. This one carries a finger past the others,
// so the least curled changes hands at 0°: the soft maximum goes through it smoothly (a step's change ~1e-5°); a hard maximum kinks
// there (~2e-3°) while every step stays tiny, which no other case here sees.
test('the least-curled finger changes hands without a kink (one finger swept past the others)', () => {
  const STEPS = 4000, SPREAD10 = 10 * DEG;
  let last: number[] | null = null, lastStep: number[] | null = null, worstStep = 0, worstCurve = 0;
  for (let k = 0; k <= STEPS; k++) {
    const lifts = [(-20 + 40 * k / STEPS) * DEG, 0, -5 * DEG, -7 * DEG];
    keepTogether(lifts, [true, true, true, true], SPREAD10, SOFT);
    if (last) {
      const step = lifts.map((x, j) => x - last![j]);
      worstStep = Math.max(worstStep, ...step.map(x => Math.abs(x) / DEG));
      if (lastStep) worstCurve = Math.max(worstCurve, ...step.map((x, j) => Math.abs(x - lastStep![j]) / DEG));
      lastStep = step;
    }
    last = lifts;
  }
  assert.ok(worstStep < 0.05, `the largest step of a lift as one finger moves 0.01°: ${worstStep.toFixed(5)}°`);
  assert.ok(worstCurve < 5e-4, `the largest change of a step across the hand-off: ${worstCurve.toFixed(6)}° (soft: ~1e-5, a hard maximum: ~2e-3)`);
});
