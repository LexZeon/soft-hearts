/**
 * I-308 sample 「她在全屏里怎么去睡」, round 9 (docs/claude/2026-12-24-sleepy-way.md): what she carries lies down with her, she kneels on her knees and not
 * over the floor, a leg that gives keeps its foot where it stands.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Vector3 } from 'three';
import { BED_POSES, setGoingToBedOn, type BedPose } from '../shared/mood';
import { CARRIED, carriedOf, layCarried } from '../src/stage/sleep-carried';
import { heelUp } from '../src/stage/sleep-feet';
import type { SleepRig } from '../src/stage/sleep-postures';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';

setGoingToBedOn('way', true); setGoingToBedOn('night', true);
after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, CM = 160, first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];
type Page = Awaited<ReturnType<typeof asleepPage>>;
const rigOf = (page: Page) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;

/** Her, with a thing on her back: `links` bones of her own height each `long`, up from her shoulders and back. */
function withPole(rig: SleepRig, links: number, long: number): { rig: SleepRig; pole: Bone[] } {
  const on = rig.slot.upperBody2 >= 0 ? rig.slot.upperBody2 : rig.slot.upperBody, bones = [...rig.bones], pole: Bone[] = []; let parent = on, at = rig.bones[on].rest.clone().add(new Vector3(0, 0, -rig.height * 0.07));
  for (let i = 0; i <= links; i++) {
    const bone = new Bone(); bone.name = `pole${i}`; bone.position.copy(at).sub(bones[parent].rest); bones[parent].bone.add(bone); pole.push(bone);
    bones.push({ ...rig.bones[on], bone, name: bone.name, rest: at.clone(), parent } as SleepRig['bones'][number]); parent = bones.length - 1; at = at.clone().add(new Vector3(0, rig.height * long * 0.9, -rig.height * long * 0.43));
  }
  return { rig: { ...rig, bones }, pole };
}
test('what she carries on her back sinks as she goes down and lies on the floor behind her; a body with nothing on it is left alone', seconds, async () => {
  const page = await asleepPage('Gene', 'laptop', { depthM: 4.4, bed: first('side') });
  try {
    for (let i = 0; i < 20; i++) page.frame('asleep'); page.scene.updateMatrixWorld(true); const plain = rigOf(page), you = page.camera.getWorldPosition(new Vector3());
    assert.equal(carriedOf(plain).length, 0); assert.equal(carriedOf(withPole(plain, 3, 0.04).rig).length, 0, 'a short thing is part of her clothes');
    const { rig, pole } = withPole(plain, 4, 0.14), carried = carriedOf(rig); assert.equal(carried.length, 1); assert.equal(carried[0].links.length, 5);
    const size = rig.mesh.getWorldScale(new Vector3()).x, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y, high = (b: Bone) => (b.getWorldPosition(new Vector3()).y - floor) / size / rig.height, undo = pole.map(b => b.quaternion.clone());
    const pose = (p: number) => { pole.forEach((b, i) => b.quaternion.copy(undo[i])); const heard = new Set<Bone>(); layCarried(rig, carried, p, you, b => heard.add(b)); page.scene.updateMatrixWorld(true); return heard; };
    assert.equal(pose(0).size, 0, 'standing it is as it is modelled'); assert.equal(pose(2).size, 5, 'each of its bones told first, so that it is put back');
    for (const b of pole.slice(1)) assert.ok(high(b) < CARRIED.thick + 0.02 && high(b) > 0, `lying it is on the floor: ${(high(b) * CM).toFixed(1)} cm`);
    // Whatever is behind her is not between you and her.
    const hips = page.drawn('lowerBody')!.getWorldPosition(new Vector3()); assert.ok(pole.at(-1)!.getWorldPosition(new Vector3()).distanceTo(you) > hips.distanceTo(you), 'behind her');
    let was: Vector3[] | null = null, step = 0; for (let p = 0.2; p <= 2.001; p += 0.01) { pose(p); const now = pole.map(b => b.getWorldPosition(new Vector3())); if (was) now.forEach((v, i) => { step = Math.max(step, v.distanceTo(was![i]) / size / rig.height * CM); }); was = now; }
    assert.ok(step < 4, `no jump on the way (${step.toFixed(1)} cm for a hundredth of the way)`);
    // And the page does it, by how far down she is, and lets go of it as she is called.
    const ground = (page.her.sleep.sleep as unknown as { ground: { carried: unknown } }).ground; ground.carried = carried; pole.forEach((b, i) => b.quaternion.copy(undo[i])); for (let i = 0; i < 3; i++) page.frame('asleep'); page.scene.updateMatrixWorld(true);
    assert.ok(high(pole.at(-1)!) < CARRIED.thick + 0.02, `on her page too: ${(high(pole.at(-1)!) * CM).toFixed(1)} cm`); for (let i = 0; i < 30 * 14; i++) page.frame('awake', 1 / 30); pole.forEach((b, i) => assert.ok(b.quaternion.angleTo(undo[i]) < 0.02, 'up again as she is'));
    // What swings by itself is left to that.
    const mmd = { rigidBodies: [...(rig.mesh.geometry.userData as { MMD: { rigidBodies: object[] } }).MMD.rigidBodies, { boneIndex: rig.bones.length - 1, type: 1 }] }, geometry = { userData: { MMD: mmd } }; assert.equal(carriedOf({ ...rig, mesh: { geometry } as never }).length, 0);
  } finally { page.close(); }
});

