// DeepSeek c599 #1 (docs/claude/2026-12-15-arm-finger-root-mouth-cover.md): a mixed-language rig (arm and wrist by MMD names, the middle
// finger by English ones) with a twist helper `RightMiddle1Twist` beside the real `RightMiddle1`, listed first. The finger-name reader ignored
// the unknown word, so the helper read as middle joint 1, the lookup's fallback took it, and the arm reach built the hand on it (palm and
// curls from a helper). Now a helper word makes a name no finger part at all (universal-skeleton.ts), and two bones that both read as one
// joint with no exact name are not guessed between (bone-lookup.ts): the arm reach leaves that hand alone. Ordinary MMD, English and
// standard-body (VRM) rigs read as before. Real ArmReach, synthetic bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, type SkinnedMesh } from 'three';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';
import { fingerPartOfName, fingerSlotOfName } from '../shared/foundation/universal-skeleton';
import { boneByNames, fingerJointAmbiguous } from '../shared/foundation/bone-lookup';
import { buildModelProfile } from '../shared/stage/model-profile';
import { readGene } from './helpers/bundled-motions';
import { profileInput } from './helpers/model-fixtures';

type SideView = { s: number; fingerBones: Bone[] };
const right = (reach: ArmReach) => (reach as unknown as { sides: SideView[] }).sides.find(s => s.s === -1);

/** Adds `name` under `parent` and lists it at `at` in the skeleton (a renamed rig may order bones any way). */
function withBone(mesh: SkinnedMesh, name: string, parent: Bone, at: number, x = -0.7): Bone {
  const bone = new Bone(); bone.name = name; bone.position.set(x, 0, 0); parent.add(bone);
  const bones = mesh.skeleton.bones.slice(); bones.splice(at, 0, bone);
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  return bone;
}

test('c599 #1: a twist helper listed before the real joint 1 is not the finger root', () => {
  const mesh = armBody({ '右中指１': 'RightMiddle1' }); // ui-zh-ok: MMD bone name
  const real = mesh.skeleton.bones.find(b => b.name === 'RightMiddle1')!;
  const twist = withBone(mesh, 'RightMiddle1Twist', boneOf(mesh, '右手首'), mesh.skeleton.bones.indexOf(real)); // ui-zh-ok: MMD bone name
  const side = right(new ArmReach(mesh));
  assert.ok(side, 'the right arm is built');
  assert.ok(!side.fingerBones.includes(twist), 'the helper is not one of the finger joints');
  assert.ok(side.fingerBones.includes(real), 'the real joint 1 is the finger root');
});

test('c599 #1: a twist helper between the wrist and joint 1 is a palm bone, not the root', () => {
  const mesh = armBody({ '右中指１': 'RightMiddle1' }); // ui-zh-ok: MMD bone name
  const real = mesh.skeleton.bones.find(b => b.name === 'RightMiddle1')!, wrist = boneOf(mesh, '右手首'); // ui-zh-ok: MMD bone name
  const twist = withBone(mesh, 'RightMiddle1Twist', wrist, mesh.skeleton.bones.indexOf(real), -0.1);
  wrist.remove(real); twist.add(real); real.position.x = -0.6;
  mesh.updateMatrixWorld(true); mesh.skeleton.calculateInverses();
  const side = right(new ArmReach(mesh));
  assert.ok(side && !side.fingerBones.includes(twist) && side.fingerBones.includes(real), 'the real joint 1 is the root under the helper');
});

