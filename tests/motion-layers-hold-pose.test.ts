/**
 * 「测试：待机定格」's held pose (src/stage/motion-layers.ts holdPose), straight on a synthetic skeleton (no model files): weight 0 is the
 * identity (no held Action, the same pose as a run that never held); weight 1 shows the pose clip's first frame and stands on it while the
 * playing pose's clock runs under it; dropping gives the playing pose exactly its weight back and uncaches the held Action; a pose replaced
 * while held (a picked pose) leaves no held Action behind and the new pose is held too. The window's frame-loop test
 * (unbound-stand-still.test.ts) shows the two models stand in the same place; this shows the place is the pose's first frame and that
 * letting go really lets go (a frame-loop test alone passes if the pose stays held, since her idle moves the head either way).
 * C-493 item 4: a legacy pose layer (one picked motion, every track in it) also carries her face: only her body is held, the face plays on.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimationClip, Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, NumberKeyframeTrack, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3,
  type KeyframeTrack } from 'three';
import { LayeredMmdAnimation } from '../src/stage/motion-layers';

interface Action { getClip(): AnimationClip; weight: number; timeScale: number }
interface Mixer { _actions: Action[] }
const axis = new Vector3(0, 0, 1);
const orientation = (angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const rotation = (name: string, times: number[], angles: number[]) =>
  new QuaternionKeyframeTrack(`.bones[${name}].quaternion`, times, angles.flatMap(angle => orientation(angle).toArray()));
const clip = (name: string, tracks: KeyframeTrack[], duration: number) => new AnimationClip(name, duration, tracks);
/** The largest component difference: the mixer's quaternions are not exactly unit length, so angleTo is not 0 on equal values. */
const turned = (value: Quaternion, towards: Quaternion) => Math.max(...value.toArray().map((number, index) => Math.abs(number - towards.toArray()[index])));

function fixture() {
  const geometry = new BufferGeometry(); geometry.userData.MMD = { iks: [], grants: [] };
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3)); geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 0], 3)]; // one face morph
  const material = new MeshBasicMaterial(), mesh = new SkinnedMesh(geometry, material);
  const bones = Object.fromEntries(['センター', '上半身', '頭', '左腕', '左足'].map(name => { const bone = new Bone(); bone.name = name; mesh.add(bone); return [name, bone]; }));
  mesh.bind(new Skeleton(Object.values(bones)));
  const animation = new LayeredMmdAnimation(mesh);
  const mixer = animation.helper.objects.get(mesh)!.mixer! as unknown as Mixer;
  const dispose = () => { animation.dispose(); mesh.skeleton.dispose(); geometry.dispose(); material.dispose(); };
  return { mesh, bones, animation, mixer, dispose };
}
const pose = (suffix = '') => clip(`stand${suffix}`, [rotation('センター', [0, 4], [0, 0.3]), rotation('上半身', [0, 4], [0.1, 0.2]), rotation('頭', [0, 4], [0.05, 0.35]), rotation('左腕', [0, 4], [0.2, 0.5])], 4);
const poseAction = (mixer: Mixer) => mixer._actions.find(action => /^stand.*:pose$/.test(action.getClip().name))!;
const heldActions = (mixer: Mixer) => mixer._actions.filter(action => action.getClip().name.endsWith(':held'));
const faceAction = (mixer: Mixer) => mixer._actions.find(action => action.getClip().name.endsWith(':face') && action.getClip().name.startsWith('stand'));
const bonesOf = (mesh: SkinnedMesh) => mesh.skeleton.bones.map(bone => ({ position: bone.position.clone(), quaternion: bone.quaternion.clone() }));
const apart = (left: ReturnType<typeof bonesOf>, right: ReturnType<typeof bonesOf>) => Math.max(...left.map((bone, index) =>
  Math.max(bone.position.distanceTo(right[index].position), turned(bone.quaternion, right[index].quaternion))));

