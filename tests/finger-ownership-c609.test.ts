// DeepSeek c609 §4 (finger ownership round 2, docs/claude/2026-12-20-finger-ownership.md「第二轮」): the repros, adapted to tests/.
// A4 finding: the humanoid finger table (mapFingers) still maps finger-named
// bones over the whole skeleton when the side's wrist is not recognized. A helper
// finger chain under the chest becomes the model's right ring finger, even though
// HandOwnership says there is no right hand (no wrist) and no bone is its finger.
// The retarget then writes the ring track to that helper, and HerLifeStage (which
// binds track names over the whole skeleton too) blends the helper bone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { Bone } from 'three';
import { StageModelProfile } from '../src/stage/model-profile';
import { StageMotionRetarget } from '../src/actions/motion-retarget';
import { HerLifeStage } from '../src/stage/her-life-stage';
import { parseVmdWith } from '../src/foundation/vmd';
import { withKeyframeInterpolation } from '../src/stage/keyframe-interpolation';
import { HandOwnership } from '../shared/foundation/hand-ownership';
import { bundledMotionBytes } from './helpers/bundled-motions';
import { boneNamed, loadModel } from './helpers/finger-owner-rigs';
import { acceptCachedProfile, validateStoredModelProfile } from '../shared/stage/model-profile';

async function modelWithHelperRing() {
  const { mesh, close } = await loadModel('gene');
  // The right wrist is there, but its name is not one any writer reads.
  boneNamed(mesh, '右手首').name = 'RightHand_unread';
  for (const name of ['右薬指１', '右薬指２', '右薬指３']) boneNamed(mesh, name).name = `${name}_unread`; // ui-zh-ok: MMD bone names
  // A helper chain under the chest, named like the right ring finger's joints.
  const chest = boneNamed(mesh, '上半身');
  let parent: Bone = chest;
  const helpers: Bone[] = [];
  for (const [i, name] of ['右薬指１', '右薬指２', '右薬指３'].entries()) { // ui-zh-ok: MMD bone names
    const bone = new Bone(); bone.name = name; bone.position.set(0.1 * i, 0.5, 0); parent.add(bone); parent = bone; // ui-zh-ok: MMD bone name
    mesh.skeleton.bones.push(bone); helpers.push(bone);
  }
  mesh.updateMatrixWorld(true);
  return { mesh, helpers, close };
}

test('A4: with no recognized right wrist, the humanoid finger table must not map a chest helper chain as the right ring finger', async () => {
  const { mesh, helpers, close } = await modelWithHelperRing();
  try {
    const hands = new HandOwnership(mesh.skeleton.bones);
    assert.equal(hands.wrist('right'), null, 'no recognized right wrist: there is no right hand');
    assert.equal(hands.finger('右薬指１').bone, null, 'no right hand: none of the helper bones is its finger');
    const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
    const mapped = profile.bones.fingers.ring1Right;
    assert.equal(mapped, undefined,
      `profile mapped ${mapped?.name} at bone index ${mapped?.index} (the chest helper is index ${mesh.skeleton.bones.indexOf(helpers[0])})`);
    const retarget = new StageMotionRetarget(mesh, profile, { reviewed: false });
    assert.equal(retarget.rig?.fingers?.ring1Right, undefined, 'the retarget must not aim ring tracks at the chest helper');
  } finally { close(); }
});

test('A4: HerLifeStage must not blend a helper finger bone named by a retargeted thinking track when there is no wrist', async () => {
  const { mesh, helpers, close } = await modelWithHelperRing();
  try {
    const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
    const retarget = new StageMotionRetarget(mesh, profile, { reviewed: false });
    const bytes = bundledMotionBytes('thinking');
    const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, retarget.transform);
    const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: unknown): import('three').AnimationClip } }).animationBuilder;
    const clip = builder.build(vmd, mesh);
    const stage = new HerLifeStage(async () => clip);
    const blended = new Set<Bone>();
    const view = { activity: 'thinking' as const, since: 0, until: Number.MAX_SAFE_INTEGER, source: 'rule' as const, lookUp: null };
    const gates = { expressive: true, engaged: false, bodyOwned: false, asleep: false, posture: 100 };
    for (let frame = 0; frame < 120; frame++) {
      stage.frame(0.1, { owner: mesh, view, gates, nowMs: 0 });
      stage.applyPose({ blend: (bone, _target, weight) => { if (weight > 1e-6) blended.add(bone); } });
      if (frame < 4) await Promise.resolve();
    }
    const helper = helpers[0];
    assert.ok(!blended.has(helper), 'HerLifeStage bound a track named after the chest helper and blended it; it must never move a helper outside the hand');
  } finally { close(); }
});

