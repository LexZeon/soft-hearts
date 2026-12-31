// Codex T-733 + T-718/C-522 (2026-12-13): a wave needs her bones only. ArmReach used to leave a side alone without a middle-finger root,
// and the whole body alone when its head surface could not be measured (a VRM's standard skeleton has no vertices: One never waved).
// Now such a hand waves (the palm's direction estimated between the index and little roots, the arm lengths and palm checked), and every
// other goal (cheek, V, aim: the offer and rock paper scissors, hug) still waits for a measured head and a measured palm.
// Synthetic skeletons; the real-model pictures are Codex's (T-733 One/Gene/Mumi, T-718/C522 with the middle root removed in memory).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute, Vector3 } from 'three';
import { ArmReach, type HandPose, type HandTarget } from '../src/unbound/arm-reach';
import { standardMesh, type StandardBoneSpec } from '../src/unbound/model/standard-skeleton';

type Defect = 'none' | 'no-middle' | 'flat' | 'twin-wrist' | 'half-width-middle';

/** A body with both arms. `surface`: a sphere skinned to the head bone (a head she can measure), else a standard skeleton with no vertices. */
function body(surface: boolean, defect: Defect): { mesh: SkinnedMesh; dispose(): void } {
  const sparse = (s: number) => s < 0 && (defect === 'no-middle' || defect === 'flat' || defect === 'half-width-middle');
  if (!surface) {
    const specs: StandardBoneSpec[] = [];
    const add = (name: string, parent: number, x: number, y: number, z = 0) => {
      specs.push({ name, parent, position: new Vector3(x, y, z), slot: null, finger: null, restTurn: null, drives: null });
      return specs.length - 1;
    };
    const chest = add('上半身', -1, 0, 11);
    add('頭', chest, 0, 15);
    for (const [s, side] of [[1, '左'], [-1, '右']] as const) {
      const upper = add(side + '腕', chest, 1.8 * s, 13), elbow = add(side + 'ひじ', upper, 4.4 * s, 11.8), wrist = add(side + '手首', elbow, 7 * s, 10.6);
      if (s < 0 && defect === 'twin-wrist') add('右手首', chest, 0, 9);
      add(side + '人指１', wrist, 7.9 * s, 10.3, 0.34);
      if (!sparse(s)) add(side + '中指１', wrist, 7.9 * s, 10.3);
      if (s < 0 && defect === 'half-width-middle') add('右中指1', wrist, 7.9 * s, 10.3);
      add(side + '小指１', wrist, 7.9 * s, 10.3, s < 0 && defect === 'flat' ? 0.34 : -0.34);
    }
    const mesh = standardMesh(specs, []);
    return { mesh, dispose: () => { mesh.geometry.dispose(); mesh.skeleton.dispose(); } };
  }
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7);
  add(chest, '頭', 0, 3);
  if (defect === 'twin-wrist') add(chest, '右手首', 0, -2);
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    const upper = add(chest, prefix + '腕', s * 1.4, 1), elbow = add(upper, prefix + 'ひじ', s * 2.5, -0.6), wrist = add(elbow, prefix + '手首', s * 2.1, -0.5);
    add(wrist, prefix + '人指１', s * 0.65, 0, 0.22);
    if (!sparse(s)) add(wrist, prefix + '中指１', s * 0.65, 0);
    if (s < 0 && defect === 'half-width-middle') add(wrist, '右中指1', s * 0.65, 0);
    add(wrist, prefix + '小指１', s * 0.65, 0, s < 0 && defect === 'flat' ? 0.22 : -0.22);
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

/** Her right hand asked for `pose` for a second; the bones written, how far her right wrist went, and what the arm reach says it can do. */
function ask(surface: boolean, defect: Defect, pose: HandPose, extra: Partial<HandTarget> = {}) {
  const { mesh, dispose } = body(surface, defect);
  const reach = new ArmReach(mesh), written = new Set<string>();
  const wrist = mesh.skeleton.bones.find(b => b.name === '右手首')!;
  const before = wrist.getWorldPosition(new Vector3());
  reach.set({ left: null, right: { pose, weight: 1, wave: 0.7, ...extra } });
  for (let i = 0; i < 60; i++) reach.advance(1 / 60);
  reach.apply(bone => written.add(bone.name));
  const moved = before.distanceTo(wrist.getWorldPosition(new Vector3()));
  const result = { written: [...written].filter(name => /腕|ひじ|手首/.test(name)).sort(), moved, available: reach.available, active: reach.active };
  dispose();
  return result;
}