test('holdPose: weight 0 is the identity; the hold is the pose\'s first frame; the playing pose is given back on drop', () => {
  const a = fixture(), reference = fixture();
  try {
    a.animation.setClips({ pose: pose('A'), gesture: null, expression: null }); reference.animation.setClips({ pose: pose('R'), gesture: null, expression: null });
    const step = (seconds: number) => { a.animation.helper.update(seconds); reference.animation.helper.update(seconds); };
    for (let i = 0; i < 10; i++) step(1 / 60);
    const actions = a.mixer._actions.length;
    a.animation.holdPose(0);
    assert.equal(a.mixer._actions.length, actions, 'no held Action at weight 0');
    step(1 / 60);
    assert.ok(apart(bonesOf(a.mesh), bonesOf(reference.mesh)) < 1e-9, 'weight 0: the same pose as the run that never held');
    // The pose's value at its first key: hold at 1 and the tracked bones stand on it.
    a.animation.holdPose(1);
    step(1 / 60);
    assert.equal(poseAction(a.mixer).weight, 0, 'the playing pose gives its weight to the held copy');
    assert.equal(heldActions(a.mixer).length, 1, 'one held Action');
    const held = bonesOf(a.mesh);
    for (const [name, angle] of [['センター', 0], ['上半身', 0.1], ['頭', 0.05], ['左腕', 0.2]] as const)
      assert.ok(turned(a.bones[name].quaternion, orientation(angle)) < 1e-6, `${name}: the first frame (${angle}), not the current one`);
    step(2);
    assert.ok(apart(bonesOf(a.mesh), held) < 1e-9, 'the hold stands still while the pose clock runs under it');
    // Drop: the held copy goes, the playing pose's weight is exactly 1, and its clock went on with the reference's.
    a.animation.holdPose(0);
    assert.equal(a.mixer._actions.length, actions, 'the held Action is uncached');
    assert.equal(poseAction(a.mixer).weight, 1, 'the playing pose has its weight back');
    assert.equal(heldActions(a.mixer).length, 0);
    step(1 / 60);
    assert.ok(apart(bonesOf(a.mesh), bonesOf(reference.mesh)) < 1e-9, 'after the drop: what the same run without a hold shows');
  } finally { a.dispose(); reference.dispose(); }
});

test('holdPose: a pose replaced while held leaves no held Action behind and gives the new pose its weight', () => {
  const a = fixture();
  try {
    a.animation.setClips({ pose: pose('A'), gesture: null, expression: null });
    for (let i = 0; i < 10; i++) a.animation.helper.update(1 / 60);
    a.animation.holdPose(1); a.animation.helper.update(1 / 60);
    assert.equal(heldActions(a.mixer).length, 1);
    a.animation.setClips({ pose: pose('B'), gesture: null, expression: null }); // the pose layer is rebuilt, as picking a pose does
    assert.equal(heldActions(a.mixer).length, 0, 'the old held copy is gone');
    assert.equal(poseAction(a.mixer).weight, 1, 'the new pose plays until the next hold frame');
    a.animation.holdPose(1); a.animation.helper.update(1 / 60);
    assert.equal(poseAction(a.mixer).weight, 0);
    assert.equal(heldActions(a.mixer).length, 1, 'the new pose is held too');
    a.animation.holdPose(0);
    assert.equal(poseAction(a.mixer).weight, 1);
    assert.equal(heldActions(a.mixer).length, 0);
  } finally { a.dispose(); }
});

// ---- C-493 item 4: a legacy pose layer's face ------------------------------------------------------------------------------------
/** One picked motion (legacy: every track in the pose layer): the body of `pose` and a smile that goes 0.8 → 0 over its 4 s. */
const legacyMotion = (suffix = '') => clip(`stand${suffix}`, [...pose(suffix).tracks, new NumberKeyframeTrack('.morphTargetInfluences[0]', [0, 4], [0.8, 0])], 4);
const smile = (mesh: SkinnedMesh) => mesh.morphTargetInfluences![0];
const frameOf = (mesh: SkinnedMesh) => [...bonesOf(mesh).flatMap(bone => [...bone.position.toArray(), ...bone.quaternion.toArray()]), smile(mesh)];

