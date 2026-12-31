// I-268 「部位」 (docs/claude/2026-12-25-more-parts.md): a model whose bone names say nothing has no parts for the soft layer and no hand or
// head for a touch; a rig's prefixed names are read, the spots clicked on her give the rest, and with the trial off nothing changes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type SkinnedMesh } from 'three';
import { standardBoneOfName } from '../shared/foundation/universal-skeleton';
import { touchOfBoneChain } from '../shared/mood';
import { normalizePartPicks, prefixedSlot, resolvePartSlots, type PickBone } from '../shared/stage/part-picks';
import { onlyPicks, keepModelPicks, type ModelPhysicsTuning, normalizeModelPhysicsTuning, isNeutralTuning, tuningSignature, tunesNothing, tuningWithPicks } from '../shared/stage/physics-tuning';
import { applyPartPicks, eyeWithoutHead, readBoneName, slotBones } from '../src/stage/part-picks';
import { findParts, partSourceFromMmd } from '../src/stage/deform/parts';
import { FigureSoft } from '../src/unbound/figure-soft';
import { BodyHit } from '../src/unbound/body-hit';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { setEarlyOn } from '../shared/foundation/early-features';
import { fivePicks } from './helpers/part-picks-click';
import { loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;

async function gene() {
  const { mesh } = await loadPublicGeneForTargets();
  mesh.updateMatrixWorld(true);
  const bones = mesh.skeleton.bones, names = bones.map(bone => bone.name);
  const at = (name: string) => bones[names.indexOf(name)]!.getWorldPosition(new Vector3());
  const index = new Map<string, number>();
  names.forEach((name, i) => { const slot = standardBoneOfName(name); if (slot && !index.has(slot)) index.set(slot, i); });
  return { mesh, bones, names, at, truth: index };
}
const soft = (mesh: SkinnedMesh) => { const parts = findParts(partSourceFromMmd(mesh)); return (['head', 'cheeks', 'torso', 'eyes'] as const).filter(key => parts[key].part).join(); };
const number = (bones: readonly { name: string }[]) => bones.forEach((bone, i) => { bone.name = `bone_${i}`; });
const chain = (mesh: SkinnedMesh, i: number) => { const names: string[] = []; for (let b = mesh.skeleton.bones[i] as { name: string; parent: unknown; isBone?: boolean } | null; b?.isBone; b = b.parent as never) names.push(readBoneName(b)); return names; };

test('a rig prefix is read only where no bone names the slot', () => {
  assert.equal(prefixedSlot('mixamorig:Head'), 'head');
  assert.equal(prefixedSlot('DEF-hand.L'), 'wristLeft');
  assert.equal(prefixedSlot('J_Bip_R_Hand'), 'wristRight');
  assert.equal(prefixedSlot('J_Bip_C_Neck'), 'neck');
  assert.equal(prefixedSlot('Head'), null);
  // 3ds Max Biped and Character Creator: a lone L / R after the prefix.
  assert.deepEqual(['Bip001 Head', 'Bip001 L Hand', 'Bip01_R_Forearm', 'Bip001 Spine1', 'CC_Base_L_Upperarm', 'CC_Base_Head'].map(prefixedSlot),
    ['head', 'wristLeft', 'elbowRight', 'upperBody2', 'armLeft', 'head']);
  assert.equal(prefixedSlot('Bip001'), null);
  const at = (name: string, parent = -1): PickBone => ({ name, parent, position: [0, 0, 0] });
  assert.equal(resolvePartSlots([at('mixamorig:Head'), at('頭')], null).has('head'), false);
});

test('prefixed names: none of the soft parts before, all of them read', async () => {
  const { mesh, bones, truth } = await gene();
  const mixamo: Record<string, string> = { lowerBody: 'Hips', upperBody: 'Spine', upperBody2: 'Spine2', neck: 'Neck', head: 'Head', armLeft: 'LeftArm', armRight: 'RightArm',
    elbowLeft: 'LeftForeArm', elbowRight: 'RightForeArm', wristLeft: 'LeftHand', wristRight: 'RightHand', eyeLeft: 'LeftEye', eyeRight: 'RightEye' };
  const slotAt = new Map([...truth].map(([slot, i]) => [i, slot]));
  bones.forEach((bone, i) => { const word = mixamo[slotAt.get(i) ?? '']; bone.name = word ? `mixamorig:${word}` : `extra_${i}`; });
  assert.equal(soft(mesh), '');
  assert.equal(applyPartPicks(mesh, true, null), true);
  assert.equal(soft(mesh), 'head,cheeks,torso,eyes');
  assert.equal(applyPartPicks(mesh, true, null), false, 'the same reading again is no change');
  assert.equal(applyPartPicks(mesh, false, null), true);
  assert.equal(soft(mesh), '', 'off: as before');
});

test('numbered bones: seven clicks find every part, the same bones the names would have', async () => {
  const { mesh, bones, at, truth } = await gene();
  number(bones);
  assert.equal(eyeWithoutHead(mesh, 'eyeLeft'), true, 'an eye pointed at before the head: the page says why nothing came of it');
  assert.equal(eyeWithoutHead(mesh, 'chest'), false);
  const picks = fivePicks(mesh, at, true);
  assert.equal(soft(mesh), '');
  applyPartPicks(mesh, true, picks);
  assert.equal(soft(mesh), 'head,cheeks,torso,eyes');
  assert.equal(eyeWithoutHead(mesh, 'eyeLeft'), false);
  const found = slotBones(bones);
  for (const slot of ['head', 'neck', 'upperBody', 'upperBody2', 'lowerBody', 'armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight', 'eyeLeft', 'eyeRight'] as const)
    assert.equal(found.get(slot) ? bones.indexOf(found.get(slot)!) : -1, truth.get(slot), slot);
  // A touch is read from the same names: a finger is her hand, the face's skin is her head.
  const finger = bones.indexOf(found.get('wristLeft')!) ;
  assert.equal(touchOfBoneChain(chain(mesh, finger)).part, 'hand');
  assert.equal(touchOfBoneChain(chain(mesh, truth.get('head')!)).part, 'head');
  const hit = new BodyHit();
  hit.measure(mesh);
  assert.equal(touchOfBoneChain(hit.names(finger)).part, 'hand', 'full screen reads the same');
});

test('without the eyes pointed at, the head and the body are found and the face is said to be missing', async () => {
  const { mesh, bones, at } = await gene();
  number(bones);
  applyPartPicks(mesh, true, fivePicks(mesh, at));
  const parts = findParts(partSourceFromMmd(mesh));
  assert.ok(parts.head.part && parts.torso.part);
  assert.equal(parts.cheeks.part, null);
});

test('picks of another model, hands the wrong way round and an eye that is only the head', () => {
  const bone = (name: string, parent: number, x: number, y: number): PickBone => ({ name, parent, position: [x, y, 0] });
  const rig = [bone('r', -1, 0, 0), bone('a', 0, 0, 10), bone('b', 1, 0, 13), bone('c', 2, 0, 15), bone('d', 3, 0, 16),
    bone('sl', 3, 0.2, 14.5), bone('al', 5, 1.2, 14.4), bone('el', 6, 3.4, 14.4), bone('wl', 7, 5.6, 14.4),
    bone('sr', 3, -0.2, 14.5), bone('ar', 9, -1.2, 14.4), bone('er', 10, -3.4, 14.4), bone('wr', 11, -5.6, 14.4)];
  const pick = (i: number, name = rig[i]!.name) => ({ bone: i, name });
  const found = resolvePartSlots(rig, { head: pick(4), handLeft: pick(12), handRight: pick(8), eyeLeft: pick(4), chest: pick(3), waist: pick(2) });
  assert.equal(found.get('wristLeft'), 8, 'her left is +x');
  assert.equal(found.get('armLeft'), 6);
  assert.equal(found.get('shoulderRight'), 9);
  assert.equal(found.has('eyeLeft'), false);
  assert.equal(found.get('upperBody'), 2, 'a waist click on the spine is the spine');
  assert.equal(found.has('lowerBody'), false);
  const eyed = [...rig, bone('ex', 4, 0.3, 16.5), bone('ey', 4, -0.3, 16.5)];
  const swapped = resolvePartSlots(eyed, { head: pick(4), eyeLeft: { bone: 14, name: 'ey' }, eyeRight: { bone: 13, name: 'ex' } });
  assert.deepEqual([swapped.get('eyeLeft'), swapped.get('eyeRight')], [13, 14], 'eyes pointed at the wrong way round: her left is +x');
  assert.equal(resolvePartSlots(rig, { head: pick(4, 'another') }).size, 0);
  assert.equal(normalizePartPicks({ head: { bone: -1, name: 'x' }, tail: { bone: 1, name: 'y' } }), null);
});

test('the picks travel with the model tuning and change nothing of its physics', () => {
  const parts = { head: { bone: 4, name: 'd' } };
  const made = tuningWithPicks(null, '1/2/3', parts)!;
  assert.deepEqual(made.parts, parts);
  assert.deepEqual(normalizeModelPhysicsTuning(made)!.parts, parts, 'read back from the file');
  assert.ok(isNeutralTuning(made));
  assert.equal(tuningSignature(made), '');
  assert.equal(tuningWithPicks(made, '1/2/3', null), null, 'forgetting a tuning that held nothing else removes it');
  const slowed = { ...made, substepHz: 90 };
  assert.equal(tuningWithPicks(slowed, '1/2/3', null)!.substepHz, 90);
  assert.equal(tuningWithPicks(slowed, '1/2/3', null)!.parts, undefined);
  assert.equal(tuningWithPicks(null, undefined, undefined), null);
  assert.equal(tunesNothing(made), true, 'a tuning holding only the picks tunes nothing: the lab does not call it a saved tuning');
  assert.equal(tunesNothing(slowed), false);
  assert.equal(onlyPicks(made), true);
  assert.equal(onlyPicks(normalizeModelPhysicsTuning({ version: 1, rig: '1/2/3' })), false, 'a saved tuning with nothing changed is still a saved tuning: as before the trial');
  assert.equal(onlyPicks({ ...slowed }), false);
});

test('picks are kept only for the model the lab shows', async () => {
  const stored = new Map<string, ModelPhysicsTuning>();
  const store = { change: async (key: string, next: (current: ModelPhysicsTuning | null) => unknown) => { const value = next(stored.get(key) ?? null); if (value === null) stored.delete(key); else if (value !== undefined) stored.set(key, value as ModelPhysicsTuning); } };
  const mine = { head: { bone: 4, name: 'bone_4' } }, theirs = { head: { bone: 9, name: 'bone_9' } };
  const second = { url: 'mmd-asset://second', key: 'b' };
  stored.set('b', tuningWithPicks(null, '1/2/3', theirs)!);
  assert.equal(await keepModelPicks(store, second, 'mmd-asset://first', '1/2/3', mine), false);
  assert.equal(await keepModelPicks(store, second, 'mmd-asset://first', '1/2/3', null), false);
  assert.deepEqual(stored.get('b')!.parts, theirs, 'another model since: neither written over nor forgotten');
  assert.equal(await keepModelPicks(store, second, second.url, '1/2/3', mine), true);
  assert.deepEqual(stored.get('b')!.parts, mine);
  assert.equal(await keepModelPicks(store, second, second.url, '1/2/3', null), true);
  assert.equal(stored.has('b'), false);
});

test('her figure reads the picks only with the trial on', async () => {
  const { mesh, bones, at } = await gene();
  number(bones);
  const picks = fivePicks(mesh, at, true);
  const settings = { ...normalizeModelPhysicsSettings({}), tuning: tuningWithPicks(null, '1/2/3', picks)! };
  const figure = new FigureSoft(mesh);
  figure.configure(settings);
  assert.equal(slotBones(bones).size, 0, 'off: nothing is read');
  try {
    setEarlyOn(['model-parts']);
    figure.configure(settings);
    figure.look();
    assert.equal(figure.report().supported, true);
    assert.ok(slotBones(bones).get('head'));
    setEarlyOn([]);
    figure.configure(settings);
    assert.equal(slotBones(bones).size, 0);
    assert.equal(figure.report().looked, false, 'looked at again with the old reading');
  } finally { setEarlyOn([]); }
});
