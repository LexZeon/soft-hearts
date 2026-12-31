// The pure parts of the real-picture shots (scripts/model-shots/real-shots-plan.mjs). The runner's own check (where the pictures may go) is in
// tests/vrm-real-shots-runner.test.mjs: the runner drives the app through scripts/pretrial, so it and its test stay out of the public export.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERAS, HEAD_ACTIONS, MOUTH_SPECS, cameraBasis, faceError, faceStep, modelLabels, morphNameFor, parseModelArg, physicsLine, physicsSwitches, mosaicLayout, orbitCamera, peakFor, renderReadme, sanitizeNodeName, shotList, vrmFacts, modelFacts, isArmShot, armTrack, ARM_ACTIONS } from '../scripts/model-shots/real-shots-plan.mjs';

const camera = { yaw: 0, pitch: 0, distance: 30, targetX: 0, targetY: 10, targetZ: 0, fov: 32 };

test('the shot list has a unique id and a unique two-digit order for every picture, and covers the asked-for set', () => {
  const shots = shotList();
  assert.equal(new Set(shots.map(shot => shot.id)).size, shots.length);
  assert.equal(new Set(shots.map(shot => shot.order)).size, shots.length);
  for (const id of [...CAMERAS.map(c => c.id), ...HEAD_ACTIONS.map(a => `window-${a.id}`), 'window-pinch-left', 'window-pinch-right']) assert.ok(shots.some(shot => shot.id === id), id);
  for (const spec of MOUTH_SPECS) for (const kind of ['window', 'face']) assert.ok(shots.some(shot => shot.id === `${kind}-mouth-${spec.id}`), `${kind}-mouth-${spec.id}`);
  assert.deepEqual(MOUTH_SPECS.map(spec => spec.id), ['aa', 'ih', 'ou', 'ee', 'oh', 'happy-aa', 'relaxed-ih']);
});

test('morph names: the exporter prefix, the VRoid and Japanese names, and a missing shape', () => {
  assert.equal(morphNameFor('aa', ['EA_blink', 'EA_aa']), 'EA_aa');
  assert.equal(morphNameFor('ih', ['Fcl_MTH_I', 'Fcl_MTH_A']), 'Fcl_MTH_I');
  assert.equal(morphNameFor('oh', ['OH']), 'OH');
  assert.equal(morphNameFor('ou', ['あ', 'い']), null);
  assert.equal(morphNameFor('aa', []), null);
});

test('peak: what she really opened is used; a vowel she never reached takes the aa peak; nothing seen is the stated fallback', () => {
  const names = ['EA_aa', 'EA_ih', 'EA_ou'];
  assert.deepEqual(peakFor('ih', names, { EA_aa: 0.55, EA_ih: 0.31 }), { value: 0.31, source: 'measured' });
  assert.deepEqual(peakFor('ou', names, { EA_aa: 0.55, EA_ou: 0.01 }), { value: 0.55, source: 'aa-peak' });
  assert.deepEqual(peakFor('aa', names, {}), { value: 0.6, source: 'fallback' });
  assert.equal(peakFor('aa', names, { EA_aa: 3 }).value, 1);
});

test('node names follow three.js: spaces become underscores and . : / [ ] go', () => {
  assert.equal(sanitizeNodeName('J_Bip C.Head'), 'J_Bip_CHead');
  assert.equal(sanitizeNodeName('head[0]:a/b'), 'head0ab');
});

test('orbit keeps the distance and the target and only turns the yaw (normalised)', () => {
  const side = orbitCamera(camera, 90), q = orbitCamera(camera, 35), around = orbitCamera(camera, 190);
  assert.deepEqual({ ...side, yaw: 0 }, camera);
  assert.equal(side.yaw, 90); assert.equal(q.yaw, 35); assert.equal(around.yaw, -170);
  // yaw + puts the camera on her left (+x): position = target - forward * distance
  const { forward } = cameraBasis(q), position = { x: q.targetX - forward.x * q.distance, z: q.targetZ - forward.z * q.distance };
  assert.ok(position.x > 0 && position.z > 0);
});

test('faceStep: a head that is high and small moves the camera up and nearer; a centred head of the wanted size changes nothing', () => {
  const window = { width: 480, height: 640 };
  const high = { x: 240, y: 120, axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20 };
  const next = faceStep(camera, high, window);
  assert.ok(next.targetY > camera.targetY, 'aims up at the face');
  assert.ok(next.distance < camera.distance, 'moves nearer');
  const unit = 0.28 * window.height, done = { x: 240, y: 320 - unit * 0.9, axisXX: unit, axisXY: 0, axisYX: 0, axisYY: unit };
  const same = faceStep(camera, done, window);
  assert.ok(Math.abs(same.targetY - camera.targetY) < 1e-6 && Math.abs(same.distance - camera.distance) < 0.01);
  assert.deepEqual(faceError(done, window), { centre: 0, size: 0 });
  assert.deepEqual(faceStep(camera, { ...high, axisXX: 0, axisYY: 0 }, window), camera, 'no usable head: no move');
});

