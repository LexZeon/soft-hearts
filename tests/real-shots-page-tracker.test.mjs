// The real-picture tool's action tracker (scripts/model-shots/real-shots-page.mjs trackStart / trackStop), run in Node on three.js bones
// through a fake renderer (tests/helpers/real-shots-page-harness.mjs). C-487 (DeepSeek's review): the old tracker added up world turns, so
// a shoulder counted three times and the clap kept its arms-flung-open frame, not the palms together; idle sway was kept as an action; a
// swapped model was watched through its detached bones. Each case below failed on that tracker.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Object3D } from 'three';
import * as page from '../scripts/model-shots/real-shots-page.mjs';
import { ARM_NAMES, draw, installed, keptFrame, makeBody, turn } from './helpers/real-shots-page-harness.mjs';

/** Starts a tracker on a fresh body, draws the rest frame, then one frame per pose; returns trackStop() and the kept frame. */
function run({ pick = null, minMoved = 12, poses, setup }) {
  const env = installed(page), scene = new Object3D(), body = makeBody(scene);
  setup?.(body, scene);
  page.trackStart({ label: 'shot', bones: ARM_NAMES, pick, minMoved });
  draw(env, scene); // frame 1: where she started
  for (const pose of poses) { for (const bone of ARM_NAMES) turn(body[bone], 0); pose(body); draw(env, scene); }
  return { info: page.trackStop(), kept: keptFrame('shot') };
}
const HANDS = ['leftHand', 'rightHand'];
/** Both upper arms turned forward round the vertical by `degrees`: the hands come together in front (they meet near 110°). */
const forward = degrees => body => { turn(body.leftUpperArm, degrees, 'y'); turn(body.rightUpperArm, -degrees, 'y'); };

test('without a pick, the arms\' own joint turns choose: a folded elbow is not beaten by a straight shoulder counted three times', () => {
  const { info, kept } = run({ poses: [
    body => turn(body.rightUpperArm, 45),                                         // frame 2: world turns 45 x 3 = 135, own turns 45
    body => { turn(body.rightUpperArm, 60); turn(body.rightLowerArm, -70); },    // frame 3: world 60 + 10 + 10 = 80, own 60 + 70 = 130
  ] });
  assert.equal(kept, 3);
  assert.equal(info.kind, 'angle');
  assert.equal(info.degrees, 130);
});

test('idle-sized sway is not an action: nothing is kept below the 12° gate, and the largest turn is reported', () => {
  const { info, kept } = run({ poses: [body => turn(body.rightUpperArm, 2), body => turn(body.leftLowerArm, 8.7)] });
  assert.equal(kept, null);
  assert.equal(info.found, false);
  assert.equal(info.moved, 8.7);
});

test('the clap keeps the palms together, not the frame where the arms turned most', () => {
  const { info, kept } = run({ pick: { kind: 'together', points: HANDS }, poses: [forward(60), forward(110), forward(150)] });
  assert.equal(info.kind, 'together');
  assert.equal(kept, 3, 'frame 3 (110°) has the hands meeting; frame 4 (150°) turned more but the hands crossed apart');
  const plain = run({ poses: [forward(60), forward(110), forward(150)] });
  assert.equal(plain.kept, 4, 'the joint-turn rule alone would have kept the wrong frame');
});

test('both hands up keeps the frame where the lower hand is highest, not one hand high and the other down', () => {
  const poses = [
    body => { turn(body.leftUpperArm, 85, 'z'); turn(body.rightUpperArm, 85, 'z'); }, // frame 2: left up, right down (more turning)
    body => { turn(body.leftUpperArm, 40, 'z'); turn(body.rightUpperArm, -40, 'z'); }, // frame 3: both up
  ];
  assert.equal(run({ pick: { kind: 'highest', points: HANDS }, poses }).kept, 3);
  assert.equal(run({ poses }).kept, 2);
});

test('cover-face keeps a hand nearest the face; open-arms keeps the hands furthest apart', () => {
  const nearFace = (body) => { body.head.position.set(0.03, 1.4, -0.47); };
  const faceRun = run({ pick: { kind: 'to-face', points: HANDS, ref: 'head' }, setup: nearFace, poses: [
    body => { turn(body.leftUpperArm, 90, 'z'); turn(body.rightUpperArm, -90, 'z'); }, // frame 2: arms high, 180° of turning
    body => turn(body.leftUpperArm, 110, 'y'),                                       // frame 3: the left hand at her face
  ] });
  assert.equal(faceRun.info.kind, 'to-face');
  assert.equal(faceRun.kept, 3);
  const apart = run({ pick: { kind: 'apart', points: HANDS }, poses: [forward(110), forward(15)] });
  assert.equal(apart.kept, 3);
});

test('a pick whose bone is not in the scene falls back to the joint turns (and says so)', () => {
  const { info, kept } = run({ pick: { kind: 'to-face', points: HANDS, ref: 'noSuchHead' }, poses: [forward(30), forward(60)] });
  assert.equal(info.kind, 'angle');
  assert.equal(kept, 3);
});

test('a model swapped during a watch is found again in the scene and watched from its own rest', () => {
  const env = installed(page), scene = new Object3D(), first = makeBody(scene, 'first');
  page.trackStart({ label: 'swap', bones: ARM_NAMES, minMoved: 12 });
  draw(env, scene);
  scene.remove(first.root); // its bones keep their parents; only the root left the scene
  const second = makeBody(scene, 'second');
  draw(env, scene);          // the new model at rest: the tracker starts again here
  turn(second.rightUpperArm, 60); draw(env, scene);
  const info = page.trackStop();
  assert.equal(keptFrame('swap'), 3);
  assert.equal(info.bones, ARM_NAMES.length);
});

test('a name the loader suffixed resolves to the bone, not a mesh that kept the bare name; two bones of one name are reported', () => {
  const env = installed(page), scene = new Object3D();
  const mesh = new Object3D(); mesh.name = 'Arm'; scene.add(mesh);
  const bone = new Bone(); bone.name = 'Arm_1'; scene.add(bone);
  const twinA = new Bone(); twinA.name = 'Twin'; scene.add(twinA);
  const twinB = new Bone(); twinB.name = 'Twin'; scene.add(twinB);
  page.trackStart({ label: 'names', bones: ['Arm', 'Twin'], minMoved: 12 });
  draw(env, scene);
  turn(bone, 30); draw(env, scene);
  turn(mesh, 90); draw(env, scene); // the mesh is not watched: this frame is not better
  const info = page.trackStop();
  assert.equal(keptFrame('names'), 2);
  assert.equal(info.bones, 2);
  assert.deepEqual(info.ambiguous, ['Twin']);
});

test('the head path is unchanged: its world turn, any movement counts', () => {
  const env = installed(page), scene = new Object3D();
  const head = new Bone(); head.name = 'J_Bip_C_Head'; scene.add(head);
  page.trackStart({ label: 'nod' });
  draw(env, scene);
  head.rotation.x = 10 * Math.PI / 180; draw(env, scene);
  head.rotation.x = 4 * Math.PI / 180; draw(env, scene);
  const info = page.trackStop();
  assert.equal(keptFrame('nod'), 2);
  assert.equal(info.bones, 1);
  assert.equal(info.degrees, 10);
});