test('her life\'s poses take a finger name in its own hand: a chest helper sharing the ring root\'s name neither hides the real ring nor moves', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, '右薬指１'), helper = boneNamed(mesh, '右肩連'); // ui-zh-ok: MMD bone names (her shoulder helper, under her chest)
    helper.name = '右薬指１'; // ui-zh-ok: MMD bone name
    const bytes = bundledMotionBytes('thinking');
    const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: unknown): import('three').AnimationClip } }).animationBuilder;
    const clip = builder.build(vmd, mesh);
    const stage = new HerLifeStage(async () => clip);
    const blended = new Set<Bone>();
    const view = { activity: 'thinking' as const, since: 0, until: Number.MAX_SAFE_INTEGER, source: 'rule' as const, lookUp: null };
    const gates = { expressive: true, engaged: false, bodyOwned: false, asleep: false, posture: 100 };
    for (let frame = 0; frame < 120; frame++) {
      stage.frame(0.1, { owner: mesh, view, gates, nowMs: 0 });
      stage.applyPose({ blend: (bone, _target, weight) => { if (weight > 1e-6) blended.add(bone); } });
      if (frame < 4) await Promise.resolve();
    }
    assert.ok(blended.has(real), 'the real ring root is posed (it was dropped as a shared name)');
    assert.ok(!blended.has(helper), 'the helper never is');
  } finally { close(); }
});

// c609 4.1 (DeepSeek), ported: a profile saved by version 8 is computed again.
const PRE_CHANGE_VERSION = 8;
test('A4: an old pre-change cached profile with no ring mapping must be recomputed, not leave the ring track dropped', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    boneNamed(mesh, '右薬指１').name = 'RightRing1'; // ui-zh-ok: MMD bone name
    boneNamed(mesh, '右肩連').name = '右薬指１'; // ui-zh-ok: helper under the chest, before the real finger
    const fresh = new StageModelProfile(mesh, { reviewed: false });
    const freshProfile = fresh.profile!;
    assert.equal(freshProfile.bones.fingers?.ring1Right?.name, 'RightRing1', 'fresh profile maps the real ring root');
    const realIndex = mesh.skeleton.bones.indexOf(boneNamed(mesh, 'RightRing1'));
    // What the old mapFingers saved for this model at version 8: the helper and the real
    // root both read as ring joint 1, so old code reported duplicate and mapped no ring slots.
    const old = structuredClone(freshProfile);
    old.version = PRE_CHANGE_VERSION as typeof old.version;
    delete old.bones.fingers.ring1Right; delete old.bones.fingers.ring2Right; delete old.bones.fingers.ring3Right;
    old.bones.fingerIssues = old.bones.fingerIssues.filter(row => row.finger !== 'ringRight');
    old.bones.fingerIssues.push({ finger: 'ringRight', reason: 'duplicate' });
    assert.equal(acceptCachedProfile(old, fresh.identity()!), null, 'a profile saved before the finger-ownership change must not be accepted as current');
    assert.throws(() => validateStoredModelProfile(old), 'Codex T-1886: the host refuses to store an older version over the current one');
    const restored = new StageModelProfile(mesh, { reviewed: false, cached: old });
    assert.equal(restored.source, 'computed', 'the old profile is recomputed');
    assert.equal(restored.profile?.bones.fingers?.ring1Right?.name, 'RightRing1',
      `recomputed profile maps the real ring root (old profile was taken from cache: source=${restored.source})`);
    const retarget = new StageMotionRetarget(mesh, restored.profile, { reviewed: false });
    assert.equal(retarget.rig?.fingers?.ring1Right, realIndex, 'the retarget aims the ring track at the real finger');
  } finally { close(); }
});
