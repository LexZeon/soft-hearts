/**
 * The long hair of a VRM as she goes to bed, sleeps and gets up (src/stage/vrm-spring/hair-lies.ts), with its file's own springs: no lock flies up, asleep
 * it lies still, and while she is up not one number of it is another (docs/claude/2026-12-30-vrm-long-hair.md; scripts/dev/vrm-sleep-hair).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { uprightHair } from '../scripts/dev/vrm-sleep-hair/upright';
import { vrmNight } from '../scripts/dev/vrm-sleep-hair/night';
import { setGoingToBedOn } from '../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { layFlat, turnedNoFaster } from '../src/stage/vrm-spring/hair-flat';
import { outOf } from '../src/stage/vrm-spring/hair-lies';
import { growthOf, longGives, standsOver, type HairSurface } from '../src/stage/vrm-spring/hair-rest';
import { asleepPage } from './helpers/unbound-asleep-page';

const DEG = 180 / Math.PI;
test.after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });

// Before: 81 to 163 degrees in one frame in the pose she ships with, 49 to 74 on her side, all night long; the ends went 0.7 to 2.2 m in a second.
for (const [pose, way, pace, bed, under] of [['lie', 'own', 30, 25, [5, 4.5]], ['side', 'off', 'uneven', 25, [5, 3.5]], ['side', 'own', 30, 25, [4, 3]], ['desk', 'off', 60, 16, [2.5, 2.5]]] as const) test(`One, ${pose}, her hair physics ${way === 'own' ? 'on' : 'off, as she ships'}, ${pace === 'uneven' ? 'frames of any length' : `${pace} fps`}`, async () => {
  const n = await vrmNight('one', pose, way, pace), s = n.stages, said = JSON.stringify({ stages: s, crest: n.crest, bare: n.bare, still: n.stillDrawn });
  assert.match(n.choice, new RegExp(pose));
  assert.ok(s['to bed'].paced < bed && s.up.paced < bed, `no lock turns further in one frame: ${said}`);
  assert.ok(s.asleep.turn < 0.5, `asleep it lies still: ${said}`);
  assert.ok(n.stillDrawn < 1, `asleep the ends of it go less than a centimetre in a second: ${said}`);
  assert.ok(s['to bed'].under < Math.max(...under) + 4 && s.asleep.under < under[1], `not into the pillow, the desk or the floor: ${said}`);
  if (pose === 'desk') { assert.ok(n.crest.lies < 2.9, `no tent on her nape (5.4 cm before): ${said}`); assert.ok(n.bare < 2, `her scalp is covered: ${said}`); }
});

test('up, walking, turning, sitting and nodding: her file\'s own springs as they were before any of this', async () => {
  // Taken on 6107e0eb3, before hair-lies.ts. The digests of all of it, One's and eight other VRMs', were the same to the last bit (the record).
  const { some, swung } = await uprightHair('one', 'own'), then = [0.013981,-0.007154,-0.01541,0.999758,-0.08127,-0.000349,0.0598,0.994896,-0.012166,0.013429,0.994567,0.10251,-0.002457,-0.001137,-0.163009,0.986621,0.012642,-0.00432,-0.067856,0.997606,-0.006486,0.069404,0.990685,0.116983,0.006354,-0.004894,-0.070414,0.997486,0.017652,-0.002531,-0.015343,0.999723,-0.010064,0.038605,0.992415,0.116277,-0.132842,-0.002114,-0.052157,0.989762,-0.137263,-0.003236,-0.019746,0.990332,-0.016143,-0.029168,0.995719,0.086207,0.122084,-0.010329,0.000198,0.992466,-0.032717,0.001371,0.1053,0.993901,-0.008754,0.038548,0.994691,0.095015];
  assert.ok(swung > 20, 'it did swing');
  const now = some.filter((_, i) => Math.floor(i / 12) % 3 === 2); assert.equal(now.length, then.length);
  now.forEach((x, i) => assert.ok(Math.abs(x - then[i]) < 1e-5, `number ${i}: ${x} was ${then[i]}`));
});

test('called up on her way down: her hair goes back to how it stood, on frames of any length', async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage('One', 'laptop', { depthM: 4.4, bed: ['side', 'side'], springs: normalizeModelPhysicsSettings({ hair: { enabled: false, strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' }) });
  const hair = page.standard!.springs!.rig.chains.filter(chain => chain.fromHead).flatMap(chain => chain.joints), was = hair.map(joint => joint.bone.quaternion.clone()); let most = 0, frames = 0, last = 0;
  const run = (phase: 'awake' | 'falling-asleep', seconds: number) => { for (let i = 0; i < seconds * 30; i++) { const long = [0.6, 1, 1, 1.9, 0.8, 1.1][frames++ % 6]; page.frame(phase, long / 30); hair.forEach((joint, k) => { if (frames > 3) most = Math.max(most, joint.bone.quaternion.angleTo(was[k]) * DEG / Math.max(1, long)); was[k].copy(joint.bone.quaternion); }); } };
  run('awake', 1); run('falling-asleep', 11); last = Math.max(...hair.map(joint => joint.bone.quaternion.angleTo(joint.restLocal) * DEG)); assert.ok(last > 15, 'it had begun to hang'); run('awake', 12);
  const left = Math.max(...hair.map(joint => joint.bone.quaternion.angleTo(joint.restLocal) * DEG)); page.close();
  assert.ok(most < 25, `${most} deg in one frame`); assert.ok(left < 0.2, `${left} deg left`);
});

const pillow: HairSurface = { matrix: new Matrix4(), inverse: new Matrix4(), halfX: 0.2, halfZ: 0.15, top: 0.1, solid: true }, floor: HairSurface = { matrix: new Matrix4(), inverse: new Matrix4(), halfX: Infinity, halfZ: Infinity, top: 0 };
const put = (head: Vector3, tail: Vector3, list = [pillow, floor]) => { const length = tail.distanceTo(head), at = tail.clone(), held = outOf(at, head, length, 0.005, 0.05, list); assert.ok(Math.abs(at.distanceTo(head) - length) < 1e-6, 'as long as it was'); return { at, held }; };

test('a lock hanging down beside the pillow and pushed in under it goes out at that side, not up onto the top', () => {
  const head = new Vector3(0.21, 0.14, 0), { at, held } = put(head, new Vector3(0.19, 0.05, 0));
  assert.equal(held, 'by'); assert.ok(at.x > 0.2 && at.y < 0.1, JSON.stringify(at)); // the old way (liftOnto) threw it up here, all night
});

test('one that grows over the top lies on it; past its edge it hangs over it, further with every little its root comes nearer, never at once', () => {
  assert.equal(put(new Vector3(0, 0.14, 0), new Vector3(0.01, 0.05, 0)).held, 'on');
  let before: Vector3 | null = null, most = 0; for (let x = 0.1; x < 0.215; x += 0.0005) { const head = new Vector3(x, 0.14, 0), { at } = put(head, new Vector3(x + 0.02, 0.05, 0)), way = at.sub(head).normalize(); if (before) most = Math.max(most, way.angleTo(before) * DEG); before = way; }
  assert.ok(most < 2.5, `${most} deg for half a millimetre`); assert.ok(before!.y < -0.95, 'hanging down in the end');
  // Breathing takes a root in and out of the top.
  before = null; most = 0; for (let y = 0.11; y > 0.08; y -= 0.0002) { const head = new Vector3(0, y, 0), { at } = put(head, new Vector3(0.05, y - 0.05, 0)), way = at.sub(head).normalize(); if (before) most = Math.max(most, way.angleTo(before) * DEG); before = way; }
  assert.ok(most < 3, `${most} deg for a fifth of a millimetre`);
});

test('what lies over a top already is not pulled down onto it, and a corner of the pillow does not go through the middle of a lock', () => {
  const tail = new Vector3(0.06, 0.103, 0), over = put(new Vector3(0, 0.1, 0), tail); assert.ok(over.at.distanceTo(tail) < 1e-9);
  const root = new Vector3(0.23, 0.05, 0.12), { at } = put(root, new Vector3(0.14, 0.05, 0.17)), middle = at.clone().add(root).multiplyScalar(0.5);
  assert.ok(middle.x > 0.198 || middle.z > 0.148, JSON.stringify(middle));
});

test('a sheet of hair rolls over no faster than it may, the shortest way, and once down lies on its outer face', () => {
  const along = new Vector3(1, 0, 0), before = new Quaternion(), turned = new Quaternion().setFromAxisAngle(along, 3);
  assert.ok(Math.abs(turnedNoFaster(turned, before, along, 0.1) - 0.1) < 1e-9); assert.ok(Math.abs(turned.angleTo(before) - 0.1) < 1e-6);
  const flat = new Quaternion(), side = new Vector3(0, 0.2, 1).normalize(); layFlat(flat, along, side, new Vector3(0, 0, -1), 1, 1); assert.ok(Math.abs(side.clone().applyQuaternion(flat).y) < 1e-6, 'level');
});

test('only long hair gives in at its root, and only while it stands over her skull', () => {
  assert.equal(longGives(0.17), 0); assert.ok(longGives(0.4) > 0.5);
  const upright = new Quaternion(), root = new Vector3(0, 1.4, -0.1), growth = growthOf(root, new Vector3(0, 1.4, 0), upright, longGives(0.4))!; assert.ok(Math.abs(growth.far - 0.1) < 1e-9);
  assert.equal(standsOver(growth, upright, root, 1, root, new Vector3(0, 1.32, -0.05)), 0, 'down on her head'); assert.equal(standsOver(growth, upright, root, 1, root, new Vector3(0, 1.4, -0.2)), 1, 'standing off it');
});
