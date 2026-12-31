// Finger ownership round 2: one wrist, picked the same way by every reader (docs/claude/2026-12-20-finger-ownership.md「第二轮」;
// shared/foundation/hand-ownership.ts wristPick). Codex T-1870 (no standard wrist name, a helper named RightHand before the real RightWrist:
// the check-up took the real wrist, both clip players the helper, and the greeting's ring track went to the helper's child), T-1873 (the
// same with the helper under the same elbow: no reader may guess). The bundled models with bones renamed at test time, and synthetic rigs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { HandOwnership, firstNameMisses, wristOf, wristPick, type OwnedBone } from '../shared/foundation/hand-ownership';
import { armOn, boneByNames } from '../shared/foundation/bone-lookup';
import { profileWrists } from '../shared/stage/profile-wrists';
import { HerActionPlayer } from '../src/initiative/her-action';
import { LayeredMmdAnimation } from '../src/stage/motion-layers';
import { StageModelProfile } from '../src/stage/model-profile';
import { StageMotionRetarget } from '../src/actions/motion-retarget';
import { ArmReach } from '../src/unbound/arm-reach';
import { parseVmdWith } from '../src/foundation/vmd';
import { withKeyframeInterpolation } from '../src/stage/keyframe-interpolation';
import { withoutGrants } from '../src/unbound/window-mode/window-clips';
import { ownedFingerIndex } from '../shared/actions/retarget-owned-finger';
import { bundledMotionBytes } from './helpers/bundled-motions';
import { boneNamed, loadModel, snapshot, turnedDeg, type ModelName } from './helpers/finger-owner-rigs';

const RING = '右薬指１', WRIST = '右手首'; // ui-zh-ok: MMD bone names

// ---- synthetic rigs: names and parents only ----------------------------------------------------------------------------------------------
type Node = { name: string; parent: Node | null };
function rig(build: (add: (name: string, parent: Node | null) => Node) => void): Node[] {
  const bones: Node[] = [];
  build((name, parent) => { const b = { name, parent }; bones.push(b); return b; });
  return bones;
}
/** A right arm: 上半身 → 右肩 → 右腕 → 右腕捩 → 右ひじ → 右手捩 → `wrist`, with a ring chain under the wrist. ui-zh-ok: MMD bone names */
function rightArm(add: (name: string, parent: Node | null) => Node, wrist: string, chest = add('上半身', null)) { // ui-zh-ok
  const elbow = add('右ひじ', add('右腕捩', add('右腕', add('右肩', chest)))); // ui-zh-ok
  const hand = add(wrist, add('右手捩', elbow)); // ui-zh-ok
  const ring = add(RING, hand); add('右薬指２', ring); // ui-zh-ok
  return { chest, elbow, hand, ring };
}

test('T-1870, structural: a helper named like the wrist under her chest is never the wrist, whichever comes first', () => {
  for (const order of ['before', 'after'] as const) {
    let real: Node | null = null, realRing: Node | null = null, helper: Node | null = null;
    const bones = rig(add => {
      const chest = add('上半身', null); // ui-zh-ok
      const make = () => { helper = add('RightHand', chest); add(RING, helper); };
      if (order === 'before') make();
      const arm = rightArm(add, 'RightWrist', chest); real = arm.hand; realRing = arm.ring;
      if (order === 'after') make();
    });
    assert.equal(wristOf(bones, 'right'), real, `${order}: the wrist is the end of the arm chain`);
    assert.equal(boneByNames(bones, [WRIST]), real, `${order}: the name lookup gives the same wrist`);
    assert.equal(new HandOwnership(bones).finger(RING).bone, realRing, `${order}: the ring is the real hand's`);
    assert.equal(profileWrists(bones.map(b => ({ name: b.name, parent: bones.indexOf(b.parent as Node) }))).wristRight.index, bones.indexOf(real!), `${order}: the profile's wrist is the same bone`);
    assert.notEqual(helper, null);
  }
});