const aim = { upper: { x: -1, y: -1, z: 1 }, fore: { x: 0, y: 1, z: 1 }, hand: { x: 0, y: 1, z: 0 }, palm: { x: 0, y: 0, z: 1 } };
const rightArm = ['右ひじ', '右手首', '右腕'];

test('a body whose head surface cannot be measured still waves, big and small; it is not "available" for anything else', () => {
  for (const pose of ['wave-big', 'wave-small'] as const) {
    const r = ask(false, 'none', pose);
    assert.ok(r.written.includes('右手首') && r.moved > 1, pose + ': the right wrist went');
    assert.ok(r.written.every(name => name.startsWith('右')), pose + ': only her right arm');
    assert.equal(r.available, false, pose + ': the general arm permission stays off');
  }
});

test('a wave on a body with no head surface comes down again when the next request is one it cannot carry out', () => {
  const { mesh, dispose } = body(false, 'none');
  const reach = new ArmReach(mesh);
  reach.set({ left: null, right: { pose: 'wave-big', weight: 1, wave: 0.5 } });
  for (let i = 0; i < 180; i++) reach.advance(1 / 60);
  assert.ok(reach.raised > 0.9);
  reach.set({ left: null, right: { pose: 'cheek', weight: 1, wave: 0 } });
  for (let i = 0; i < 240; i++) reach.advance(1 / 60);
  assert.ok(reach.raised < 0.01, 'the blocked cheek request lets the wave fade');
  const after = new Set<string>();
  reach.apply(bone => after.add(bone.name));
  assert.equal(after.size, 0);
  dispose();
});

test('without a middle-finger root the palm is estimated and the hand waves, with or without a head surface', () => {
  for (const surface of [true, false]) for (const pose of ['wave-big', 'wave-small'] as const) {
    const r = ask(surface, 'no-middle', pose);
    assert.deepEqual(r.written, rightArm, `${surface ? 'surface' : 'no surface'} ${pose}`);
    assert.ok(r.moved > 1);
    assert.equal(r.available, false, 'a guessed palm is not the permission for hugs and signs');
  }
});

test('a guessed palm or a body with no head surface does not take a face, sign, offer or rock-paper-scissors request', () => {
  const shaped = { fingers: { thumb: [[0, 0]], fingers: [[[0, 0]], [[0, 0]], [[0, 0]], [[0, 0]]] } } as Partial<HandTarget>;
  for (const [surface, defect] of [[true, 'no-middle'], [false, 'none'], [false, 'no-middle']] as const) {
    for (const pose of ['cheek', 'cheek-back', 'chin', 'mouth', 'tuck', 'vsign', 'heart', 'point'] as const)
      assert.deepEqual(ask(surface, defect, pose).written, [], `${surface} ${defect} ${pose}`);
    assert.deepEqual(ask(surface, defect, 'aim', { aim }).written, [], `${surface} ${defect} offer`);
    assert.deepEqual(ask(surface, defect, 'aim', { aim, ...shaped }).written, [], `${surface} ${defect} rock paper scissors`);
    assert.equal(ask(surface, defect, 'cheek').active, false);
  }
});

test('a flat palm, a second wrist and another numbering of the middle finger never wave', () => {
  for (const surface of [true, false]) for (const defect of ['flat', 'twin-wrist', 'half-width-middle'] as const)
    assert.deepEqual(ask(surface, defect, 'wave-small').written, [], `${surface ? 'surface' : 'no surface'} ${defect}`);
});

test('a measured head and three measured roots work as before: every goal is allowed and the arm reach is available', () => {
  const full = ask(true, 'none', 'wave-big');
  assert.deepEqual(full.written, rightArm);
  assert.equal(full.available, true);
  assert.deepEqual(ask(true, 'none', 'cheek').written, rightArm);
  assert.deepEqual(ask(true, 'none', 'aim', { aim }).written, rightArm);
});
