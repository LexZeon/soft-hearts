// DeepSeek c610 §3 and §4 (docs/claude/2026-12-20-finger-ownership.md「第三轮」): the wrist rule of round 2 (the end of the arm chain) also
// for a cached profile and for her daily poses. §3: a cached profile whose wristRight names a wrist-named helper under her chest was accepted
// (only the name at the index was checked), so the helper was driven as her wrist. §4: bonesByOwnName dropped a wrist name a chest helper
// shared, so her held poses never moved the real wrist. Adapted from the review's repros (the cache check needs the model's parents).
import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimationClip, Bone, QuaternionKeyframeTrack, type SkinnedMesh } from 'three';
import { acceptCachedProfile, buildModelProfile, validateStoredModelProfile, type ModelProfile } from '../shared/stage/model-profile';
import { bonesByOwnName } from '../shared/foundation/hand-ownership';
import { StageModelProfile } from '../src/stage/model-profile';
import { HerLifeStage } from '../src/stage/her-life-stage';
import { profileInput, toyModel } from './helpers/model-fixtures';

function helperWristModel() {
  const data = toyModel({ pose: 'T', twist: true });
  const wrist = data.bones.findIndex(bone => bone.name === '右手首');
  data.bones[wrist].name = 'RightWrist';
  const chest = data.bones.findIndex(bone => bone.name === '上半身');
  data.bones.push({ ...data.bones[wrist], name: 'RightHand', parent: chest, position: [-2, 12, 0] });
  const fresh = buildModelProfile(profileInput(data));
  const identity = { vertices: data.positions.length / 3, bones: data.bones.map(bone => bone.name), morphs: data.morphs.map(morph => morph.name), parents: data.bones.map(bone => bone.parent) };
  const stored = validateStoredModelProfile(JSON.parse(JSON.stringify(fresh))) as ModelProfile;
  return { data, fresh, identity, stored, helper: data.bones.length - 1, real: wrist };
}

test('c610 §3: a cached profile mapping the wrist to a chest helper is not accepted; the fresh one is', () => {
  const m = helperWristModel();
  assert.equal(m.fresh.bones.map.wristRight?.name, 'RightWrist', 'fixture: a fresh build takes the real wrist');
  assert.deepEqual(acceptCachedProfile(m.stored, m.identity), m.stored, 'control: what a fresh build saves is read back');
  const cached = JSON.parse(JSON.stringify(m.stored)) as ModelProfile;
  cached.bones.map.wristRight = { index: m.helper, name: 'RightHand' };
  assert.equal(acceptCachedProfile(cached, m.identity), null, 'a fresh build never maps the off-chain helper as the wrist');
  const none = JSON.parse(JSON.stringify(m.stored)) as ModelProfile;
  delete none.bones.map.wristRight;
  assert.equal(acceptCachedProfile(none, m.identity), null, 'nor leaves out a wrist the chain has');
  // Without parents: refused since finger ownership round 4 (Codex T-1946: names alone let eleven wrong-wrist caches through), even the right one.
  const { parents: _parents, ...names } = m.identity;
  assert.equal(acceptCachedProfile(cached, names as never), null);
  assert.equal(acceptCachedProfile(m.stored, names as never), null);
});

test('c610 §3: two wrists on one elbow (unclear): a cache mapping either is not accepted', () => {
  const data = toyModel({ pose: 'T', twist: true });
  const elbow = data.bones.findIndex(bone => bone.name === '右ひじ');
  data.bones.push({ ...data.bones[elbow], name: 'RightHand', parent: elbow, position: [-3, 12, 0] });
  const fresh = buildModelProfile(profileInput(data));
  assert.equal(fresh.bones.map.wristRight, undefined, 'fixture: unclear, not mapped');
  const identity = { vertices: data.positions.length / 3, bones: data.bones.map(bone => bone.name), morphs: data.morphs.map(morph => morph.name), parents: data.bones.map(bone => bone.parent) };
  const stored = validateStoredModelProfile(JSON.parse(JSON.stringify(fresh))) as ModelProfile;
  assert.notEqual(acceptCachedProfile(stored, identity), null, 'control');
  const cached = JSON.parse(JSON.stringify(stored)) as ModelProfile;
  cached.bones.map.wristRight = { index: data.bones.length - 1, name: 'RightHand' };
  assert.equal(acceptCachedProfile(cached, identity), null);
});

