// 叉腰 F3 (docs/claude/2026-12-08-akimbo-plan.md): the hand laid on her side (src/initiative/side-surface.ts) on made-up sides whose
// answer is known: a straight side, a side that widens into a hip, one that curves away under the fingers, one whose hips sway, and
// that a side changing a little moves the hand a little (nothing in the fit can jump).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { fitHand, fingerDrop, handRows, softClamp, SIDE_SURFACE, type HandFit } from '../src/initiative/side-surface';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5];
const FINGERS = [-0.25, 0, 0.2, 0.36]; // index … little, across the hand
const KNUCKLE = 0.5 * PALM;

/** A side whose surface reaches out to r(s, u) at each of the hand's measuring points; `w`: how much of each rides the lower body. */
function side(r: (s: number, u: number) => number, w: (s: number) => number = () => 0): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3(0, 0, 0);
  const samples: SideSample[] = [];
  handRows([0, -1], PALM, FINGER, CURLS).rows.forEach((row, index) => {
    for (const u of row.across) {
      const p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, r(row.s, u));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: w(row.s) });
    }
  });
  return { out, surface: r(0, 0), hits: samples.length, along, across, centre, samples };
}
const fit = (s: WaistSide, relative: Matrix4 | null = null): HandFit => {
  const result = fitHand(s, relative, PALM, KNUCKLE, FINGERS, { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
  assert.ok(result, 'a plane is fitted');
  return { ...result, bends: [...result.bends] };
};
/** Where finger j's point at row s is (out), with the fit's bend (a straight finger turned at its knuckle). */
const fingerAt = (h: HandFit, j: number, s: number) => h.a + h.b * s + h.c * FINGERS[j] - (s - KNUCKLE) * Math.sin(h.bends[j]);

test('a straight side: the hand lies flat on it, half a hand thick off it, fingers neither bent in nor out', () => {
  const h = fit(side(() => 2));
  // The hand is thinner toward the fingertips, so its bones come a hair closer to her there: a lean of a few hundredths.
  assert.ok(Math.abs(h.b) < 0.05 && Math.abs(h.c) < 0.02, `no lean (${h.b.toFixed(3)}), no roll (${h.c.toFixed(3)})`);
  assert.ok(h.a - 2 >= SIDE_SURFACE.clear.wrist * PALM - 1e-6 && h.a - 2 < SIDE_SURFACE.clear.wrist * PALM + 0.06, `the palm's centre ${(h.a - 2).toFixed(3)} off her`);
  for (const bend of h.bends) assert.ok(Math.abs(bend) < 6 * Math.PI / 180, `finger bend ${(bend * 180 / Math.PI).toFixed(1)}°`);
});

test('a side that widens into the hip below: the hand leans out with it and no finger goes into her', () => {
  const r = (s: number) => 2 + 0.5 * Math.max(0, s);
  const h = fit(side(r));
  assert.ok(h.b > 0.25, `the hand leans out (${h.b.toFixed(3)} out per unit down)`);
  for (let j = 0; j < FINGERS.length; j++) for (const s of [KNUCKLE + FINGER / 3, KNUCKLE + 2 * FINGER / 3, KNUCKLE + FINGER]) {
    const off = fingerAt(h, j, s) - r(s);
    assert.ok(off > 0, `finger ${j} at ${s.toFixed(2)}: ${off.toFixed(3)} off her (not in her)`);
    assert.ok(off < 0.45, `finger ${j} at ${s.toFixed(2)}: ${off.toFixed(3)} off her (not hovering)`);
  }
});

test('a side that curves away under the fingers: they bend in to follow it, as far as it goes, and stay outside', () => {
  const r = (s: number) => 2 - 0.6 * Math.max(0, s - KNUCKLE) ** 2;
  const straight = fit(side(() => 2)), h = fit(side(r));
  for (let j = 0; j < FINGERS.length; j++) {
    assert.ok(h.bends[j] > straight.bends[j] + 5 * Math.PI / 180, `finger ${j} bends in ${(h.bends[j] * 180 / Math.PI).toFixed(1)}°`);
    for (const s of [KNUCKLE + FINGER / 3, KNUCKLE + FINGER]) assert.ok(fingerAt(h, j, s) - r(s) > 0, `finger ${j} at ${s.toFixed(2)} outside her`);
  }
});

test('her hips sway under the hand: the part of her side that rides them carries the hand along', () => {
  const s0 = side(() => 2, s => (s > KNUCKLE ? 1 : 0));
  const still = fit(s0), moved = fit(s0, new Matrix4().makeTranslation(0.3, 0, 0));
  // Only the fingers' rows ride the hips: the palm stays, the fingers bend out to stay on her (or the hand lifts).
  const before = FINGERS.map((_, j) => fingerAt(still, j, KNUCKLE + FINGER)), after = FINGERS.map((_, j) => fingerAt(moved, j, KNUCKLE + FINGER));
  for (let j = 0; j < FINGERS.length; j++) assert.ok(after[j] - before[j] > 0.2, `finger ${j}'s tip moves out with her hip by ${(after[j] - before[j]).toFixed(3)}`);
  const all = side(() => 2, () => 1), carried = fit(all, new Matrix4().makeTranslation(0.3, 0, 0)), base = fit(all);
  assert.ok(Math.abs(carried.a - base.a - 0.3) < 1e-6, 'all of it riding her hips: the whole hand moves with them');
});

test('a side that changes a little moves the hand a little: no step in the fit as her side moves through a whole range', () => {
  let last: HandFit | null = null, worst = 0;
  for (let t = 0; t <= 1; t += 0.002) {
    const h = fit(side((s, u) => 2 + (t - 0.4) * 1.6 * Math.max(0, s) + 0.3 * t * u - 0.4 * (1 - t) * Math.max(0, s - KNUCKLE) ** 2));
    if (last) worst = Math.max(worst, Math.abs(h.a - last.a), Math.abs(h.b - last.b), Math.abs(h.c - last.c), ...h.bends.map((x, j) => Math.abs(x - last!.bends[j])));
    last = h;
  }
  assert.ok(worst < 0.03, `the largest change per step of the side ${worst.toFixed(4)}`);
});

test('the soft bounds and the finger drop', () => {
  assert.ok(Math.abs(softClamp(0.4, -0.3, 1.2) - 0.4) < 0.01, 'inside: itself');
  assert.ok(softClamp(10, -0.3, 1.2) <= 1.2 + 1e-4 && softClamp(10, -0.3, 1.2) > 1.1, 'never past the top');
  assert.ok(softClamp(-10, -0.3, 1.2) >= -0.3 - 1e-4 && softClamp(-10, -0.3, 1.2) < -0.2, 'never past the bottom');
  assert.equal(fingerDrop([0, 0, 0], 1, 1), 0);
  assert.ok(fingerDrop(CURLS, 1, 1) > fingerDrop(CURLS, 1, 0.5) && fingerDrop(CURLS, 1, 0.5) > 0, 'a curled finger comes toward her more the further along it');
});
