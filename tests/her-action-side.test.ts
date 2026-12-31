// Finger ownership round 4, item 2a (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1946): her wave on the hand that can move.
// A model whose right wrist is unclear (two bones could be it) or missing, and whose left arm is whole, plays the authored wave mirrored on the
// left; a model whose right arm works plays it exactly as before; with neither arm whole nothing changes (the right arm's parts are named).
// ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_SPECS, herActionMissing } from '../shared/actions/her-actions';
import { EITHER_HAND_ACTIONS, herActionOnBody, mirrorVmdSides, mirroredBoneName } from '../shared/actions/her-action-side';
import { buildModelProfile, profileBoneState } from '../shared/stage/model-profile';
import { profileInput, toyModel } from './helpers/model-fixtures';
import { loadBundledMotion } from './helpers/bundled-motions';

/** A toy body with its right (or left) wrist unclear: a second wrist-named bone on the same elbow (T-1946's 同肘同名). */
function unclear(side: '左' | '右' | null) { // ui-zh-ok: MMD prefixes
  const data = toyModel({ pose: 'T', twist: true });
  if (side) { const elbow = data.bones.findIndex(bone => bone.name === side + 'ひじ'), wrist = data.bones.findIndex(bone => bone.name === side + '手首'); data.bones.push({ ...data.bones[wrist], name: side + '手首', parent: elbow, position: [side === '左' ? 3 : -3, 12, 0] }); }
  const profile = buildModelProfile(profileInput(data));
  return (slot: Parameters<typeof profileBoneState>[1]) => profileBoneState(profile, slot);
}

test('T-1946: the right wrist unclear, the left arm whole: the greeting plays mirrored on the left, and nothing is missing for it', () => {
  const has = unclear('右');
  assert.equal(has('wristRight'), 'duplicate', 'fixture');
  for (const id of ['hello-wave', 'goodbye-wave'] as const) {
    const spec = HER_ACTION_SPECS[id];
    assert.deepEqual(herActionMissing(spec, has), ['右手腕（有重名骨骼）'], `${id}: as authored the right wrist is named`);
    const sided = herActionOnBody(spec, has);
    assert.equal(sided.mirrored, true, id);
    assert.deepEqual([...sided.spec.required], ['armLeft', 'elbowLeft', 'wristLeft']);
    assert.equal(sided.spec.parts, '左臂和左手');
    assert.equal(sided.spec.sha256, spec.sha256, 'the same clip');
    assert.deepEqual(herActionMissing(sided.spec, has), [], `${id}: the left arm has all it needs`);
  }
});

test('a whole right arm keeps the very same spec; both arms out keeps it too (the right arm\'s parts are named, as before); other one-hand actions keep their hand', () => {
  const healthy = unclear(null), left = unclear('左');
  for (const has of [healthy, left]) {
    const sided = herActionOnBody(HER_ACTION_SPECS['hello-wave'], has);
    assert.equal(sided.mirrored, false); assert.equal(sided.spec, HER_ACTION_SPECS['hello-wave']);
  }
  const none = () => false;
  assert.equal(herActionOnBody(HER_ACTION_SPECS['hello-wave'], none).mirrored, false);
  const right = unclear('右');
  for (const id of ['point', 'hide-laugh', 'cover-yawn', 'eat-mime', 'clap', 'nod'] as const) {
    assert.equal(EITHER_HAND_ACTIONS.has(id), false);
    assert.equal(herActionOnBody(HER_ACTION_SPECS[id], right).spec, HER_ACTION_SPECS[id], id);
  }
});

test('the mirror: every side mark swapped, each key reflected through her middle, twice gives the motion back; the input is not touched', () => {
  assert.equal(mirroredBoneName('右手首'), '左手首');
  assert.equal(mirroredBoneName('左親指０'), '右親指０');
  assert.equal(mirroredBoneName('上半身'), '上半身');
  const vmd = loadBundledMotion('hello-wave'), before = JSON.stringify(vmd);
  const mirrored = mirrorVmdSides(vmd);
  assert.equal(JSON.stringify(vmd), before, 'not mutated');
  assert.equal(mirrored.motions.length, vmd.motions.length);
  const right = vmd.motions.filter(key => key.boneName.includes('右')), left = mirrored.motions.filter(key => key.boneName.includes('左'));
  assert.ok(right.length > 0 && right.length === left.length, 'the right arm\'s keys are now the left arm\'s');
  assert.equal(mirrored.motions.filter(key => key.boneName.includes('右')).length, vmd.motions.filter(key => key.boneName.includes('左')).length);
  vmd.motions.forEach((key, i) => {
    const m = mirrored.motions[i];
    assert.equal(m.frameNum, key.frameNum);
    assert.deepEqual([m.position[0], m.position[1], m.position[2]], [-key.position[0], key.position[1], key.position[2]]);
    assert.deepEqual([m.rotation[0], m.rotation[1], m.rotation[2], m.rotation[3]], [key.rotation[0], -key.rotation[1], -key.rotation[2], key.rotation[3]]);
  });
  const back = mirrorVmdSides(mirrored);
  back.motions.forEach((key, i) => { assert.equal(key.boneName, vmd.motions[i].boneName); assert.ok([0, 1, 2, 3].every(k => key.rotation[k] === vmd.motions[i].rotation[k] || (key.rotation[k] === 0 && vmd.motions[i].rotation[k] === 0))); });
});

test('the stage loads the left-hand wave as the clip mirrored first, then the model\'s own transform (the retarget) over it, with the clip\'s own bytes', async () => {
  const { mirroredTransform } = await import('../src/unbound/window-mode/window-motion-load');
  const vmd = loadBundledMotion('hello-wave'), buffer = new ArrayBuffer(8);
  const seen: { names: string[]; buffer: ArrayBuffer }[] = [];
  const transform = (<T extends { motions: readonly { boneName: string }[] }>(data: T, bytes: ArrayBuffer): T => { seen.push({ names: data.motions.map(key => key.boneName), buffer: bytes }); return data; }) as never;
  const out = mirroredTransform(transform)(vmd as never, buffer) as unknown as typeof vmd;
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].names, vmd.motions.map(key => mirroredBoneName(key.boneName)));
  assert.equal(seen[0].buffer, buffer);
  assert.deepEqual(out.motions.map(key => key.boneName), seen[0].names);
  assert.deepEqual((mirroredTransform(undefined)(vmd as never, buffer) as unknown as typeof vmd).motions.map(key => key.boneName), seen[0].names, 'no transform: the mirrored keys as they are');
});

test('the stage asks again with the spec it already chose (a wave waiting for her hand): a mirrored spec stays mirrored, the authored one stays as it is', () => {
  const has = unclear('右');
  const first = herActionOnBody(HER_ACTION_SPECS['hello-wave'], has);
  const again = herActionOnBody(first.spec, has);
  assert.equal(again.mirrored, true); assert.equal(again.spec, first.spec);
  assert.equal(herActionOnBody(first.spec, unclear(null)).mirrored, true, 'the clip already chosen is the one that plays');
  assert.equal(herActionOnBody(HER_ACTION_SPECS['hello-wave'], unclear(null)).mirrored, false);
});
