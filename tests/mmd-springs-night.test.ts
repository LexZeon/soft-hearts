/**
 * A model that came without physics goes to bed in the new ways with the guessed springs on (docs/claude/2026-12-29-springs-for-mmd.md, 「和新睡姿碰头」):
 * backing off, kneeling, on her side or down on the desk, asleep and up again, on the page's own frames, some a little early and some late.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SkinnedMesh } from 'three';
import { night } from '../scripts/dev/mmd-spring/night';
import { takePhysicsOut } from '../scripts/dev/mmd-spring/scene';
import { setGoingToBedOn } from '../shared/behaviors/going-to-bed/knobs';
import { MmdSprings } from '../src/stage/mmd-spring/mmd-springs';
import { clothLaid } from '../src/stage/vrm-spring/hair-rest';
import { asleepPage } from './helpers/unbound-asleep-page';

test.after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
type Night = Awaited<ReturnType<typeof night>>;
const most = (n: Night, of: 'turn' | 'inHead' | 'under') => Math.max(...Object.values(n.stages).map(s => s[of]));
const said = (n: Night) => JSON.stringify(n.stages);

test('on her side: her hair is hung by its springs alone, her cape is not what she carries, and tips on the pillow\'s edge lie still', async () => {
  const n = await night('Gene', 'side', 'spring', 30);
  assert.match(n.choice, /side/);
  assert.ok(most(n, 'turn') < 17, `no bone turns further in one frame: ${said(n)}`); // 56.8 with two layers hanging the same lock, 17.4 with her cape taken for a thing on her back
  assert.ok(n.stillMost < 10, `asleep nothing trembles: ${n.stillMost} deg in a second, ${n.stillAt}`); // 32.9 on a hard edge
  assert.ok(most(n, 'inHead') < 1.5, said(n));
});

test('at the desk: a lock caught between her head and her arm glides out of there', async () => {
  const n = await night('Gene', 'desk', 'spring', 30);
  assert.match(n.choice, /desk/);
  assert.ok(most(n, 'turn') < 28.5, said(n)); // 79.3 let go in one frame, 29.6 with her standing lock as loose as the rest
  assert.ok(most(n, 'inHead') < 1.5, `and is not left in her head: ${said(n)}`);
  assert.ok(n.stillMost < 18, `${n.stillMost} ${n.stillAt}`);
});

test('a guessed skirt is held still as it is laid on her legs and the floor', async () => {
  const n = await night('Mumi', 'side', 'spring', 30);
  assert.ok(most(n, 'turn') < 20, said(n)); // 43.7: from one side of her knee to the other
  assert.ok(most(n, 'under') < 8, `drawn through the floor or the pillow: ${said(n)}`); // about 5 without springs, her hem laid by the shader
  assert.ok(n.stillMost < 8, `${n.stillMost} ${n.stillAt}`);
});

test('the cloth is let go as she stands, and when she is taken off', async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: ['side', 'side'], dress: mesh => takePhysicsOut(mesh) }), mesh = page.figure.mesh as SkinnedMesh;
  const run = (phase: 'awake' | 'falling-asleep' | 'asleep', seconds: number) => { for (let i = 0; i < seconds * 30; i++) page.frame(phase, 1 / 30); };
  run('awake', 0.5); assert.equal(clothLaid(mesh), 0); run('falling-asleep', 20); run('asleep', 1); assert.equal(clothLaid(mesh), 1); run('awake', 11); assert.equal(clothLaid(mesh), 0);
  page.close();
});

test('what an animation holds another way goes over to lying behind her from there', async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: ['side', 'side'], dress: mesh => takePhysicsOut(mesh) }), bones = page.figure.mesh.skeleton.bones.filter(bone => /クローク/u.test(bone.name)), was = bones.map(bone => bone.quaternion.clone());
  let turn = 0, all = 0;
  for (let i = 0; i < 30 * 12; i++) { page.frame(i < 30 ? 'awake' : 'falling-asleep', 1 / 30); bones.forEach((bone, k) => { const by = bone.quaternion.angleTo(was[k]) * 180 / Math.PI; was[k].copy(bone.quaternion); if (i > 0) { turn = Math.max(turn, by); all += by; } }); }
  page.close(); assert.ok(all > 60, `it is laid down: ${all}`); assert.ok(turn < 14, `${turn} deg in one frame`); // 34.2 from the pose to its rest
});

test('a cape its springs carry is not laid out behind her as a thing on her back', async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true); const by: number[] = [];
  for (const sprung of [true, false]) {
    const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: ['side', 'side'], dress: mesh => takePhysicsOut(mesh) }), mesh = page.figure.mesh as SkinnedMesh, cape = mesh.skeleton.bones.filter(bone => /クローク/u.test(bone.name));
    if (sprung) page.figure.attachPhysics(MmdSprings.of(mesh)! as never); // her hair physics off: whatever turns it is another layer
    for (let i = 0; i < 30; i++) page.frame('awake', 1 / 30); const stood = cape.map(bone => bone.quaternion.clone()); for (let i = 0; i < 30 * 21; i++) page.frame(i < 600 ? 'falling-asleep' : 'asleep', 1 / 30);
    by.push(Math.max(...cape.map((bone, k) => bone.quaternion.angleTo(stood[k]) * 180 / Math.PI))); page.close();
  }
  assert.ok(by[0] < 15 && by[1] > 40, String(by));
});

test('switched off her hair still hangs as she lies, and nothing else is moved', async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: ['side', 'side'], dress: mesh => takePhysicsOut(mesh) }), springs = MmdSprings.of(page.figure.mesh as SkinnedMesh)!; page.figure.attachPhysics(springs as never);
  const joints = springs.rig.chains.flatMap(chain => chain.joints.map(joint => ({ joint, hair: chain.fromHead }))), was = joints.map(j => j.joint.bone.quaternion.clone()); let turn = 0, hung = 0, moved = 0;
  for (let i = 0; i < 30 * 26; i++) { page.frame(i < 30 ? 'awake' : i < 30 * 21 ? 'falling-asleep' : 'asleep', 1 / 30); joints.forEach(({ joint, hair }, k) => { const q = joint.bone.quaternion; if (i) turn = Math.max(turn, q.angleTo(was[k]) * 180 / Math.PI); was[k].copy(q); if (i === 30 * 26 - 1) { const by = q.angleTo(joint.restLocal) * 180 / Math.PI; if (hair) hung = Math.max(hung, by); else moved = Math.max(moved, by); } }); }
  page.close(); assert.ok(hung > 15, `her hair hangs: ${hung}`); assert.ok(moved < 0.01, `her skirt stays: ${moved}`); assert.ok(turn < 25, `${turn} deg in one frame`);
});