test('c599 #1: two bones that both read as one joint (no exact name) leave that hand alone', () => {
  const mesh = armBody({ '右中指１': 'RightMiddle1' }); // ui-zh-ok: MMD bone name
  const real = mesh.skeleton.bones.find(b => b.name === 'RightMiddle1')!;
  withBone(mesh, 'Right_Middle_1', boneOf(mesh, '右手首'), mesh.skeleton.bones.indexOf(real)); // ui-zh-ok: MMD bone name
  const bones = mesh.skeleton.bones;
  assert.equal(fingerJointAmbiguous(bones, '右中指１'), true); // ui-zh-ok: MMD bone name
  assert.equal(boneByNames(bones, ['右中指１']), null, 'neither is guessed'); // ui-zh-ok: MMD bone name
  const reach = new ArmReach(mesh);
  assert.equal(right(reach), undefined, 'the right hand is left alone');
  assert.equal(reach.can('right', 'mouth'), false);
  assert.equal(reach.can('left', 'wave-small'), true, 'the other hand is untouched');
});

test('c599 #1: helper words make no finger part; ordinary finger names read exactly as before', () => {
  for (const helper of ['RightMiddle1Twist', 'Index1_R_roll', 'LeftThumb1Helper', 'J_Adj_R_Middle1', 'RightRing2_捩', 'RightHandIndex1_IK', 'MCH-f_middle.01.R']) // ui-zh-ok: a helper word inside a model file
    assert.equal(fingerPartOfName(helper), null, helper);
  const read = (name: string) => { const p = fingerPartOfName(name); return p && `${p.side}:${p.finger}:${p.joint}${p.tip ? ':tip' : ''}`; };
  const expected: Record<string, string | null> = {
    'RightIndex1': 'right:index:1', 'Index1_R': 'right:index:1', 'LeftHandThumb1': 'left:thumb:1', 'J_Bip_L_Index1': 'left:index:1', 'thumb_l': 'left:thumb:null',
    'mixamorig:RightHandMiddle1': 'right:middle:1', 'mixamorig:RightHandIndex4': 'right:index:4', 'DEF-f_middle.01.R': 'right:middle:null',
    'RightIndexTip': 'right:index:null:tip', 'LeftLittleProximal': 'left:little:null', '右人指１': 'right:index:1', '左親指０': 'left:thumb:0', // ui-zh-ok: MMD bone names
    '右人指先': 'right:index:null:tip', '左手食指1': 'left:index:1', // ui-zh-ok: MMD and Chinese bone names
  };
  for (const [name, want] of Object.entries(expected)) assert.equal(read(name), want, name);
  assert.equal(fingerSlotOfName('RightMiddle1Twist'), null);
});

test('c599 #1: ordinary rigs keep their hands (MMD names, English names, a single English joint per finger)', () => {
  for (const names of [{} as Record<string, string>, { '右中指１': 'RightMiddle1', '右人指１': 'RightIndex1', '右小指１': 'RightLittle1' }]) { // ui-zh-ok: MMD bone names
    const mesh = armBody(names), side = right(new ArmReach(mesh));
    assert.ok(side, 'the right hand is built');
    assert.equal(side.fingerBones.length, 3, 'its three roots');
  }
});

test('c599 #1: the model profile maps the real joints, not a helper beside joint 1 (Gene, middle finger renamed to English)', () => {
  const gene = readGene();
  const bones = gene.bones.map(bone => ({ ...bone, position: [...bone.position] as [number, number, number] }));
  for (const [k, digit] of ['１', '２', '３'].entries()) bones.find(b => b.name === `右中指${digit}`)!.name = `RightMiddle${k + 1}`; // ui-zh-ok: MMD bone names
  const wrist = bones.findIndex(b => b.name === '右手首'); // ui-zh-ok: MMD bone name
  const at = bones.findIndex(b => b.name === 'RightMiddle1');
  bones.push({ ...bones[at], name: 'RightMiddle1Twist', parent: wrist });
  const profile = buildModelProfile(profileInput({ positions: gene.positions, skinBone: gene.skinBone, bones, morphs: [] }));
  assert.equal(profile.bones.fingers.middle1Right?.name, 'RightMiddle1', 'joint 1 is the real bone');
  assert.ok(!profile.bones.fingerIssues.some(issue => issue.finger === 'middleRight'), 'no numbering or duplicate issue from the helper');
});