test('faceStep follows the camera turn: at 90° a head to the right of centre moves the target along -z, not x', () => {
  const side = orbitCamera(camera, 90), window = { width: 400, height: 400 };
  const next = faceStep(side, { x: 300, y: 200 - 30 * 0.9, axisXX: 30, axisXY: 0, axisYX: 0, axisYY: 30 }, window, { unitFraction: 30 / 400 });
  assert.ok(Math.abs(next.targetX - side.targetX) < 1e-6);
  assert.ok(next.targetZ !== side.targetZ);
});

test('faceStep fixedScale: a turned head keeps the front close-up distance and only re-aims (a scalp patch seen from the side is small)', () => {
  const close = { ...camera, distance: 7.5 }, side = orbitCamera(close, 90), window = { width: 480, height: 640 };
  assert.equal(side.distance, close.distance, 'the orbit keeps the distance');
  const thin = { x: 300, y: 200, axisXX: 4, axisXY: 0, axisYX: 0, axisYY: 60 }; // edge-on: one axis collapsed, the other short
  const free = faceStep(side, thin, window), fixed = faceStep(side, thin, window, { fixedScale: true });
  assert.ok(free.distance < side.distance * 0.5, 'without it the small patch drives the camera in');
  assert.equal(fixed.distance, side.distance, 'with it the distance stays');
  assert.ok(Math.abs(fixed.targetZ - side.targetZ) > 1e-6, 're-aims sideways (the camera looks along x at 90°)');
  const unit = 0.28 * window.height, centred = { x: 240, y: 320 - unit * 0.9, axisXX: 4, axisXY: 0, axisYX: 0, axisYY: 60 };
  assert.deepEqual(faceError(centred, window, { fixedScale: true }), { centre: 0, size: 0 });
  assert.ok(faceError(centred, window).size > 0.5, 'read from the patch the size would look far off');
});

test('mosaic layout: cells side by side and a size that holds all of them', () => {
  const layout = mosaicLayout({ count: 3, width: 100, height: 200 });
  assert.equal(layout.cells.length, 3);
  assert.ok(layout.cells[2].x + 100 <= layout.width && layout.cells[0].y + 200 + layout.label <= layout.height);
  assert.ok(layout.cells[1].x >= layout.cells[0].x + 100);
});

test('model labels come from the file name, are Windows-safe and stay distinct for a repeated name', () => {
  assert.deepEqual(modelLabels(['C:\\a\\hotaru v5.vrm', 'D:/b/hotaru v5.vrm', '/x/y/b?.vrm']), ['hotaru_v5', 'hotaru_v5-2', 'b_']);
});

test('a model argument may end in @hair / @chest / @hair,chest to shoot it with those physics switches on; an unknown part is refused', () => {
  assert.deepEqual(parseModelArg('C:/x/a.vrm'), { file: 'C:/x/a.vrm', physics: [] });
  assert.deepEqual(parseModelArg('C:/x/a.vrm@hair'), { file: 'C:/x/a.vrm', physics: ['hair'] });
  assert.deepEqual(parseModelArg('a.vrm@chest,hair,chest'), { file: 'a.vrm', physics: ['hair', 'chest'] }, 'the app order, each once');
  assert.deepEqual(parseModelArg('C:/x/a@v 2.vrm'), { file: 'C:/x/a@v 2.vrm', physics: [] }, 'an @ that is part of the name stays');
  assert.deepEqual(parseModelArg('C:/me@home/a.vrm'), { file: 'C:/me@home/a.vrm', physics: [] });
  assert.deepEqual(parseModelArg('a.vrm@Hair'), { file: 'a.vrm', physics: ['hair'] }, 'the switch name is not case-sensitive');
  assert.deepEqual(parseModelArg('a.vrm@'), { file: 'a.vrm@', physics: [] }, 'an empty suffix is part of the file name');
  assert.deepEqual(parseModelArg('a.vrm@hair,'), { file: 'a.vrm@hair,', physics: [] }, 'an empty part is part of the file name');
  assert.throws(() => parseModelArg('a.vrm@legs'), /unknown physics part "legs"/);
  assert.throws(() => parseModelArg('a.vrm@Legs'), /unknown physics part "legs"/, 'an unknown part in another case is refused too, not taken as a file');
  assert.deepEqual(physicsSwitches(['hair']), { hair: { enabled: true }, chest: { enabled: false } }, 'every switch is sent, so a later model does not inherit an earlier one');
  assert.deepEqual(physicsSwitches(), { hair: { enabled: false }, chest: { enabled: false } });
  assert.equal(physicsLine(['chest']), '头发物理 关，胸部弹性 开');
});

