// Task AKIMBO review F2 and the checked edges: a collapsed arm or a zero-scaled body must fall back instead of writing NaN into her bones
// (the snapshot writes NaN on all six arm bones when both arm segments have zero length); rate 0.5, 10 fps, a second play and the other
// arm actions stay finite and continuous; the palm's own side (not the back of the hand) faces her; a throwing body() falls back cleanly.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh } from 'three';
import { BodyContactLayer } from '../src/initiative';
import { bodyContactFor } from '../shared/actions';
import { armSteps, runReview } from './helpers/akimbo-review-harness';

/** The closest point of a box: only its eight corners are needed for the waist rays; every vertex rides 上半身 (bone 1). */
function box(halfX: number, y0: number, y1: number, halfZ: number): { position: number[]; index: number[] } {
  const p: number[] = [], idx: number[] = [];
  for (const x of [-halfX, halfX]) for (const y of [y0, y1]) for (const z of [-halfZ, halfZ]) p.push(x, y, z);
  for (const f of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) idx.push(f[0], f[1], f[2], f[0], f[2], f[3]);
  return { position: p, index: idx };
}

/** A minimal MMD-named skeleton with a box body at the waist. zeroUpper / zeroFore: that arm segment has no length. */
function fixture(zeroUpper = false, zeroFore = false) {
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const names = ['センター', '上半身', '左足', '右足', '左肩', '左腕', '左ひじ', '左手首', '右肩', '右腕', '右ひじ', '右手首', '首'];
  const bones = names.map(name => Object.assign(new Bone(), { name }));
  const [center, upper, legL, legR, shL, armL, elL, wrL, shR, armR, elR, wrR, neck] = bones;
  center.add(upper, legL, legR); upper.add(shL, shR, neck); shL.add(armL); armL.add(elL); elL.add(wrL);
  shR.add(armR); armR.add(elR); elR.add(wrR);
  upper.position.set(0, 11, 0); legL.position.set(1, 10, 0); legR.position.set(-1, 10, 0); neck.position.set(0, 5, 0);
  shL.position.set(0.5, 4, 0); armL.position.set(1, 0, 0); elL.position.set(zeroUpper ? 0 : 1.5, zeroUpper ? 0 : -2, 0);
  wrL.position.set(zeroFore ? 0 : 0.5, zeroFore ? 0 : -2, 0);
  shR.position.set(-0.5, 4, 0); armR.position.set(-1, 0, 0); elR.position.set(zeroUpper ? 0 : -1.5, zeroUpper ? 0 : -2, 0);
  wrR.position.set(zeroFore ? 0 : -0.5, zeroFore ? 0 : -2, 0);
  const b = box(2, 10.5, 13.5, 1), geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(b.position, 3));
  const count = b.position.length / 3;
  geometry.setAttribute('skinIndex', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  geometry.setIndex(b.index);
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(center); mesh.bind(new Skeleton(bones)); mesh.updateMatrixWorld(true);
  return { mesh, bones, excluded: [armL, armR, neck] };
}

const finite = (bones: readonly Bone[]) => bones.every(bone => [bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w].every(Number.isFinite));

for (const [label, zeroUpper, zeroFore] of [['zero upper', true, false], ['zero fore', false, true], ['zero both', true, true]] as const) {
  test(`a model whose ${label} arm has no length gets the clip as authored, not NaN in her bones`, () => {
    const { mesh, bones, excluded } = fixture(zeroUpper, zeroFore);
    const layer = new BodyContactLayer(mesh, { body: () => ({ meshes: [mesh], excluded }) });
    const state = layer.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
    assert.equal(state.fitted, false, `fitted ${state.fitted}: ${state.reason}`);
    assert.equal(state.weight, 0);
    assert.ok(finite(bones), 'no bone quaternion is NaN');
  });
}

test('a body scaled to nothing gets the clip as authored, not NaN', () => {
  const { mesh, bones, excluded } = fixture();
  mesh.scale.set(0, 0, 0); mesh.updateMatrixWorld(true);
  const layer = new BodyContactLayer(mesh, { body: () => ({ meshes: [mesh], excluded }) });
  const state = layer.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
  assert.equal(state.fitted, false);
  assert.equal(state.weight, 0);
  assert.ok(finite(bones));
});

test('the intact synthetic body is fitted (the fallback cases above are not the fixture failing for another reason)', () => {
  const { mesh, bones, excluded } = fixture();
  const layer = new BodyContactLayer(mesh, { body: () => ({ meshes: [mesh], excluded }) });
  const state = layer.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
  assert.equal(state.fitted, true, String(state.reason));
  assert.ok(finite(bones));
});

test('a body() that throws falls back cleanly: fitted false, nothing written, the clip keeps playing', () => {
  const { mesh, bones } = fixture();
  const layer = new BodyContactLayer(mesh, { body: () => { throw new Error('a broken mesh'); } });
  const before = bones.map(bone => bone.quaternion.clone());
  const state = layer.frame({ contact: bodyContactFor('hands-on-hips'), frame: 70, weight: 1 });
  assert.equal(state.fitted, false);
  assert.equal(state.weight, 0);
  assert.equal(state.reason, 'measure failed');
  assert.ok(bones.every((bone, i) => bone.quaternion.equals(before[i])));
});