test('a twin named exactly 右手首 under her head, before the real one: the real one, for the lookup and the hand alike', () => { // ui-zh-ok
  let real: Node | null = null, ring: Node | null = null;
  const bones = rig(add => {
    const chest = add('上半身', null), head = add('頭', chest); // ui-zh-ok
    add(RING, add(WRIST, head));
    const arm = rightArm(add, WRIST, chest); real = arm.hand; ring = arm.ring;
  });
  assert.equal(wristOf(bones, 'right'), real);
  assert.equal(boneByNames(bones, [WRIST]), real, 'exact name: the one on the arm chain');
  assert.equal(new HandOwnership(bones).finger(RING).bone, ring);
});

test('T-1873: two wrists under the same elbow, neither below the other: unclear, and no reader guesses', () => {
  for (const names of [['RightWrist', 'RightHand'], [WRIST, 'RightHand'], [WRIST, WRIST]] as const) for (const flip of [false, true]) {
    const bones = rig(add => {
      const arm = rightArm(add, flip ? names[1] : names[0]);
      add(RING, add(flip ? names[0] : names[1], arm.elbow));
    });
    const label = `${names.join(' + ')}${flip ? ' (flipped)' : ''}`;
    assert.deepEqual(wristPick(bones, 'right'), { bone: null, unclear: true }, label);
    assert.equal(boneByNames(bones, [WRIST]), null, `${label}: the lookup finds no wrist`);
    const hands = new HandOwnership(bones);
    assert.equal(hands.wristUnclear('right'), true, label);
    assert.equal(hands.finger(RING).bone, null, `${label}: no hand, so no ring`);
    const wrists = profileWrists(bones.map(b => ({ name: b.name, parent: bones.indexOf(b.parent as Node) })));
    assert.deepEqual(wrists.wristRight, { index: null, unclear: true }, `${label}: the profile maps no wrist either`);
    assert.deepEqual(armOn(bones as unknown as Parameters<typeof armOn>[0], 'right'), { upper: null, elbow: null, wrist: null }, `${label}: no arm to write`);
  }
});

test('odd rigs, by structure: twist and IK bones, a palm named like a wrist, mirrored names, no arm names at all', () => {
  // IK and twist bones beside the chain: the wrist is still the chain's end; 右手首IK is not a wrist name. ui-zh-ok: MMD bone names
  let wrist: Node | null = null;
  let bones = rig(add => { const arm = rightArm(add, WRIST); wrist = arm.hand; add('右手首IK', arm.chest); add('右腕IK', add('右腕IK親', arm.chest)); add('右手捩連', arm.elbow); }); // ui-zh-ok
  assert.equal(wristOf(bones, 'right'), wrist, 'IK and twist bones');
  // A palm bone named like a wrist below the real one: the one nearest the elbow is the wrist, the palm is part of the hand.
  let palmRing: Node | null = null;
  bones = rig(add => { const arm = rightArm(add, 'RightWrist'); wrist = arm.hand; const palm = add('RightHand', arm.hand); palmRing = add('RightMiddle1', palm); });
  assert.equal(wristOf(bones, 'right'), wrist, 'palm below the wrist');
  assert.equal(new HandOwnership(bones).finger('右中指１').bone, palmRing, 'a finger under the palm is the hand\'s'); // ui-zh-ok
  // Mirrored: a bone named as the LEFT wrist under the right elbow is neither wrist (the left arm has its own chain).
  bones = rig(add => {
    const chest = add('上半身', null), arm = rightArm(add, 'LeftHand', chest); // ui-zh-ok
    add('左手首', add('左ひじ', add('左腕', chest))); // ui-zh-ok
    assert.ok(arm.hand);
  });
  assert.equal(wristOf(bones, 'right'), null, 'no bone reads as the right wrist');
  assert.equal(wristOf(bones, 'left')?.parent?.name, '左ひじ', 'the left wrist is the one under the left elbow, not the mislabelled one'); // ui-zh-ok
  // No elbow or upper arm by any name: nothing to check against, the one bone that reads as the wrist is it; two are unclear.
  bones = rig(add => { const chest = add('上半身', null); wrist = add('R_Hand', add('R_Elbow_x', chest)); }); // ui-zh-ok
  assert.equal(wristOf(bones, 'right'), wrist, 'no arm names: the only wrist-like bone');
  bones = rig(add => { const chest = add('上半身', null); add('R_Hand', chest); add('RightHand', chest); }); // ui-zh-ok
  assert.deepEqual(wristPick(bones, 'right'), { bone: null, unclear: true }, 'no arm names and two wrist-like bones: unclear');
  // An elbow by name but the only wrist-like bone not under it: off the chain, never the wrist.
  bones = rig(add => { const chest = add('上半身', null); add('右ひじ', add('右腕', chest)); add('RightHand', chest); }); // ui-zh-ok
  assert.equal(wristOf(bones, 'right'), null, 'off the chain');
});

