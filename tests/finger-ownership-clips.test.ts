// Finger ownership in the clip binders and the humanoid map (docs/claude/2026-12-20-finger-ownership.md; shared/foundation/hand-ownership.ts):
// Codex T-1799 / T-1802 (the greeting clip bound its finger track to a helper of the same name, or to the helper with the standard name while
// the real finger had an English one), T-1800 (the base mixer, three's first bone of a name), and the model profile and retarget that feed them.
// The public Gene with bones renamed at test time; the bundled greeting (hello-wave) as the clip.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { HerActionPlayer } from '../src/initiative/her-action';
import { LayeredMmdAnimation } from '../src/stage/motion-layers';
import { StageModelProfile } from '../src/stage/model-profile';
import { StageMotionRetarget } from '../src/actions/motion-retarget';
import { parseVmdWith } from '../src/foundation/vmd';
import { withKeyframeInterpolation } from '../src/stage/keyframe-interpolation';
import { withoutGrants } from '../src/unbound/window-mode/window-clips';
import { lostByName, retargetTracks } from '../shared/actions/motion-retarget';
import { ownedFingerIndex } from '../shared/actions/retarget-owned-finger';
import { bundledMotionBytes } from './helpers/bundled-motions';
import { boneNamed, helperNamed, loadModel, snapshot, turnedDeg } from './helpers/finger-owner-rigs';

const RING = '右薬指１'; // ui-zh-ok: MMD bone name

function helloWave(mesh: SkinnedMesh, retarget?: StageMotionRetarget): AnimationClip {
  const bytes = bundledMotionBytes('hello-wave');
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, retarget?.transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  return builder.build(vmd, mesh);
}

/** Plays `clip` on the action player for 60 frames; the largest turn (deg) of each bone in `watch` from rest. */
function playAction(mesh: SkinnedMesh, clip: AnimationClip, watch: readonly Bone[]) {
  const reset = snapshot(mesh), rest = watch.map(b => b.quaternion.clone()), peak = watch.map(() => 0);
  const player = new HerActionPlayer(withoutGrants(mesh));
  const bound = player.bindable(clip);
  assert.equal(player.play({ id: `t-${Math.random()}`, clip, mode: 'arms' }), true);
  for (let f = 0; f < 60; f++) {
    player.restore(); reset();
    player.frame(1 / 30, { yield: false });
    watch.forEach((b, i) => { peak[i] = Math.max(peak[i], turnedDeg(b, rest[i])); });
  }
  player.restore(); reset();
  return { bound, peak };
}

test('T-1799/T-1802: the greeting\'s ring track drives the ring root in her hand, never a helper of that name, whichever comes first', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    for (const order of ['before', 'after'] as const) {
      const real = boneNamed(mesh, RING), helper = helperNamed(mesh, 'gene', order, RING);
      const { bound, peak } = playAction(mesh, helloWave(mesh), [real, helper]);
      assert.ok(bound.includes(`.bones[${RING}].quaternion`), `${order}: the ring track binds (it was dropped as a shared name)`);
      assert.ok(peak[0] > 1, `${order}: the real ring root moves (${peak[0].toFixed(2)}°)`);
      assert.ok(peak[1] < 1e-4, `${order}: the helper does not (${peak[1]})`);
      helper.name = order === 'before' ? '右肩連' : '前クローク1End'; // ui-zh-ok: MMD bone names, put back
    }
  } finally { close(); }
});

test('T-1799: the standard name on a helper and an English name on the real finger: the clip never binds the helper; through the retarget it drives the real one', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, RING); real.name = 'RightRing1';
    const helper = helperNamed(mesh, 'gene', 'before', RING);
    const others = ['右中指１', '右ひじ'].map(n => boneNamed(mesh, n)); // ui-zh-ok: MMD bone names
    const raw = playAction(mesh, helloWave(mesh), [real, helper, ...others]);
    assert.ok(raw.peak[2] > 1 && raw.peak[3] > 1, `T-1802: only the bad track is skipped; the other fingers and the arm still greet (${raw.peak[2].toFixed(1)}°, ${raw.peak[3].toFixed(1)}°)`);
    assert.ok(!raw.bound.includes(`.bones[${RING}].quaternion`), 'as authored, the track names a bone not in her hand: not bound');
    assert.ok(raw.peak[1] < 1e-4, 'the helper never moves');
    const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
    const ring = profile.bones.fingers?.ring1Right;
    assert.equal(ring?.name, 'RightRing1', 'the humanoid map takes the hand\'s own ring root (the helper made the finger "duplicate")');
    const retarget = new StageMotionRetarget(mesh, profile, { reviewed: false });
    assert.ok(retarget.rig && ownedFingerIndex(retarget.rig, RING) === undefined, 'the helper\'s name is no finger of her hand');
    const moved = playAction(mesh, helloWave(mesh, retarget), [real, helper]);
    assert.ok(moved.bound.includes('.bones[RightRing1].quaternion'), 'retargeted, the track names the real finger');
    assert.ok(moved.peak[0] > 1 && moved.peak[1] < 1e-4, `the real ring root moves (${moved.peak[0].toFixed(2)}°), the helper does not`);
  } finally { close(); }
});

