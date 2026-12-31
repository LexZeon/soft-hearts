// The arm-action shots of the real-picture tool (scripts/model-shots/real-shots-plan.mjs, docs/claude/2026-12-08-vrm-real-shots.md): each
// command must reach the app's own action, last as long as the action table says, be allowed in the small window, and the arm bones must be
// read from the VRM header. If an action is renamed, shortened or turned off in the window, these fail instead of the tool shooting nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { ARM_ACTIONS, ARM_BONES, ARM_CAMERAS, ARM_MIN_MOVED_DEG, armShotId, armTrack, armWatchMs, renderReadme, shotList, vrmFacts } from '../scripts/model-shots/real-shots-plan.mjs';
import { HER_ACTIONS, HER_ACTION_SPECS, herActionDurationMs } from '../shared/actions/her-actions';
import { windowGestureRefusal } from '../shared/behaviors/speech-beats/window-close';
import { buildTestEntries } from '../electron/safety/test-commands/entries';
import { matchTestEntry } from '../electron/safety/test-commands/match';
import { fakeTestDeps } from './helpers/test-command-fixtures';

const actions = ARM_ACTIONS;

test('each arm action is one of her actions, as long as the action table says, and allowed in the small window', () => {
  assert.deepEqual(actions.map(entry => entry.id), ['wave', 'open-arms', 'clap', 'cheer', 'akimbo', 'cover-face', 'hide-laugh', 'point']);
  for (const entry of actions) {
    assert.ok((HER_ACTIONS as readonly string[]).includes(entry.action), entry.action);
    assert.equal(entry.frames, HER_ACTION_SPECS[entry.action].durationFrames, `${entry.id}: frames`);
    assert.equal(HER_ACTION_SPECS[entry.action].mode, 'arms', `${entry.id} moves the arms`);
    assert.equal(windowGestureRefusal(entry.action, false), null, `${entry.id} is allowed in the small window`);
    assert.equal(entry.rate, HER_ACTION_SPECS[entry.action].rate, `${entry.id}: rate`);
    assert.equal(armWatchMs(entry), Math.round(herActionDurationMs(entry.action)) + 800, `${entry.id}: the watch is the playback length and 0.8 s`);
  }
  assert.equal(new Set(actions.map(entry => entry.id)).size, actions.length);
  assert.ok(!actions.some(entry => entry.action === 'air-hug'), 'the hug is off in the small window, so it is not shot');
});

test('each command, typed after 测试：, reaches that action\'s entry and plays that very action (C-487: a name alone would pass a miswired entry)', async () => {
  for (const entry of actions) {
    const fake = fakeTestDeps(), { entries } = buildTestEntries(fake.deps);
    const match = matchTestEntry(entries, entry.command);
    assert.equal(match.kind, 'entry', entry.command);
    if (match.kind !== 'entry') continue;
    assert.equal(match.entry.name, `动作：${HER_ACTION_SPECS[entry.action].name}`, entry.command);
    await match.entry.run({ note() {} });
    assert.deepEqual(fake.calls.filter(call => call.startsWith('action.play:')), [`action.play:${entry.action}`], entry.command);
  }
});

test('the arm shots come after the older ones (their numbers stay), once per camera and action', () => {
  const shots = shotList(), firstArm = shots.findIndex(shot => shot.id.includes('-arm-'));
  assert.equal(shots[firstArm - 1].id, 'window-pinch-right');
  assert.equal(shots[firstArm - 1].order, '25', 'the shots sheets before this one used 01-25');
  const arms = shots.slice(firstArm);
  assert.equal(arms.length, ARM_CAMERAS.length * actions.length);
  for (const camera of ARM_CAMERAS) for (const entry of actions) assert.ok(arms.some(shot => shot.id === armShotId(camera, entry)), armShotId(camera, entry));
  assert.deepEqual(ARM_CAMERAS.map(camera => camera.yaw), [0, 35]);
});