test('the palm, not the back of the hand, lies against her; the elbow is out and above the palm', async () => {
  const r = await runReview('one', 60, { contact: true });
  const held = r.frames.filter(f => f.source >= 60 && f.source <= 88 && f.contactWeight > 0.999);
  assert.ok(held.length > 50, 'the hold is drawn');
  for (const f of held) for (const k of [0, 1] as const) {
    // The palm normal (rig.restPalm turned by the wrist) is what writeArm mapped to the contact's pads: it must face her, not the camera.
    assert.ok(f.palmNormals[k].dot(f.out[k]) < -0.8, `palm ${k} faces her (normal · out ${f.palmNormals[k].dot(f.out[k]).toFixed(3)})`);
    assert.ok(f.elbows[k].y > f.palms[k].y, `elbow ${k} is above the palm`);
    assert.ok(f.elbows[k].clone().sub(f.centre).dot(f.out[k]) / r.palm > 1.2, `elbow ${k} is outside her waist`);
  }
  await r.close();
});

test('rate 0.5: the same hold twice as long, the same height and direction, and no faster weight step', async () => {
  const r = await runReview('one', 60, { contact: true, rate: 0.5 });
  const held = r.frames.filter(f => f.source >= 60 && f.source <= 88 && f.contactWeight > 0.999);
  assert.ok(held.length > 100, `the hold is drawn for ${held.length} frames`);
  assert.ok(held.every(f => !f.active || (f.actionWeight > 0.999 && f.contactWeight > 0.999)));
  for (const f of held) for (const k of [0, 1] as const) {
    const share = (f.palms[k].y - r.hipY) / (r.shoulderY - r.hipY);
    assert.ok(share > 0.3 && share < 0.4, `palm ${k} at ${share.toFixed(3)} of hip → shoulder`);
    assert.ok(f.hands[k].z < -0.6 && f.hands[k].y < -0.3 && f.hands[k].y > -0.85, `hand ${k} points back along her side, a little down`);
  }
  let worst = 0;
  for (let i = 1; i < r.frames.length; i++) worst = Math.max(worst, Math.abs(r.frames[i].contactWeight - r.frames[i - 1].contactWeight));
  assert.ok(worst < 0.03, `largest contact-weight step ${worst.toFixed(3)}`);
  assert.ok(r.frames.every(f => [f.palms[0].x, f.palms[1].x, f.palmNormals[0].x, f.palmNormals[1].x].every(Number.isFinite)), 'finite palms');
  await r.close();
});

test('10 fps: the contact still reaches 1 through the hold and never steps more than 3/fps', async () => {
  const r = await runReview('one', 10, { contact: true });
  const held = r.frames.filter(f => f.source >= 60 && f.source <= 88);
  assert.ok(held.length >= 8 && held.every(f => f.contactWeight > 0.99), `contact through the hold (${held.map(f => f.contactWeight.toFixed(2)).join(',')})`);
  for (const f of held) for (const k of [0, 1] as const) {
    const share = (f.palms[k].y - r.hipY) / (r.shoulderY - r.hipY);
    assert.ok(share > 0.3 && share < 0.4, `palm ${k} at ${share.toFixed(3)} of hip → shoulder at 10 fps`);
  }
  let worst = 0;
  for (let i = 1; i < r.frames.length; i++) worst = Math.max(worst, Math.abs(r.frames[i].contactWeight - r.frames[i - 1].contactWeight));
  assert.ok(worst < 3 / 10, `largest contact-weight step ${worst.toFixed(3)} at 10 fps`);
  await r.close();
});

test('the same action played a second time after it ends: no jump, still fitted, off again at the end', async () => {
  const r = await runReview('one', 60, { contact: true, replay: true });
  const starts = r.frames.filter(f => f.source >= 0 && f.source < 1).length;
  assert.ok(starts >= 2, `two plays started (${starts})`);
  const steps = armSteps(r.frames);
  assert.ok(Math.max(...steps.surprise) < 1.5, `no unexpected arm step on the restart (${Math.max(...steps.surprise).toFixed(2)}°)`);
  assert.equal(r.frames.at(-1)!.contactWeight, 0);
  assert.equal(r.clips.contact.getState().fitted, true);
  assert.ok(r.frames.every(f => [f.palms[0].x, f.palms[1].x].every(Number.isFinite)));
  await r.close();
});

test('only the akimbo has a body contact; the other arm actions are not touched by it', () => {
  for (const id of ['hello-wave', 'goodbye-wave', 'cover-face', 'hide-laugh', 'open-arms', 'air-hug', 'clap', 'cheer', 'two-hand-heart', 'point', 'cover-yawn', 'eat-mime']) {
    assert.equal(bodyContactFor(id), null, id);
  }
  assert.ok(bodyContactFor('hands-on-hips'));
});