// ---- the bundled models with bones renamed: every reader, the players' frames ------------------------------------------------------------
/** The scenario's bones: A the real wrist and its ring root, B the helper named like a wrist and its child named like the ring root. */
interface Case { label: string; model: ModelName; real: string; helper: string; helperChild: string; realName: string; helperName: string }
const CASES: readonly Case[] = [
  // ui-zh-ok: MMD bone names inside the model files (Gene's eyes under her head come before her right wrist; a cloak bone under her chest after it)
  { label: 'Gene, helper before', model: 'gene', real: WRIST, helper: '両目', helperChild: '両目先', realName: 'RightWrist', helperName: 'RightHand' },
  { label: 'Gene, helper after', model: 'gene', real: WRIST, helper: '前クローク1_2', helperChild: '前クローク1End', realName: 'RightWrist', helperName: 'RightHand' }, // ui-zh-ok
  { label: 'Gene, exact twin before', model: 'gene', real: WRIST, helper: '両目', helperChild: '両目先', realName: WRIST, helperName: WRIST }, // ui-zh-ok
  // Mumi's hood under her chest comes before her right wrist.
  { label: 'Mumi, helper before', model: 'mumi', real: WRIST, helper: 'J_Sec_C_Hood_01', helperChild: 'J_Sec_C_Hood_end_01', realName: 'RightWrist', helperName: 'RightHand' },
];

async function staged(c: Case) {
  const { mesh, close } = await loadModel(c.model);
  const real = boneNamed(mesh, c.real), helper = boneNamed(mesh, c.helper), helperRing = boneNamed(mesh, c.helperChild);
  const ring = real.children.find(b => b.name === RING) as Bone;
  real.name = c.realName; helper.name = c.helperName; helperRing.name = RING;
  return { mesh, close, real, helper, ring, helperRing };
}

function helloWave(mesh: SkinnedMesh, retarget?: StageMotionRetarget): AnimationClip {
  const bytes = bundledMotionBytes('hello-wave');
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, retarget?.transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  return builder.build(vmd, mesh);
}

/** Peak turn (deg) of each watched bone from rest: the greeting on the action player, then on the base mixer, `fps` frames a second for 2 s. */
export function playBoth(mesh: SkinnedMesh, clip: AnimationClip, watch: readonly Bone[], fps: number): { action: number[]; mixer: number[] } {
  const reset = snapshot(mesh), rest = watch.map(b => b.quaternion.clone()), action = watch.map(() => 0), mixer = watch.map(() => 0);
  const player = new HerActionPlayer(withoutGrants(mesh));
  assert.equal(player.play({ id: `w-${fps}-${Math.random()}`, clip, mode: 'arms' }), true);
  for (let f = 0; f < 2 * fps; f++) {
    player.restore(); reset();
    player.frame(1 / fps, { yield: false });
    watch.forEach((b, i) => { action[i] = Math.max(action[i], turnedDeg(b, rest[i])); });
  }
  player.restore(); reset();
  const layered = new LayeredMmdAnimation(mesh);
  layered.setClips({ pose: clip, gesture: null, expression: null });
  for (let f = 0; f < 2 * fps; f++) { layered.helper.update(1 / fps); watch.forEach((b, i) => { mixer[i] = Math.max(mixer[i], turnedDeg(b, rest[i])); }); }
  layered.dispose(); reset();
  return { action, mixer };
}

