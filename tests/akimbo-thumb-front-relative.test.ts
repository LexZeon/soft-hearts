// AKIMBO7 F43(b) (test hardness): frontNow's `relative` was untested. The side's hits (surface-layout.placed) had a mutation and a test;
// the round-7 fan hits (thumb-front.ts) did not, so replacing `placed(hit, relative, scratch)` with `placed(hit, null, scratch)` (the fan
// no longer rides her hips) passed every model test. This checks the fan's radius follows her lower body's frame, and stays put without it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { frontNow, radialAt, type WaistFront } from '../src/initiative/thumb-front';

/** One fan ray straight out (+x), one height; its hit is `x` out on 上半身, carried in her lower body's frame at (0, 0, 1). */
const front = (x = 1): WaistFront => ({
  axis: new Vector3(0, 0, 0), out: new Vector3(1, 0, 0), fwd: new Vector3(0, 0, 1), angles: [0], heights: [0],
  hits: [{ a: 0, h: 0, p: new Vector3(x, 0, 0), pl: new Vector3(0, 0, 1), w: 1 }],
});

test('the thumb fan\'s hits ride her lower body\'s frame (a translation moves the radius)', () => {
  const f = front(1);
  const still = frontNow(f, null);
  assert.ok(Math.abs(radialAt(still, 0, 0)! - 1) < 1e-12, 'without a relative frame the hit stays at radius 1');
  const moved = frontNow(f, new Matrix4().makeTranslation(3, 0, 0));
  assert.ok(Math.abs(radialAt(moved, 0, 0)! - 3) < 1e-12, `with her lower body carried +3 along out the radius is ${radialAt(moved, 0, 0)}`);
});

test('the thumb fan\'s hits ride her lower body\'s frame (a rotation turns the radius)', () => {
  const f = front(2);
  const still = frontNow(f, null);
  assert.ok(Math.abs(radialAt(still, 0, 0)! - 2) < 1e-12, 'without a relative frame the hit is at radius 2');
  // Her lower body turned a quarter about +y: the carried point (0, 0, 1) comes to (1, 0, 0), radius 1 along out; ignoring the relative
  // frame would leave the original 2.
  const turned = frontNow(f, new Matrix4().makeRotationY(Math.PI / 2));
  assert.ok(Math.abs(radialAt(turned, 0, 0)! - 1) < 1e-12, `rotated radius ${radialAt(turned, 0, 0)}`);
  // The other quarter turn: (0, 0, 1) → (-1, 0, 0), radius -1 out (the same ray, the point behind her), still angle 0.
  const other = frontNow(f, new Matrix4().makeRotationY(-Math.PI / 2));
  assert.ok(Math.abs(radialAt(other, 0, 0)! + 1) < 1e-12, `quarter-turned the other way radius ${radialAt(other, 0, 0)}`);
});
