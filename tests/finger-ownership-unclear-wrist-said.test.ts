// Finger ownership round 2, after the merge (docs/claude/2026-12-20-finger-ownership.md, "合入后"): a wrist name now stands only for the end of the
// arm chain, so a wrist off the chain, or two bones that could both be it, leave that side without a hand. That stays. What the full suite caught is
// what the user is told: the arm layer said "no arm chain" and the capability card said "缺右手腕" on models that have one (off the chain) or two.
// Each case now names its real cause again, and a cached profile keeps saying it. Synthetic skeletons only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';
import { acceptCachedProfile, buildModelProfile, profileBoneState, validateStoredModelProfile, type ModelProfile } from '../shared/stage/model-profile';
import { herActionMissing, HER_ACTION_SPECS } from '../shared/actions/her-actions';
import { profileInput, toyModel } from './helpers/model-fixtures';

type RightWrist = 'whole' | 'two-same-name' | 'two-aliases' | 'off-chain-alias' | 'none';

function skeleton(right: RightWrist) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7);
  add(chest, '頭', 0, 3);
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    const v = s < 0 ? right : 'whole';
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1), elbow = add(upper, `${prefix}ひじ`, s * 2.5, -0.6);
    // The hand the fingers hang on: on the elbow, except where the only wrist-like bone sits under her chest.
    const wrist = v === 'off-chain-alias' ? add(chest, 'RightHand', s * 2.1, -0.5) : v === 'none' ? add(elbow, `${prefix}手のひら`, s * 2.1, -0.5)
      : add(elbow, `${prefix}手首`, s * 2.1, -0.5);
    if (v === 'two-same-name') add(elbow, `${prefix}手首`, s * 2.1, -0.4);
    if (v === 'two-aliases') add(elbow, 'RightHand', s * 2.1, -0.4);
    for (const [finger, z] of [['人指', 0.22], ['中指', 0], ['小指', -0.22]] as const) add(wrist, `${prefix}${finger}１`, s * 0.65, 0, z);
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

const cases: readonly [RightWrist, string | null][] = [
  ['whole', null], ['two-same-name', 'finger-names-unclear'], ['two-aliases', 'finger-names-unclear'],
  ['off-chain-alias', 'nonstandard-chain'], ['none', 'no-arm-chain'],
];
for (const [variant, reason] of cases) test(`arm layer, right wrist ${variant}: ${reason ?? 'the hand is built'}`, () => {
  const { mesh, dispose } = skeleton(variant);
  try {
    const reach = new ArmReach(mesh);
    reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0.5 } });
    reach.advance(1 / 30);
    const receipt = reach.receipts.get('right');
    if (reason) { assert.equal(receipt?.state, 'missing'); assert.equal(receipt?.reason, reason); }
    else assert.notEqual(receipt?.state, 'missing');
    assert.equal(reach.can('left', 'wave-small'), true, 'the left hand is untouched');
  } finally { dispose(); }
});

/** A toy body whose right wrist has a twin under the same elbow (same name, or the alias RightHand). */
function twinWrist(name: '右手首' | 'RightHand') {
  const model = toyModel({ pose: 'T', twist: true }), at = model.bones.findIndex(bone => bone.name === '右手首');
  model.bones.push({ ...model.bones[at], name, position: [...model.bones[at].position] as [number, number, number] });
  return model;
}

for (const name of ['右手首', 'RightHand'] as const) test(`profile, two bones could be the right wrist (${name}): unmapped, listed as duplicate, said on the hello wave`, () => {
  const model = twinWrist(name), profile = buildModelProfile(profileInput(model));
  assert.equal(profile.bones.map.wristRight, undefined, 'no track binds either bone');
  assert.ok(profile.bones.duplicates.includes('wristRight'));
  assert.ok(!profile.bones.missing.includes('wristRight'), 'it is there, twice; not missing');
  assert.equal(profileBoneState(profile, 'wristRight'), 'duplicate');
  assert.equal(profileBoneState(profile, 'wristLeft'), true, 'the left wrist is untouched');
  const missing = herActionMissing(HER_ACTION_SPECS['hello-wave'], slot => profileBoneState(profile, slot));
  assert.ok(missing.includes('右手腕（有重名骨骼）'), missing.join(' / '));
});

test('a cached profile with an unclear wrist is kept as is; an unmapped duplicate that is not a wrist, or is also missing, means a recompute', () => {
  const model = twinWrist('RightHand'), profile = buildModelProfile(profileInput(model));
  const identity = { vertices: model.positions.length / 3, bones: model.bones.map(bone => bone.name), morphs: model.morphs.map(morph => morph.name), parents: model.bones.map(bone => bone.parent) };
  const stored = () => validateStoredModelProfile(JSON.parse(JSON.stringify(profile))) as ModelProfile;
  assert.deepEqual(acceptCachedProfile(stored(), identity), profile, 'saved and read back unchanged: no recompute on every load');
  // A slot this toy really lacks (no map entry, no parent entry): dropped from `missing` alone the profile is still read; listed as an
  // unmapped duplicate it is not (only a wrist may be one), so the rejection below is this check's and no other.
  const lacking = profile.bones.missing.find(key => key !== 'wristLeft' && key !== 'wristRight');
  assert.ok(lacking, 'the toy lacks some slot');
  const onlyDropped = stored();
  onlyDropped.bones.missing = onlyDropped.bones.missing.filter(key => key !== lacking);
  assert.notEqual(acceptCachedProfile(onlyDropped, identity), null, 'control: dropping it from missing alone is read');
  const notWrist = stored();
  notWrist.bones.missing = notWrist.bones.missing.filter(key => key !== lacking);
  notWrist.bones.duplicates = [...notWrist.bones.duplicates, lacking!];
  assert.equal(acceptCachedProfile(notWrist, identity), null, `an unmapped ${lacking} listed as duplicate`);
  const alsoMissing = stored();
  alsoMissing.bones.missing = [...alsoMissing.bones.missing, 'wristRight'];
  assert.equal(acceptCachedProfile(alsoMissing, identity), null);
});
