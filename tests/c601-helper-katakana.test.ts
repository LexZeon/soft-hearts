// DeepSeek c601 #7 (docs/claude/2026-12-19-deepseek-c601-fixes.md): the helper words read inside a CJK run (c599 #1) had 捩 and ねじり but
// not the katakana ツイスト, so a mixed rig's RightIndex1ツイスト read as index joint 1; beside the real RightIndex1 the lookup then saw two bones
// for one joint and, failing closed, left the whole right hand out. Kana words now match with katakana folded to hiragana (half-width too,
// after NFKC), so each word covers every way a Japanese rig writes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton } from 'three';
import { fingerPartOfName } from '../shared/foundation/universal-skeleton';
import { boneByNames, fingerJointAmbiguous } from '../shared/foundation/bone-lookup';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';

test('a twist helper written ツイスト is not a finger joint and does not hide the real root', () => {
  assert.equal(fingerPartOfName('RightIndex1ツイスト'), null, 'RightIndex1ツイスト reads as a finger joint');
  // A finger is a bone of its own hand (2026-12-20, shared/foundation/hand-ownership.ts): the two hang under the right wrist.
  const wrist = { name: '右手首', parent: null }; // ui-zh-ok: MMD bone name
  const bones = [wrist, { name: 'RightIndex1', parent: wrist }, { name: 'RightIndex1ツイスト', parent: wrist }];
  assert.equal(fingerJointAmbiguous(bones, '右人指１'), false);
  assert.equal(boneByNames(bones, ['右人指１'])?.name, 'RightIndex1', 'the real joint 1 is found, not made ambiguous by its helper');
});

test('the missed helper beside the real index root does not leave the right hand without fingers', () => {
  const mesh = armBody({ '右人指１': 'RightIndex1' });
  const real = boneOf(mesh, '右人指１', { '右人指１': 'RightIndex1' });
  const helper = new Bone(); helper.name = 'RightIndex1ツイスト'; helper.position.copy(real.position); // ui-zh-ok: model bone name
  boneOf(mesh, '右手首').add(helper);
  const bones = [...mesh.skeleton.bones, helper];
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  const side = (new ArmReach(mesh) as unknown as { sides: { s: number }[] }).sides.find(s => s.s === -1);
  assert.ok(side, 'the right arm is built');
});

test('every kana spelling of a helper word marks a helper; real finger names still read', () => {
  // ui-zh-ok: helper and finger bone names inside model files
  for (const name of ['RightIndex1ツイスト', 'RightIndex1ﾂｲｽﾄ', 'RightIndex1ついすと', 'RightIndex1ネジリ', 'RightIndex1ねじれ', 'RightIndex1捻', 'RightIndex1扭曲', 'LeftThumb2ヘルパー', 'LeftThumb2ロール', 'RightRing2_補正'])
    assert.equal(fingerPartOfName(name), null, name);
  // ui-zh-ok: finger bone names inside model files
  for (const [name, joint] of [['RightIndex1', 1], ['右人指１', 1], ['左手食指2', 2], ['J_Bip_R_Index1', 1], ['mixamorig:RightHandIndex3', 3], ['Index1_R', 1]] as const)
    assert.equal(fingerPartOfName(name)?.joint, joint, name);
});