test('holdPose, legacy pose layer: weight 0 changes nothing, frame for frame; held, only her body stands still, the motion\'s face plays on', () => {
  const a = fixture(), reference = fixture();
  try {
    a.animation.setClips({ pose: legacyMotion('A'), gesture: null, expression: null }, { legacy: true });
    reference.animation.setClips({ pose: legacyMotion('R'), gesture: null, expression: null }, { legacy: true });
    const actions = a.mixer._actions.length;
    const step = (seconds: number) => { a.animation.helper.update(seconds); reference.animation.helper.update(seconds); };
    for (let i = 0; i < 30; i++) {
      a.animation.holdPose(0); step(1 / 60);
      assert.deepEqual(frameOf(a.mesh), frameOf(reference.mesh), `weight 0, frame ${i}: exactly the run that never held`);
    }
    assert.equal(a.mixer._actions.length, actions, 'weight 0: no Action added');
    assert.ok(Math.abs(smile(reference.mesh) - 0.7) < 1e-6, `sanity: the face moves with the clock (${smile(reference.mesh)})`);
    for (const weight of [0.5, 1]) {
      a.animation.holdPose(weight); step(1 / 60);
      for (let i = 0; i < 30; i++) { a.animation.holdPose(weight); step(1 / 60); }
      assert.ok(Math.abs(smile(a.mesh) - smile(reference.mesh)) < 1e-6, `held at ${weight}: the face plays on (${smile(a.mesh)}, the motion ${smile(reference.mesh)})`);
    }
    for (const [name, angle] of [['センター', 0], ['上半身', 0.1], ['頭', 0.05], ['左腕', 0.2]] as const)
      assert.ok(turned(a.bones[name].quaternion, orientation(angle)) < 1e-6, `${name}: her body stands on the first frame`);
    assert.equal(heldActions(a.mixer).length, 1);
    a.animation.holdPose(0);
    assert.equal(a.mixer._actions.length, actions, 'let go: what it added is uncached');
    assert.equal(poseAction(a.mixer).weight, 1);
    step(1 / 60);
    assert.deepEqual(frameOf(a.mesh), frameOf(reference.mesh), 'let go: exactly the run that never held');
  } finally { a.dispose(); reference.dispose(); }
});

test('holdPose, legacy pose layer: the face copy follows the pose\'s clock speed too (C-495: a pose retimed after the copy was made is not split between two times)', () => {
  const a = fixture(), reference = fixture();
  try {
    a.animation.setClips({ pose: legacyMotion('A'), gesture: null, expression: null }, { legacy: true });
    reference.animation.setClips({ pose: legacyMotion('R'), gesture: null, expression: null }, { legacy: true });
    const step = (seconds: number) => { a.animation.helper.update(seconds); reference.animation.helper.update(seconds); };
    for (let i = 0; i < 30; i++) { a.animation.holdPose(0.5); step(1 / 60); }
    // The playing pose is retimed after the held copy was made (a probe slows the stage, a caller retimes the motion): the copy must
    // sample the same time of the same face, or the blend is the face at two different times (measured: 0.0017 on a 4 s smile at 60 fps).
    poseAction(a.mixer).timeScale = 2; poseAction(reference.mixer).timeScale = 2;
    for (let i = 0; i < 30; i++) { a.animation.holdPose(0.5); step(1 / 60); }
    assert.equal(faceAction(a.mixer)?.timeScale, 2, 'the face copy follows the pose\'s speed');
    assert.ok(Math.abs(smile(a.mesh) - smile(reference.mesh)) < 1e-6, `held at 0.5: the face is the motion's own (${smile(a.mesh)} vs ${smile(reference.mesh)})`);
  } finally { a.dispose(); reference.dispose(); }
});

test('holdPose, a split pose layer (no face in it): nothing else is added, as before', () => {
  const a = fixture();
  try {
    a.animation.setClips({ pose: pose('A'), gesture: null, expression: legacyMotion('E') });
    const actions = a.mixer._actions.length;
    a.animation.holdPose(1); a.animation.helper.update(1 / 60);
    assert.equal(a.mixer._actions.length, actions + 1, 'one held copy, nothing for a face the pose layer does not have');
    a.animation.holdPose(0);
    assert.equal(a.mixer._actions.length, actions);
  } finally { a.dispose(); }
});
