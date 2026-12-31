// 叉腰 round 7 (docs/claude/2026-12-09-akimbo-round7.md): the thumb reads the front of her hip round her waist's own axis
// (src/initiative/thumb-front.ts), so a thumb lying in front of her hip reads the surface it lies on; her side's rays (along −out) only
// graze it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { aroundAxis, frontNow, frontRays, radialAt, THUMB_FRONT, type WaistFront } from '../src/initiative/thumb-front';

/** A fan round a body whose cross-section is an ellipse (half width 1 along out, half depth 0.6 along her forward), the same at every height. */
function ellipseFront(): WaistFront {
  const out = new Vector3(1, 0, 0), fwd = new Vector3(0, 0, 1), axis = new Vector3(0, 0, 0);
  const { angles, heights } = frontRays([{ s: 0 }, { s: 0.5 }], [0, -1], 1);
  const hits = angles.flatMap((angle, a) => heights.map((h, k) => {
    const c = Math.cos(angle), s = Math.sin(angle), r = 1 / Math.hypot(c / 1, s / 0.6);
    return { a, h: k, p: new Vector3(r * c, h, r * s), pl: null, w: 0 };
  }));
  return { axis, fwd, out, angles, heights, hits };
}

test('the fan reaches from her side round to her front, over the thumb rows and past them', () => {
  const { angles, heights } = frontRays([{ s: 0.1 }, { s: 0.6 }], [0, -1], 2);
  assert.equal(angles[0], THUMB_FRONT.from * Math.PI / 180);
  assert.ok(Math.abs(angles[angles.length - 1] - THUMB_FRONT.to * Math.PI / 180) < 1e-9);
  // The hand points down (along [0, −1]): s 0.1 → height −0.1, s 0.6 → −0.6 (anchor units), past them by the margin (palm 2).
  assert.ok(Math.abs(Math.max(...heights) - (-0.1 + THUMB_FRONT.margin * 2)) < 1e-9);
  assert.ok(Math.abs(Math.min(...heights) - (-0.6 - THUMB_FRONT.margin * 2)) < 1e-9);
  assert.deepEqual(frontRays([], [0, -1], 1), { angles: [], heights: [] });
});

test('her radius is read where a point is round her axis, on her side and on her front alike', () => {
  const now = frontNow(ellipseFront(), null);
  // On her side (angle 0) her surface is 1 out; on her front (90°) 0.6 ahead; a point is placed round the axis by its angle.
  assert.ok(Math.abs(radialAt(now, 0, 0)! - 1) < 1e-9);
  const front = aroundAxis(now, new Vector3(0, 0, 0.8));
  assert.ok(Math.abs(front.angle - Math.PI / 2) < 1e-9 && Math.abs(front.r - 0.8) < 1e-9);
  assert.ok(Math.abs(radialAt(now, front.angle, front.h)! - 0.6) < 1e-9, 'her front, where a ray from her side finds nothing');
  // Between the rays (linear) it lies between the ellipse's radii there.
  const mid = radialAt(now, 45 * Math.PI / 180 + 0.05, -0.3)!;
  assert.ok(mid > 0.6 && mid < 1, `${mid}`);
  // A point past the fan's last angle reads the nearest ray's.
  assert.ok(Math.abs(radialAt(now, Math.PI, 0)! - radialAt(now, THUMB_FRONT.to * Math.PI / 180, 0)!) < 1e-9);
});

test('a fan with no hits reads nothing (the side\'s rows read the thumb then)', () => {
  const empty = { ...ellipseFront(), hits: [] };
  assert.equal(radialAt(frontNow(empty, null), 0.3, 0), null);
});