test('the humanoid map: a finger whose name a helper elsewhere shares is mapped to the hand\'s own bone; one only a helper carries is left out for its chain', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, RING), index = mesh.skeleton.bones.indexOf(real);
    helperNamed(mesh, 'gene', 'before', RING);
    const shared = new StageModelProfile(mesh, { reviewed: false }).profile!;
    assert.equal(shared.bones.fingers?.ring1Right?.index, index);
    assert.ok(!shared.bones.fingerIssues.some(row => row.finger === 'ringRight'));
    real.name = 'Ring_Unread';
    for (const joint of ['右薬指２', '右薬指３']) boneNamed(mesh, joint).name = `${joint}x`; // ui-zh-ok: only the helper reads as the ring now
    const elsewhere = new StageModelProfile(mesh, { reviewed: false }).profile!;
    assert.equal(elsewhere.bones.fingers?.ring1Right, undefined);
    assert.deepEqual(elsewhere.bones.fingerIssues.filter(row => row.finger === 'ringRight'), [{ finger: 'ringRight', reason: 'chain' }]);
  } finally { close(); }
});

test('T-1800: the base mixer drives the ring root in her hand even when a helper of that name comes first; a helper alone gets nothing', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, RING), helper = helperNamed(mesh, 'gene', 'before', RING);
    const run = () => {
      const reset = snapshot(mesh), rest = [real.quaternion.clone(), helper.quaternion.clone()], peak = [0, 0];
      const layered = new LayeredMmdAnimation(mesh);
      layered.setClips({ pose: helloWave(mesh), gesture: null, expression: null });
      for (let f = 0; f < 60; f++) { layered.helper.update(1 / 30); peak[0] = Math.max(peak[0], turnedDeg(real, rest[0])); peak[1] = Math.max(peak[1], turnedDeg(helper, rest[1])); }
      layered.dispose(); reset();
      return peak;
    };
    const both = run();
    assert.ok(both[0] > 1, `the real ring root moves (${both[0].toFixed(2)}°)`);
    assert.ok(both[1] < 1e-4, `the helper does not (${both[1]})`);
    real.name = 'Ring_Unread';
    const alone = run();
    assert.ok(alone[1] < 1e-4, 'a helper with the name and no such finger in her hand: the track writes nothing');
  } finally { close(); }
});

test('the bundled Gene: no finger name needs rerouting, so the base mixer binds exactly as before', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const misses = (new LayeredMmdAnimation(mesh) as unknown as { fingerMisses: Map<string, number | null> }).fingerMisses;
    assert.equal(misses.size, 0);
  } finally { close(); }
});

test('T-1799: the retarget reports a finger track as lost exactly when no bone of her hand would take it by name', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const bytes = bundledMotionBytes('hello-wave');
    const vmd = () => parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const plan = () => new StageMotionRetarget(mesh, new StageModelProfile(mesh, { reviewed: false }).profile!, { reviewed: false }).plan!;
    helperNamed(mesh, 'gene', 'before', RING);
    const shared = plan();
    assert.ok(!lostByName(vmd(), shared.source, shared.target).includes(RING), 'a name a helper shares still binds the hand\'s own finger: not lost');
    assert.ok(!retargetTracks(vmd(), shared).report.lost!.includes(RING));
    boneNamed(mesh, '右薬指２').parent!.name = 'RightRing1'; // ui-zh-ok: the real ring root (the helper keeps the standard name)
    const english = plan();
    assert.ok(lostByName(vmd(), english.source, english.target).includes(RING), 'only the helper has the name: by name it would land on no finger, so lost');
    assert.ok(!retargetTracks(vmd(), english).report.lost!.includes(RING), 'retargeted it lands on the hand\'s RightRing1');
  } finally { close(); }
});
