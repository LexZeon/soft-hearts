// Codex T-1682 / T-1685 (the bridge, read only), as normal behaviour: a motion file's thumb tracks follow the rig's ordered thumb joints.
// A thumb numbered 1-2-3 used to get no thumb slots, so the source's joint 0 was lost and 親指１/２ landed on the rig's first and second joints.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildModelProfile } from '../shared/stage/model-profile';
import { buildRetargetRig, planRetarget, retargetTracks, STANDARD_SOURCE_RIG } from '../shared/actions/motion-retarget';
import { adaptMotion } from '../shared/actions/motion-fit';
import { readGene, loadBundledMotion, bundledMotionBytes } from './helpers/bundled-motions';
import { StageMotionRetarget } from '../src/actions/motion-retarget';
import { profileInput, toThreeMesh } from './helpers/model-fixtures';

const g = readGene();
// ui-zh-ok: MMD bone names inside the model file, not interface text
function pair(mode: string, prefix = '右') {
  const bones = structuredClone(g.bones), skinBone = g.skinBone.slice();
  const ids = [...'０１２先'].map(n => bones.findIndex(b => b.name === prefix + '親指' + n));
  const [a, b, c, tip] = ids;
  if (mode !== 'original') for (const [i, n] of [...'１２３'].entries()) bones[ids[i]].name = prefix + '親指' + n;
  if (mode === 'ordinary') bones.find(x => x.name === '右腕')!.name = 'RightUpperArm';
  if (mode === 'short' || mode === 'bareTip') {
    bones[tip].parent = -1; bones[tip].name = 'spare';
    for (let j = 0; j < skinBone.length; j++) if (skinBone[j] === c) skinBone[j] = b;
    if (mode === 'short') bones[c].name = prefix + '親指先';
  }
  if (mode === 'helper') {
    bones[b].parent = bones.length;
    bones.push({ ik: false, name: prefix + '親指１補助', position: [...bones[a].position], parent: a });
  }
  if (mode === 'duplicate') bones.push({ ...bones[a] });
  if (mode === 'duplicate-in-chain') bones.push({ ...bones[c], parent: b }); // a second last joint under the middle: a real tie
  if (mode === 'zero') bones[c].position = [...bones[b].position];
  const profile = buildModelProfile(profileInput({ ...g, bones, skinBone }));
  const rig = buildRetargetRig({ profile, key: mode, bones, morphNames: g.morphs.map(m => m.name) });
  return { rig, a, b, c, bones, skinBone, profile };
}
const slotsOf = (rig: ReturnType<typeof buildRetargetRig>, side = 'Right') => [0, 1, 2].map(n => rig.fingers?.[`thumb${n}${side}` as 'thumb0Right']);

for (const mode of ['shift', 'ordinary']) test(`a 1-2-3 thumb (${mode}): the source's 0-1-2 drive its first, second and third joints`, () => {
  const { rig, a, b, c } = pair(mode);
  assert.deepEqual(slotsOf(rig), [a, b, c]);
  const out = adaptMotion(loadBundledMotion('hello-wave'), planRetarget(STANDARD_SOURCE_RIG, rig));
  assert.deepEqual(out.fit.lost, []);
  assert.ok(out.vmd.motions.some(m => m.boneName === '右親指３'), 'the third joint is driven');
});
test('the left side reads the same ordered list', () => {
  const { rig, a, b, c } = pair('shift', '左');
  assert.deepEqual(slotsOf(rig, 'Left'), [a, b, c]);
});
test('half-width digits and English names are the same thumb', () => {
  const { bones, profile } = pair('shift');
  const english = structuredClone(bones);
  for (const [i, n] of ['RightThumb1', 'RightThumb2', 'RightThumb3'].entries()) english[bones.findIndex(x => x.name === '右親指' + '１２３'[i])].name = n;
  const rig = buildRetargetRig({ profile: buildModelProfile(profileInput({ ...g, bones: english, skinBone: g.skinBone })), key: 'en', bones: english, morphNames: [] });
  assert.equal(slotsOf(rig).filter(x => x !== undefined).length, 3);
});
test('a rig numbered 0-1-2 keeps exactly the profile slots and its identity fast path', () => {
  const { rig, profile } = pair('original');
  assert.deepEqual(slotsOf(rig), [0, 1, 2].map(n => profile.bones.fingers[`thumb${n}Right` as 'thumb0Right']?.index));
  assert.deepEqual(Object.keys(rig.fingers ?? {}).sort(), Object.keys(profile.bones.fingers).sort());
  const plan = planRetarget(STANDARD_SOURCE_RIG, rig);
  assert.equal(plan.identity, true);
  const vmd = loadBundledMotion('hello-wave');
  assert.equal(adaptMotion(vmd, plan).vmd, vmd, 'the identity fast path hands back the very same motion');
});
test('a bare tip or a tip named as such leaves the profile own mapping alone', () => {
  for (const mode of ['bareTip', 'short']) {
    const { rig, profile } = pair(mode);
    assert.deepEqual(profile.bones.fingerIssues, []);
    assert.deepEqual(slotsOf(rig), [0, 1, 2].map(n => profile.bones.fingers[`thumb${n}Right` as 'thumb0Right']?.index));
  }
});
test('a shared thumb name is no ordered thumb: nothing is shifted onto the wrong joint', () => {
  // Finger ownership round 4 (Codex T-1950): a copy of the first joint hung alone on the wrist beside the whole chain is off the chain
  // (hand-ownership.ts offChain), so it no longer stops the real thumb's order (it used to leave the thumb with no slots).
  const { rig, a, b, c } = pair('duplicate');
  assert.deepEqual(slotsOf(rig), [a, b, c]);
  // Two last joints under the middle are a real tie: no order, and (round 4, T-1953) no track by name either.
  const tie = pair('duplicate-in-chain');
  assert.deepEqual(slotsOf(tie.rig), [undefined, undefined, undefined]);
  assert.deepEqual(tie.rig.unorderedThumbs, ['Right']);
});
test('a helper bone between joints does not break the order', () => {
  const { rig } = pair('helper');
  assert.equal(slotsOf(rig).filter(x => x !== undefined).length, 3);
});
test('the stage transform plays 親指０ on the first joint of a 1-2-3 rig and never touches unknown bytes', () => {
  const { bones, skinBone, profile } = pair('shift');
  const mesh = toThreeMesh({ positions: g.positions, bones, skinBone, morphs: [] });
  const buffer = Uint8Array.from(bundledMotionBytes('hello-wave')).buffer;
  const stage = new StageMotionRetarget(mesh, profile, { reviewed: false });
  const raw = loadBundledMotion('hello-wave');
  assert.equal(stage.transform!(raw, new ArrayBuffer(1)), raw);
  assert.ok(stage.transform!(raw, buffer).motions.some(m => m.boneName === '右親指３'));
  mesh.geometry.dispose(); mesh.skeleton.dispose();
});
test('the tracks of the source thumb land on joint order, same count as the source', () => {
  const { rig } = pair('shift');
  const vmd = loadBundledMotion('hello-wave');
  const sourceCount = (n: string) => vmd.motions.filter(m => m.boneName === n).length;
  const tracks = retargetTracks(vmd, planRetarget(STANDARD_SOURCE_RIG, rig));
  const by = (i: number) => tracks.tracks.get(i)?.length ?? 0;
  const [a, b, c] = slotsOf(rig) as number[];
  assert.deepEqual([by(a), by(b), by(c)].map(x => x > 0), ['親指０', '親指１', '親指２'].map(n => sourceCount('右' + n) > 0));
});