test('T-1870 on the bundled models: the check-up, the lookup, the arm reach and both players take the same wrist, and the greeting moves the real ring', async () => {
  for (const c of CASES) {
    const { mesh, close, real, helper, ring, helperRing } = await staged(c);
    try {
      // Bones are compared by index: a failing assert.equal on three.js bones would print the whole skeleton graph (it looks like a hang).
      const bones = mesh.skeleton.bones, at = (b: Bone | null) => b ? bones.indexOf(b) : -1;
      assert.equal(at(wristOf(bones, 'right')), at(real), `${c.label}: the wrist`);
      assert.equal(at(boneByNames(bones, [WRIST])), at(real), `${c.label}: the lookup`);
      const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
      assert.equal(profile.bones.map.wristRight?.index, bones.indexOf(real), `${c.label}: the check-up's wrist`);
      const retarget = new StageMotionRetarget(mesh, profile, { reviewed: false });
      assert.equal(ownedFingerIndex(retarget.rig!, RING), bones.indexOf(ring), `${c.label}: the retarget binds the ring by name in the same hand`);
      if (c.realName !== c.helperName) assert.equal(new ArmReach(mesh).can('right', 'wave-small'), true, `${c.label}: the arm reach finds the right arm (it took the helper before)`);
      for (const fps of [30, 60]) {
        const watch = [ring, helperRing, real, helper];
        const raw = playBoth(mesh, helloWave(mesh), watch, fps);
        assert.ok(raw.action[0] > 1 && raw.mixer[0] > 1, `${c.label} @${fps}: the real ring moves (${raw.action[0].toFixed(2)}°, ${raw.mixer[0].toFixed(2)}°)`);
        assert.ok(raw.action[1] < 1e-6 && raw.mixer[1] < 1e-6, `${c.label} @${fps}: the helper's child never does (${raw.action[1]}, ${raw.mixer[1]})`);
        assert.ok(raw.action[3] < 1e-6 && raw.mixer[3] < 1e-6, `${c.label} @${fps}: nor the helper itself (${raw.action[3]}, ${raw.mixer[3]})`);
        if (c.realName === WRIST) assert.ok(raw.mixer[2] > 1, `${c.label} @${fps}: the base mixer turns the real wrist, not its twin (${raw.mixer[2].toFixed(2)}°)`);
        const fitted = playBoth(mesh, helloWave(mesh, retarget), watch, fps);
        assert.ok(fitted.action[0] > 1 && fitted.action[1] < 1e-6 && fitted.mixer[1] < 1e-6 && fitted.action[3] < 1e-6 && fitted.mixer[3] < 1e-6,
          `${c.label} @${fps}, retargeted: the real ring moves, the helper and its child never (${fitted.action.map(v => v.toFixed(2)).join(' / ')})`);
      }
    } finally { close(); }
  }
});

test('T-1873 on Gene: a second wrist-like bone under the same elbow leaves the right hand unclear: no wrist anywhere, no finger written', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, WRIST), ring = boneNamed(mesh, RING), twin = boneNamed(mesh, '右手捩連'); // ui-zh-ok: a twist helper on her elbow
    real.name = 'RightWrist'; twin.name = 'RightHand';
    const hands = new HandOwnership(mesh.skeleton.bones);
    assert.ok(hands.wrist('right') === null); assert.equal(hands.wristUnclear('right'), true);
    assert.ok(boneByNames(mesh.skeleton.bones, [WRIST]) === null);
    const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
    assert.equal(profile.bones.map.wristRight, undefined, 'the check-up maps no right wrist');
    assert.ok(profile.bones.ambiguous.some(row => row.bone === 'wristRight'), 'and says it is ambiguous');
    assert.equal(profile.bones.fingers.ring1Right, undefined, 'nor any right finger');
    const peaks = playBoth(mesh, helloWave(mesh), [ring, twin], 30);
    // (the base mixer still turns the twin through its grant from 右手捩: that is the model's own link, not a track) ui-zh-ok: MMD bone name
    assert.ok(peaks.action[0] < 1e-6 && peaks.mixer[0] < 1e-6 && peaks.action[1] < 1e-6, `nothing of the right hand is written (${peaks.action}, ${peaks.mixer})`);
  } finally { close(); }
});

test('the bundled models: every wrist is the first bone of its name, so the base mixer reroutes nothing (Gene, Mumi, One)', async () => {
  for (const model of ['gene', 'mumi', 'one'] as const) {
    const { mesh, close } = await loadModel(model);
    try {
      const hands = new HandOwnership(mesh.skeleton.bones as readonly OwnedBone[]);
      assert.equal(hands.wrist('right')?.name, WRIST, model); assert.equal(hands.wrist('left')?.name, '左手首', model); // ui-zh-ok
      assert.equal(firstNameMisses(hands).size, 0, model);
    } finally { close(); }
  }
});