/** The lowest of what is drawn by her knees and by her feet, cm over the floor on a body of 160. */
function lowest(page: Page, bones: readonly string[]): number {
  const v = new Vector3(), rig = rigOf(page); page.scene.updateMatrixWorld(true); const size = rig.mesh.getWorldScale(new Vector3()).x, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y; let low = Infinity;
  const mine = new Set(bones.map(b => page.drawn(b)).filter(Boolean));
  for (const mesh of page.meshes) { mesh.skeleton.update(); const g = mesh.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'); for (let i = 0; i < g.getAttribute('position').count; i++) { if (sw.getX(i) < 0.6 || !mine.has(mesh.skeleton.bones[si.getX(i)])) continue; mesh.getVertexPosition(i, v); low = Math.min(low, mesh.localToWorld(v).y); } }
  return (low - floor) / size / rig.height * CM;
}
test('she kneels on her knees: not over the floor, and the foot she stands on beside them not through it', seconds, async () => {
  for (const model of ['Gene', 'Mumi'] as AsleepModel[]) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first('side') }); let knees = -Infinity, feet = Infinity, seen = 0;
    try {
      for (let i = 0; i < 30 * 18; i++) {
        const f = page.frame(i < 30 ? 'awake' : 'falling-asleep', 1 / 30); if (f.progress > 1.06) break;
        if (f.progress > 0.985) { knees = Math.max(knees, lowest(page, ['kneeLeft', 'kneeRight'])); seen++; }
        if (f.progress > 0.2 && f.progress < 0.8 && i % 3 === 0) feet = Math.min(feet, lowest(page, ['ankleLeft', 'ankleRight']));
      }
      assert.ok(seen > 10 && knees < 0.7 /* 4 last round */, `${model}: her knees ${knees.toFixed(1)} cm over the floor`); assert.ok(feet > -5 /* 10 to 15 last round */, `${model}: her foot ${feet.toFixed(1)} cm`);
    } finally { page.close(); }
  }
});

test('one leg gives: her heel comes up, her toes stay where they stand, and her leg keeps its length', seconds, async () => {
  const page = await asleepPage('Gene', 'laptop', { depthM: 3 });
  try {
    page.frame('asleep'); page.frame('asleep'); const rig = rigOf(page); for (let i = 0; i < 30 * 20; i++) page.frame('awake', 1 / 30); page.scene.updateMatrixWorld(true);
    const at = (n: string) => page.drawn(n)!.getWorldPosition(new Vector3()), size = rig.mesh.getWorldScale(new Vector3()).x * rig.height / CM, sole = (z: number) => { const { bone, rest } = rig.bones[rig.slot.ankleLeft]; return bone.localToWorld(new Vector3(0, rig.floorY - rest.y, rig.height * z)); };
    const before = [at('legLeft'), at('kneeLeft'), at('ankleLeft'), sole(0.105)]; heelUp(rig, 'Left', 0.4, () => {}); page.scene.updateMatrixWorld(true); const now = [at('legLeft'), at('kneeLeft'), at('ankleLeft'), sole(0.105)];
    assert.ok((now[2].y - before[2].y) / size > 3, `heel up ${((now[2].y - before[2].y) / size).toFixed(1)} cm`); assert.ok(now[3].distanceTo(before[3]) / size < 0.3, `her toes stay (${(now[3].distanceTo(before[3]) / size).toFixed(2)} cm)`);
    assert.ok(now[0].distanceTo(before[0]) / size < 0.05); for (const [a, b] of [[0, 1], [1, 2]]) assert.ok(Math.abs(now[a].distanceTo(now[b]) - before[a].distanceTo(before[b])) / size < 0.1);
  } finally { page.close(); }
});
