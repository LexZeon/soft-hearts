// An arm bone blended from the motion's pose toward the solved one keeps its way round from frame to frame (src/unbound/arm-reach-blend.ts;
// wrist round 3, Codex T-1864). Before: when the turn between the two passed half a turn with the weight partway, the wrist swung most of a
// turn in one frame (134 degrees at 60 fps on the turned-head case).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { blendKeepingWay } from '../src/unbound/arm-reach-blend';
import { armSurpriseDeg, ballRig, faceMorphs, runReach } from './helpers/wrist3a-run';
import type { Ball } from './helpers/head-balls';

const deg = (a: Quaternion, b: Quaternion) => a.angleTo(b) * 180 / Math.PI;

test('on the shorter way it is three.js slerp bit for bit; past half a turn it goes on the same way round, a frame at a time', () => {
  const from = new Quaternion().setFromAxisAngle(new Vector3(0.2, 1, 0.1).normalize(), 0.3), axis = new Vector3(0.3, 0.2, 1).normalize();
  const ways = new Map<string, Quaternion>(), out = new Quaternion();
  for (const a of [0, 0.5, 1.2, 2.9]) for (const w of [0, 0.3, 0.8, 1]) {
    const to = from.clone().multiply(new Quaternion().setFromAxisAngle(axis, a));
    assert.deepEqual(blendKeepingWay(from, to, w, new Map(), 'k', out).toArray(), from.clone().slerp(to, w).toArray(), `${a} rad at ${w}`);
  }
  // The solved rotation turns on past half a turn while the weight is 0.8: each frame the blend moves a little, never jumps.
  let last: Quaternion | null = null, biggest = 0;
  for (let a = 2.6; a <= 3.8; a += 0.02) {
    const to = from.clone().multiply(new Quaternion().setFromAxisAngle(axis, a)), now = blendKeepingWay(from, to, 0.8, ways, 'k', new Quaternion());
    if (last) biggest = Math.max(biggest, deg(last, now));
    last = now;
  }
  assert.ok(biggest < 1.5, `largest step ${biggest.toFixed(2)} degrees (a plain slerp jumps 72 here at half a turn)`);
  // And the weight still takes it home: at 0 it is the motion's own, at 1 the solved one.
  const to = from.clone().multiply(new Quaternion().setFromAxisAngle(axis, 3.5));
  assert.ok(deg(blendKeepingWay(from, to, 0, ways, 'k', out), from) < 1e-3);
  assert.ok(deg(blendKeepingWay(from, to, 1, ways, 'k', out), to) < 1e-3);
});

test('the real arm: the back of the hand at the cheek of a turned head, held and let go, 60 and 30 fps: no unexpected step past 5 degrees (before: 134 and 93)', { timeout: 120_000 }, () => {
  const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
  const head = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -20 * Math.PI / 180);
  for (const side of ['left', 'right'] as const) for (const fps of [60, 30]) {
    const mesh = ballRig(faceMorphs([cap(90), { radius: 94 }], 1), [28, 4, 87]);
    const r = runReach(mesh, side, fps, 6, { target: t => (t <= 4.5 ? { pose: 'cheek-back', weight: 1, wave: 0 } : null), head });
    mesh.geometry.dispose();
    const s = armSurpriseDeg(r);
    assert.ok(s < 5, `${side} ${fps} fps: ${s.toFixed(2)} degrees`);
  }
});
