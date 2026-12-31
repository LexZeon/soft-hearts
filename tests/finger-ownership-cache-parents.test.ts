// Finger ownership round 4, item 2b (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1946): eleven deliberately wrong-wrist v11
// caches passed when only the names were checked; only the stage's own check, which passes the parents, rebuilt them. Every reader of a cached
// profile in the app (the stage profile, the capability sync, the full-screen card) passes the parents; now an identity without them is refused
// outright (acceptCachedProfile's ProfileIdentity has them as a required field), so no reader can accept a cache on names alone.
// ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptCachedProfile, buildModelProfile, validateStoredModelProfile, type ModelProfile } from '../shared/stage/model-profile';
import { StageModelProfile } from '../src/stage/model-profile';
import { holdView } from '../src/unbound/her/model-card';
import { profileInput, toyModel } from './helpers/model-fixtures';

type Data = ReturnType<typeof toyModel>;
const identityOf = (data: Data) => ({ vertices: data.positions.length / 3, bones: data.bones.map(bone => bone.name), morphs: data.morphs.map(morph => morph.name), parents: data.bones.map(bone => bone.parent) });
const namesOf = (data: Data) => { const { parents: _parents, ...names } = identityOf(data); return names; };
const stored = (data: Data) => validateStoredModelProfile(JSON.parse(JSON.stringify(buildModelProfile(profileInput(data))))) as ModelProfile;

/** T-1946's shapes: a wrist-named helper under her chest (the exact name or an alias), or a second wrist on the same elbow; either side. */
function twin(side: '左' | '右', how: 'chest-same' | 'chest-alias' | 'same-elbow') { // ui-zh-ok: MMD prefixes
  const data = toyModel({ pose: 'T', twist: true });
  const wrist = data.bones.findIndex(bone => bone.name === side + '手首'), elbow = data.bones.findIndex(bone => bone.name === side + 'ひじ');
  const chest = data.bones.findIndex(bone => bone.name === '上半身');
  const alias = side === '左' ? 'LeftHand' : 'RightHand';
  if (how === 'chest-same') data.bones.push({ ...data.bones[wrist], name: side + '手首', parent: chest, position: [0, 12, 1] });
  if (how === 'chest-alias') { data.bones[wrist].name = side === '左' ? 'LeftWrist' : 'RightWrist'; data.bones.push({ ...data.bones[wrist], name: alias, parent: chest, position: [0, 12, 1] }); }
  if (how === 'same-elbow') data.bones.push({ ...data.bones[wrist], name: alias, parent: elbow, position: [side === '左' ? 3 : -3, 12, 0] });
  return { data, real: wrist, helper: data.bones.length - 1 };
}

test('T-1946: a wrong-wrist cache of every shape is refused with the parents, and a names-only identity refuses even the right cache', () => {
  for (const side of ['左', '右'] as const) for (const how of ['chest-same', 'chest-alias', 'same-elbow'] as const) {
    const { data, helper } = twin(side, how), label = `${side} ${how}`, key = side === '左' ? 'wristLeft' : 'wristRight';
    const good = stored(data);
    assert.notEqual(acceptCachedProfile(good, identityOf(data)), null, `${label}: control, the fresh cache is read back`);
    const wrong = JSON.parse(JSON.stringify(good)) as ModelProfile;
    wrong.bones.map[key] = { index: helper, name: data.bones[helper].name };
    assert.equal(acceptCachedProfile(wrong, identityOf(data)), null, `${label}: the helper as the wrist is refused`);
    assert.equal(acceptCachedProfile(wrong, namesOf(data) as never), null, `${label}: names alone no longer let it through`);
    assert.equal(acceptCachedProfile(good, namesOf(data) as never), null, `${label}: names alone accept nothing`);
  }
});

test('an identity whose parents do not match the bones (another length) is refused', () => {
  const { data } = twin('右', 'chest-alias'), identity = identityOf(data);
  assert.equal(acceptCachedProfile(stored(data), { ...identity, parents: identity.parents.slice(1) }), null);
});

test('every reader passes the parents: the stage profile\'s identity carries them, and the full-screen card matches only with them', () => {
  const { data, helper } = twin('右', 'chest-alias');
  const input = profileInput(data);
  const source = { input: () => input, bones: [], root: {}, morphDictionary: {} } as unknown as ConstructorParameters<typeof StageModelProfile>[0];
  const stage = new StageModelProfile(source, { reviewed: false });
  assert.deepEqual(stage.identity()?.parents, data.bones.map(bone => bone.parent));
  const good = stored(data), wrong = JSON.parse(JSON.stringify(good)) as ModelProfile;
  wrong.bones.map.wristRight = { index: helper, name: data.bones[helper].name };
  assert.equal(new StageModelProfile(source, { reviewed: false, cached: wrong }).source, 'computed', 'the stage rebuilds the wrong cache');
  assert.equal(holdView({ modelKey: 'k', profile: good, record: null }, stage)?.matched, true, 'control: the card matches the host\'s right copy');
  assert.equal(holdView({ modelKey: 'k', profile: wrong, record: null }, stage)?.matched, false, 'the card does not match the wrong copy');
  const namesOnly = { namedProfile: stage.namedProfile, identity: () => namesOf(data) as never };
  assert.equal(holdView({ modelKey: 'k', profile: good, record: null }, namesOnly)?.matched, false, 'a card reader without parents matches nothing');
});

test('DeepSeek c611 §4: a cache keeps no wrist the model no longer has on its arm chain (the wrist moved under her chest, same names and counts)', () => {
  for (const side of ['左', '右'] as const) {
    const data = toyModel({ pose: 'T', twist: true });
    const wrist = data.bones.findIndex(bone => bone.name === side + '手首'), chest = data.bones.findIndex(bone => bone.name === '上半身');
    const old = stored(data);
    const key = side === '左' ? 'wristLeft' : 'wristRight';
    assert.equal(old.bones.map[key]?.index, wrist, 'fixture: the earlier read mapped the wrist');
    assert.ok(acceptCachedProfile(old, identityOf(data)), 'the same model: its own cache is taken');
    data.bones[wrist].parent = chest;
    assert.equal(buildModelProfile(profileInput(data)).bones.map[key], undefined, 'fixture: a fresh read maps no such wrist');
    assert.equal(acceptCachedProfile(old, identityOf(data)), null, `${side}: the old wrist is not kept (was taken: a chain without a wrist was not checked)`);
    assert.ok(acceptCachedProfile(stored(data), identityOf(data)), `${side}: a cache of the moved model itself is taken`);
  }
});