test('c610 §3: the stage profile passes the parents, so the tampered cache is computed again', () => {
  const m = helperWristModel();
  const input = profileInput(m.data);
  const source = { input: () => input, bones: [], root: {}, morphDictionary: {} } as unknown as ConstructorParameters<typeof StageModelProfile>[0];
  const cached = JSON.parse(JSON.stringify(m.stored)) as ModelProfile;
  assert.equal(new StageModelProfile(source, { reviewed: false, cached }).source, 'cache', 'control: the fresh cache is used');
  cached.bones.map.wristRight = { index: m.helper, name: 'RightHand' };
  const stage = new StageModelProfile(source, { reviewed: false, cached });
  assert.equal(stage.source, 'computed');
  assert.equal(stage.namedProfile?.bones.map.wristRight?.index, m.real);
});

function arm(helperName: string | null) {
  const chest = new Bone(); chest.name = '上半身';
  const upper = new Bone(); upper.name = '右腕'; chest.add(upper);
  const elbow = new Bone(); elbow.name = '右ひじ'; upper.add(elbow);
  const real = new Bone(); real.name = '右手首'; elbow.add(real);
  const bones = [chest, upper, elbow, real];
  let helper: Bone | null = null;
  if (helperName) { helper = new Bone(); helper.name = helperName; chest.add(helper); bones.push(helper); }
  return { bones, real, helper };
}

test('c610 §4: bonesByOwnName gives a shared wrist name to the side\'s wrist; a lone wrist and an unclear pair as before', () => {
  for (const first of [false, true]) {
    const a = arm('右手首');
    if (first) a.bones.unshift(a.bones.pop()!);
    assert.equal(bonesByOwnName(a.bones).get('右手首'), a.real, `helper ${first ? 'first' : 'last'}`);
  }
  const other = arm('RightHand');
  const map = bonesByOwnName(other.bones);
  assert.equal(map.get('右手首'), other.real);
  assert.equal(map.has('RightHand'), false, 'a wrist-named helper off the chain is no wrist');
  const lone = arm(null);
  assert.equal(bonesByOwnName(lone.bones).get('右手首'), lone.real);
  const pair = arm(null), twin = new Bone(); twin.name = '右手首'; pair.bones[2].add(twin); pair.bones.push(twin);
  assert.equal(bonesByOwnName(pair.bones).has('右手首'), false, 'two on one elbow: neither, as before');
});

async function blendedWrist(withHelper: boolean): Promise<{ real: boolean; helper: boolean }> {
  const { bones, real, helper } = arm(withHelper ? '右手首' : null);
  const mesh = { skeleton: { bones } } as unknown as SkinnedMesh;
  const track = new QuaternionKeyframeTrack('.bones[右手首].quaternion', [0, 10], [0, 0, 0, 1, 0, 0, 0.3, 0.9539392014]);
  const stage = new HerLifeStage(async () => new AnimationClip('thinking', 10, [track]));
  const view = { activity: 'thinking' as const, since: 0, until: Number.MAX_SAFE_INTEGER, source: 'rule' as const, lookUp: null };
  const gates = { expressive: true, engaged: false, bodyOwned: false, asleep: false, posture: 100 };
  const blended = new Set<Bone>();
  for (let frame = 0; frame < 120; frame++) {
    stage.frame(0.1, { owner: mesh, view, gates, nowMs: 0 });
    stage.applyPose({ blend: (bone, _target, weight) => { if (weight > 1e-6) blended.add(bone); } });
    if (frame < 4) await Promise.resolve();
  }
  return { real: blended.has(real), helper: !!helper && blended.has(helper) };
}

test('c610 §4: her life\'s held pose moves the real wrist when a chest helper shares its name', async () => {
  assert.deepEqual(await blendedWrist(false), { real: true, helper: false }, 'control');
  assert.deepEqual(await blendedWrist(true), { real: true, helper: false });
});

test('a stored profile with a row that names no part is not accepted (c640: "no name" equalled "no such part here")', () => {
  const m = helperWristModel(), broken = (change: (p: Record<string, any>) => void) => { const copy = JSON.parse(JSON.stringify(m.stored)); change(copy); return acceptCachedProfile(copy, m.identity); };
  assert.ok(broken(() => {}), 'control');
  for (const index of [-1, 9_999]) {
    assert.equal(broken(p => { p.bones.map.head = { index }; }), null, `a bone at ${index}`);
    assert.equal(broken(p => { p.bones.fingers.index1Left = { index }; }), null, `a finger at ${index}`);
  }
  assert.equal(broken(p => { p.morphs.blink = { ...p.morphs.blink, index: 9_999, name: undefined }; }), null, 'a face shape past the end');
  assert.equal(broken(p => { p.faceShapes = { ...p.faceShapes, cheekPuff: { index: 9_999 } }; }), null, 'a named face shape past the end');
});