test('the same file shot with and without physics gets two labels, and its section says which switches were on', () => {
  assert.deepEqual(modelLabels(['a.vrm', 'a.vrm', 'a.vrm'], [[], ['hair', 'chest'], []]), ['a', 'a-hair-chest', 'a-2']);
  assert.deepEqual(modelLabels(['C:/x/Gene.vrm', 'D:/x/gene.vrm']), ['Gene', 'gene-2'], 'names one Windows folder would share stay apart');
  assert.deepEqual(modelLabels(['a', 'a', 'a-2']), ['a', 'a-2', 'a-2-2'], 'a generated suffix never takes another model\'s label');
  const text = renderReadme({ when: 't', commit: 'c', bg: '#000', window: null, mosaics: [], shots: shotList(), models: [{ label: 'a', file: 'a.vrm' }, { label: 'a-hair', file: 'a.vrm', physics: ['hair'], physicsRead: '头发物理 开' }] });
  assert.match(text, /## a\n\n文件：`a\.vrm`（只读，没有复制进仓库）\n\n物理开关：头发物理 关，胸部弹性 关\n/);
  assert.match(text, /## a-hair\n\n文件：`a\.vrm`（只读，没有复制进仓库）\n\n物理开关：头发物理 开，胸部弹性 关（应用读回：头发物理 开）\n/);
});

test('vrmFacts reads the head bone and the preset names from a VRM 1.0 header, and refuses other files', () => {
  const json = Buffer.from(JSON.stringify({ nodes: [{ name: 'root' }, { name: 'J_Bip_C_Head' }], meshes: [{ name: 'face', extras: { targetNames: ['EA_aa'] } }],
    extensions: { VRMC_vrm: { humanoid: { humanBones: { head: { node: 1 } } }, expressions: { preset: { aa: {}, happy: {} } } } } }));
  const pad = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(20 + pad.length, 8); header.writeUInt32LE(pad.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const facts = vrmFacts(Buffer.concat([header, pad]));
  assert.equal(facts.version, '1.0'); assert.equal(facts.headNodeName, 'J_Bip_C_Head'); assert.deepEqual(facts.presets, ['aa', 'happy']); assert.equal(facts.meshes[0].targets[0], 'EA_aa');
  assert.throws(() => vrmFacts(Buffer.from('not a glb at all, but long enough to read')), /binary glTF/);
});

test('a PMX model (Gene, Mumi) is shot by the standard MMD bone names; a .vrm still reads its header; --only arms keeps the sixteen arm shots', () => {
  const facts = modelFacts('C:/models/gene/model.PMX', Buffer.alloc(0));
  assert.equal(facts.version, 'pmx'); assert.equal(facts.armNodeNames.length, 6); assert.equal(facts.headNodeName, facts.boneNodeNames.head);
  const track = armTrack(ARM_ACTIONS.find(action => action.id === 'clap'), facts);
  assert.equal(track.bones.length, 6); assert.ok(track.pick && track.pick.points.length === 2, 'the clap picks its frame by the two hands');
  assert.throws(() => modelFacts('a.vrm', Buffer.from('not a glb at all, but long enough to read')), /binary glTF/);
  const arms = shotList().filter(shot => isArmShot(shot.id));
  assert.equal(arms.length, 16); assert.ok(arms.some(shot => shot.order === '30' && shot.id === 'window-arm-akimbo'));
});

test('the README lists every picture and says what was not taken', () => {
  const shots = shotList();
  const text = renderReadme({ when: 't', commit: 'abc', bg: '#000', window: { width: 480, height: 640 }, mosaics: ['_mosaic/01-window-front.png'], shots,
    models: [{ label: 'm', file: 'C:/m.vrm', facts: { version: '1.0', headName: 'H', presets: ['aa'] }, capability: { lines: ['她的动作：23 个里能做 20 个。'], rows: [], status: 's' }, pinch: [{ side: '左脸', note: '命中' }],
      mouth: [{ title: 'aa', names: 'EA_aa', value: 0.5, source: 'measured' }], missing: ['window-nod: no frame'], notes: [] }] });
  for (const shot of shots) assert.ok(text.includes(`${shot.order}-${shot.id}.png`), shot.id);
  assert.ok(text.includes('她的动作：23 个里能做 20 个') && text.includes('window-nod: no frame') && text.includes('测得的最大值'));
});