/** A VRM-shaped glb header with these nodes and this humanoid (1.0 or 0.x). */
function glb(json: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(json));
  const pad = Buffer.concat([body, Buffer.alloc((4 - body.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(20 + pad.length, 8); header.writeUInt32LE(pad.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, pad]);
}

test('vrmFacts reads the arm bones of a VRM 1.0 and a 0.x header, with three.js node names, and skips a bone the model lacks', () => {
  const nodes = [{ name: 'root' }, { name: 'J_Bip_L_UpperArm' }, { name: 'J_Bip_L_LowerArm' }, { name: 'J_Bip_L_Hand' }, { name: 'Upper Arm.R' }, { name: 'J_Bip_R_LowerArm' }];
  const one = vrmFacts(glb({ nodes, extensions: { VRMC_vrm: { humanoid: { humanBones: {
    leftUpperArm: { node: 1 }, leftLowerArm: { node: 2 }, leftHand: { node: 3 }, rightUpperArm: { node: 4 }, rightLowerArm: { node: 5 } } } } } }));
  assert.deepEqual(one.armNodeNames, ['J_Bip_L_UpperArm', 'J_Bip_L_LowerArm', 'J_Bip_L_Hand', 'Upper_ArmR', 'J_Bip_R_LowerArm'], 'no right hand in this file; spaces and dots as three.js names them');
  const zero = vrmFacts(glb({ nodes, extensions: { VRM: { humanoid: { humanBones: [{ bone: 'leftUpperArm', node: 1 }, { bone: 'rightLowerArm', node: 5 }] } } } }));
  assert.deepEqual(zero.armNodeNames, ['J_Bip_L_UpperArm', 'J_Bip_R_LowerArm']);
  assert.deepEqual(vrmFacts(glb({ nodes })).armNodeNames, [], 'a plain glb names none');
  assert.deepEqual([...ARM_BONES], ['leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand']);
  assert.equal(one.boneNodeNames.rightLowerArm, 'J_Bip_R_LowerArm');
});

test('a malformed humanoid names no bone instead of stopping the run (C-487), as the app\'s own reader treats it', () => {
  const nodes = [{ name: 'root' }, { name: 'L_Upper' }, { name: 'R_Upper' }, { name: '' }];
  assert.deepEqual(vrmFacts(glb({ nodes, extensions: { VRM: { humanoid: { humanBones: {} } } } })).armNodeNames, [], 'humanBones not a list');
  assert.deepEqual(vrmFacts(glb({ nodes, extensions: { VRM: { humanoid: { humanBones: [null, { bone: 'leftUpperArm', node: 1 }, { bone: 'rightUpperArm', node: 2 }] } } } })).armNodeNames,
    ['L_Upper', 'R_Upper'], 'a broken entry is skipped');
  const odd = vrmFacts(glb({ nodes, extensions: { VRMC_vrm: { humanoid: { humanBones: { leftUpperArm: { node: '1' }, rightUpperArm: { node: 3 }, leftHand: { node: 99 }, head: { node: 2 } } } } } }));
  assert.deepEqual(odd.armNodeNames, [], 'a string index, an unnamed node and an index past the list name nothing');
  assert.equal(odd.headNodeName, 'R_Upper');
  assert.deepEqual(vrmFacts(glb({ extensions: { VRM: { humanoid: { humanBones: [{ bone: 'head', node: 0 }] } } } })).armNodeNames, [], 'no node list at all');
});

test('the bundled One.vrm gives its six arm bones and its head (a real file)', () => {
  const facts = vrmFacts(fs.readFileSync(new URL('../assets/bundled/one/one.vrm', import.meta.url)));
  assert.equal(facts.version, '1.0');
  assert.deepEqual(facts.armNodeNames, ['J_Bip_L_UpperArm', 'J_Bip_L_LowerArm', 'J_Bip_L_Hand', 'J_Bip_R_UpperArm', 'J_Bip_R_LowerArm', 'J_Bip_R_Hand']);
  assert.equal(facts.boneNodeNames.head, 'J_Bip_C_Head');
});

test('armTrack gives the page scene names, the 12° gate, and falls back to the joint turns when a pick\'s bone is missing', () => {
  const facts = { armNodeNames: ['LU', 'LL', 'LH', 'RU', 'RL', 'RH'], boneNodeNames: { leftUpperArm: 'LU', leftLowerArm: 'LL', leftHand: 'LH', rightUpperArm: 'RU', rightLowerArm: 'RL', rightHand: 'RH', head: 'HD' } };
  const of = (id: string) => actions.find(entry => entry.id === id)!;
  assert.deepEqual(armTrack(of('clap'), facts), { bones: facts.armNodeNames, pick: { kind: 'together', points: ['LH', 'RH'], ref: null }, minMoved: ARM_MIN_MOVED_DEG });
  assert.deepEqual(armTrack(of('cover-face'), facts).pick, { kind: 'to-face', points: ['LH', 'RH'], ref: 'HD' });
  assert.deepEqual(armTrack(of('wave'), facts).pick, { kind: 'highest', points: ['RH'], ref: null });
  assert.equal(armTrack(of('akimbo'), facts).pick, null);
  const headless = { ...facts, boneNodeNames: { ...facts.boneNodeNames, head: undefined as unknown as string } };
  assert.equal(armTrack(of('cover-face'), headless).pick, null, 'no head: the joint turns choose');
  assert.equal(ARM_MIN_MOVED_DEG, 12);
});

test('the README says how each arm shot was chosen and the gate', () => {
  const text = renderReadme({ when: 't', commit: 'abc', bg: '#000', window: { width: 480, height: 640 }, mosaics: [], shots: shotList(), models: [] });
  for (const entry of actions) assert.ok(text.includes(`${entry.title}取${entry.moment}`), entry.id);
  assert.ok(text.includes(`${ARM_MIN_MOVED_DEG}° 以上`));
});
