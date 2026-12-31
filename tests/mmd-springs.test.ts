// I-318 (docs/claude/2026-12-29-springs-for-mmd.md): an MMD model that came with no physics: its hair, skirt and tail swing with her; everything else, and
// every model that has physics, stays exactly as it was.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { setEarlyOn } from '../shared/foundation/early-features';
import { partSourceFromMmd } from '../src/stage/deform/parts/source';
import { findChains } from '../src/stage/mmd-spring/find-chains';
import { guessedBones, guessedSwingWords } from '../src/stage/mmd-spring/guessed';
import { MmdSprings, guessSprings } from '../src/stage/mmd-spring/mmd-springs';
import { swingWord } from '../src/stage/mmd-spring/names';
import { readMesh } from '../src/stage/mmd-spring/read-mesh';
import { nearestOnSegment } from '../src/stage/vrm-spring/body-colliders';
import { restHairOn } from '../src/stage/vrm-spring/hair-rest';
import { WindowPhysics, type WindowPhysicsRuntime } from '../src/unbound/window-mode/window-physics';
import { PERF_TIERS } from '../shared/unbound/perf-tiers';
import { FigurePhysicsSync } from '../src/unbound/figure-physics';
import { actor } from '../scripts/dev/mmd-spring/scene';
import { standClip } from './helpers/unbound-gene';
import { DRESSED, looseModel, strand, type LooseBone } from './helpers/loose-model';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

const ON = normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: true, strength: 1 }, quality: 'standard' }), OFF = normalizeModelPhysicsSettings({ hair: { enabled: false, strength: 1 } });
const DEG = 180 / Math.PI, Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0);
const found = (mesh: SkinnedMesh) => { const reading = readMesh(mesh), { chains, passed } = findChains(reading.bones, reading.unit); return { chains: chains.map(c => `${c.kind}:${c.joints.map(i => reading.bones[i].name).join('>')}`), passed: passed.map(p => `${p.name}:${p.why}`) }; };
const pose = (mesh: SkinnedMesh) => mesh.skeleton.bones.map(b => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]);

/** Her frames as the figure runs them: what the springs added comes off, the pose is written, the springs run. */
function runner(springs: MmdSprings, mesh: SkinnedMesh, write: (t: number) => void) {
  let t = 0;
  return (seconds: number, fps = 60, each: () => void = () => {}) => { for (let i = 0; i < Math.round(seconds * fps); i++) { t += 1 / fps; springs.restore(); write(t); mesh.updateMatrixWorld(true); springs.frame(1 / fps); mesh.updateMatrixWorld(true); each(); } };
}
const swing = (bone: Bone, rest = new Quaternion()) => bone.quaternion.angleTo(rest) * DEG;

test('names: each says one thing; ornaments, her body and helper bones are never a string', () => {
  for (const [name, kind] of Object.entries({ 左横髪１: 'hair', '前髪1_2': 'hair', J_Sec_Hair1_01: 'hair', 'Bip001 ponytail02': 'hair', アホ毛: 'hair', ｽｶｰﾄ_0_1: 'skirt', 右裾: 'skirt', Skirt_L_01: 'skirt', 裙子前: 'skirt', マント左: 'cape', しっぽ1: 'tail', tail_02: 'tail', リボン左1: 'ribbon', 领带: 'ribbon',
    髪飾り: 'hard', 左耳: 'hard', 'hair clip': 'hard', Hairband: 'hard', 左髪ＩＫ: 'hard', 帽子: 'hard', 葉っぱ: 'hard', イヤリング: 'hard', 左足: 'body', 右腕捩: 'body', 左胸: 'body', oppai_L: 'body', 右袖: 'body', eyebrow_L: 'body', センター: 'body', 'Bone 01': null, 頭: null }))
    assert.equal(swingWord(name), kind, name);
});

test('the strings of a made-up body: hair, skirt and tail from root to tip, nothing of her body', async t => {
  const m = await looseModel(); t.after(m.close);
  assert.deepEqual(found(m.mesh).chains.sort(), ['hair:左横髪1>左横髪2>左横髪3', 'hair:前髪1>前髪2', 'hair:後髪1>後髪2>後髪3>後髪4>後髪5', 'skirt:スカート前1>スカート前2>スカート前3', 'skirt:スカート後1>スカート後2', 'tail:しっぽ1>しっぽ2>しっぽ3>しっぽ4'].sort());
});

test('what is not surely loose stays still: ornaments, a wig on one bone, a cape on her head, a copied bone, a name that says nothing', async t => {
  const extra: LooseBone[] = [
    ...strand('髪飾り', '頭', [1.2, 19, 0], [0.4, -0.9, 0], 3), ...strand('マント', '頭', [0, 18, 1.3], [0, -1.2, 0], 3), ...strand('Bone', '頭', [-1.2, 18, 0], [0, -1, 0], 3),
    { name: '髪全体', on: '頭', at: [0, 19, 0], tip: [0, 16.5, 0], thick: 1.3 }, // the whole wig: goes all the way round her head
    { name: '後髪左', on: '頭', at: [0.6, 18, 1.2], tip: [0.6, 16, 1.2], grant: { parent: 6, ratio: 0.5 } }, // turned by another bone already
    { name: '左髪先', on: '頭', at: [1.2, 18, 0.4], tip: [1.2, 17.8, 0.4] }, // 2 cm: nothing to swing
    { name: 'スカート板', on: '下半身', at: [0, 11, 1.2], tip: [0, 11.1, 3.4] }, // sticks straight out: a bustle, not a hanging hem
  ];
  const m = await looseModel(extra); t.after(m.close);
  const { chains, passed } = found(m.mesh);
  assert.deepEqual(chains, []);
  assert.deepEqual(passed.sort(), ['スカート板:shape', 'マント1:place', '髪全体:wraps', '髪飾り1:hard', '左髪先:short'].sort());
  assert.ok(MmdSprings.of(m.mesh) === null, 'nothing surely loose: no springs at all');
});

test('a model with one moving rigid body of its own is left to it, whatever its bones are called; the bundled two are untouched to the bit', async t => {
  setEarlyOn(['mmd-springs']); t.after(() => setEarlyOn([]));
  const m = await looseModel(DRESSED, { rigidBodies: [{ boneIndex: 6, type: 0 }, { boneIndex: 22, type: 1 }] }), still = await looseModel(DRESSED, { rigidBodies: [{ boneIndex: 6, type: 0 }] });
  t.after(m.close); t.after(still.close);
  assert.ok(guessSprings(m.mesh) === null, 'its own physics'); // never printed: a diff of her whole skeleton takes gigabytes
  assert.ok(guessSprings(still.mesh), 'bodies that only stand still (type 0) move nothing: that is no physics');
  for (const f of [await loadPublicGeneForTargets(), await loadPmxForTargets('assets/bundled/mumi/model.pmx')]) {
    t.after(() => f.close());
    const before = JSON.stringify([pose(f.mesh), f.mesh.geometry.userData]);
    assert.ok(guessSprings(f.mesh) === null); assert.equal(guessedBones(f.mesh).size, 0);
    assert.equal(JSON.stringify([pose(f.mesh), f.mesh.geometry.userData]), before);
  }
});

test('reading her changes nothing: file data and pose are as they were, even posed and moved', async t => {
  const m = await looseModel(); t.after(m.close);
  m.mesh.position.set(3, 1, -2); m.mesh.scale.setScalar(0.7); m.bone('頭').quaternion.setFromAxisAngle(Y, 0.6); m.bone('後髪2').quaternion.setFromAxisAngle(X, 0.2); m.mesh.updateMatrixWorld(true);
  const position = m.mesh.geometry.getAttribute('position').array.slice(), before = pose(m.mesh);
  const a = MmdSprings.of(m.mesh)!, long = (s: MmdSprings) => s.rig.chains.map(c => c.joints.reduce((sum, j) => sum + j.length, 0)), lengths = long(a);
  assert.deepEqual(pose(m.mesh), before); assert.deepEqual(m.mesh.geometry.getAttribute('position').array, position);
  const straight = await looseModel(); t.after(straight.close);
  long(MmdSprings.of(straight.mesh)!).forEach((length, i) => assert.ok(Math.abs(length - lengths[i]) < 1e-4, 'measured from the bind pose, however she stands'));
});

for (const fps of [15, 30, 60, 120]) test(`she turns her head at ${fps} fps: her hair trails, her skirt does not, all is still again, and no bone is longer`, async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  const head = m.bone('頭'), run = runner(springs, m.mesh, now => head.quaternion.setFromAxisAngle(Y, 0.9 * Math.min(1, Math.max(0, (now - 1) / 0.3)))), hair = m.bone('左横髪1'), others = m.mesh.skeleton.bones.filter(b => !/髪|スカート|しっぽ/.test(b.name) && b !== head);
  run(1, fps); assert.ok(swing(hair) < 0.5, 'standing still: nothing moves');
  let most = 0, step = 0, was = hair.quaternion.clone();
  const bones = m.mesh.skeleton.bones.map(b => b.position.clone());
  run(1, fps, () => { most = Math.max(most, swing(hair)); step = Math.max(step, was.angleTo(hair.quaternion) * DEG); was.copy(hair.quaternion); });
  assert.ok(most > 3 && most < 60, `her back hair trails: ${most.toFixed(1)}`);
  assert.ok(swing(m.bone('スカート前1')) < 0.5, 'her skirt has no reason to');
  run(3, fps);
  assert.ok(swing(hair) < 1.5 && swing(m.bone('左横髪3')) < 1.5, `still again: ${swing(hair).toFixed(2)}`);
  m.mesh.skeleton.bones.forEach((b, i) => { assert.ok(b.position.equals(bones[i]), b.name); assert.ok(b.scale.x === 1); });
  for (const b of others) assert.ok(b.quaternion.equals(new Quaternion()), `${b.name} is not ours`);
});

test('the same at every frame rate: how far her hair swings differs by a few degrees at most', async t => {
  const peaks = [];
  for (const fps of [15, 30, 120]) {
    const m = await looseModel(); t.after(m.close);
    const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
    let most = 0; runner(springs, m.mesh, now => m.bone('頭').quaternion.setFromAxisAngle(Y, 0.9 * Math.min(1, Math.max(0, (now - 0.5) / 0.4))))(2, fps, () => { most = Math.max(most, swing(m.bone('左横髪1'))); });
    peaks.push(most);
  }
  assert.ok(Math.max(...peaks) - Math.min(...peaks) < 5, peaks.map(p => p.toFixed(1)).join(' '));
});

test('carried far in one frame her hair does not fly; dragged hard it swings within reason; nothing is ever not a number', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  let x = 0; const run = runner(springs, m.mesh, () => { m.mesh.position.x = x; }), hair = m.bone('後髪1');
  run(1); x = 40;
  let most = 0; run(1, 60, () => { most = Math.max(most, swing(hair)); });
  assert.ok(most < 3, `3 m in one frame: ${most.toFixed(1)}`);
  most = 0; for (let i = 0; i < 40; i++) { x = 40 + 6 * Math.sin(i / 3); run(1 / 60, 60, () => { for (const j of springs.rig.chains.flatMap(c => c.joints)) { most = Math.max(most, swing(j.bone)); assert.ok(j.bone.quaternion.toArray().every(Number.isFinite)); } }); }
  assert.ok(most > 8 && most < 105, `shaken by the shoulder: ${most.toFixed(1)}`);
  let root = 0, fold = 0; for (let i = 0; i < 120; i++) { x = 40 + 20 * Math.sin(i / 4); run(1 / 60, 60, () => { for (const c of springs.rig.chains) c.joints.forEach((j, k) => { if (k) fold = Math.max(fold, swing(j.bone)); else root = Math.max(root, swing(j.bone)); }); }); }
  assert.ok(root < 76, `harder than any hand: no lock leaves her head by more than ${root.toFixed(1)}`); assert.ok(fold < 102, `nor folds back onto itself: ${fold.toFixed(1)}`);
});

test('she sits: her front skirt goes over her thighs, not into them; her hair stays out of her head and back', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  const legs = [m.bone('左足'), m.bone('右足')], head = m.bone('頭'), run = runner(springs, m.mesh, now => { const s = Math.min(1, Math.max(0, now - 0.5)); for (const leg of legs) leg.quaternion.setFromAxisAngle(X, -1.3 * s); head.quaternion.setFromAxisAngle(X, -0.4 * s); });
  const p = new Vector3(), n = new Vector3(), unit = springs.rig.unit;
  const deep = () => Math.max(...springs.rig.chains.flatMap(c => c.joints.map(j => { p.copy(j.axis).multiplyScalar(j.length * unit).applyMatrix4(j.bone.matrixWorld); // its tail
    return Math.max(0, ...j.colliders.map(({ index, reach }) => { const c = springs.rig.colliders[index], a = c.offset.clone().applyMatrix4(c.bone.matrixWorld), b = c.tail ? c.tail.clone().applyMatrix4(c.bone.matrixWorld) : null; return Math.min(c.radiusM, reach ?? c.radiusM) - p.distanceTo(nearestOnSegment(p, a, b, n)) / unit; })); })));
  let worst = 0; run(3, 60, () => { worst = Math.max(worst, deep()); });
  assert.ok(springs.rig.colliders.length >= 8, 'her body is measured');
  assert.ok(worst < 0.01, `into her by ${(worst * 100).toFixed(2)} cm`);
  assert.ok(swing(m.bone('スカート前1')) > 20, 'her thigh lifts it');
});

test('lifted over her thigh, the hem below hangs down again: it does not stand out in front of her like a board', async t => {
  const m = await looseModel(strand('スカート前', '下半身', [0.8, 12.1, -1.05], [0, -1.2, -0.15], 7)); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  const legs = [m.bone('左足'), m.bone('右足')], run = runner(springs, m.mesh, now => { for (const leg of legs) leg.quaternion.setFromAxisAngle(X, -1.5 * Math.min(1, Math.max(0, now - 0.5))); });
  run(4);
  const down = (name: string) => { const chain = springs.rig.chains.find(c => c.joints.some(j => j.bone.name === name))!, j = chain.joints.find(x => x.bone.name === name)!; return j.axis.clone().transformDirection(j.bone.matrixWorld).angleTo(new Vector3(0, -1, 0)) * DEG; };
  assert.ok(down('スカート前1') > 45, `on her thigh: ${down('スカート前1').toFixed(0)}`);
  assert.ok(down('スカート前7') < down('スカート前1') - 15, `its hem falls: ${down('スカート前1').toFixed(0)} then ${down('スカート前7').toFixed(0)}`);
});

test('hair found under the edge of what she lies on glides up onto it, never in one frame', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  const run = runner(springs, m.mesh, () => {}), locks = springs.rig.chains.filter(c => c.fromHead).flatMap(c => c.joints.map(j => j.bone)); run(1);
  const tip = m.bone('後髪5').getWorldPosition(new Vector3()), top = new Matrix4().makeTranslation(tip.x, tip.y - 0.3, tip.z); // a desk's top comes in through the last piece
  restHairOn(m.mesh, [{ matrix: top, inverse: top.clone().invert(), halfX: 20, halfZ: 20, top: 0 }]);
  let step = 0, was = locks.map(b => b.quaternion.clone());
  run(2, 60, () => { step = Math.max(step, ...locks.map((b, i) => b.quaternion.angleTo(was[i]) * DEG)); was = locks.map(b => b.quaternion.clone()); });
  assert.ok(m.bone('後髪5').localToWorld(new Vector3(0, -1.3, 0.05)).y > tip.y - 0.35, 'it lies on the desk');
  assert.ok(step > 1 && step < 9, `the most in one frame: ${step.toFixed(1)}`);
});

test('what somebody else puts on a lock is where it comes to rest, never added up; restore takes only ours off', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  const hair = m.bone('後髪3'), lifted = new Quaternion().setFromAxisAngle(X, 0.3); let by = new Quaternion();
  const run = runner(springs, m.mesh, () => { hair.quaternion.copy(by); });
  run(1); by = lifted; let step = 0; const was = hair.quaternion.clone();
  run(2.5, 60, () => { step = Math.max(step, was.angleTo(hair.quaternion) * DEG); was.copy(hair.quaternion); });
  assert.ok(swing(hair, lifted) < 1.5, `it rests where it was put: ${swing(hair, lifted).toFixed(2)}`);
  assert.ok(step < 6, `and goes there, not at once: ${step.toFixed(1)} a frame`);
  const free = m.bone('左横髪1'); for (const a of [0.1, 0.2, 0.3]) { springs.restore(); m.bone('頭').quaternion.setFromAxisAngle(Y, a); m.mesh.updateMatrixWorld(true); springs.frame(1 / 60); }
  assert.ok(swing(free) > 0.05, `${swing(free)}`); springs.restore(); assert.ok(free.quaternion.equals(new Quaternion()), 'ours comes off');
  springs.frame(1 / 60); free.quaternion.setFromAxisAngle(X, 0.7); springs.restore(); assert.ok(Math.abs(swing(free) - 0.7 * DEG) < 0.01, 'what was written since stays');
});

test('switched off it eases back and lets go of every bone; hidden and disposed too', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!; springs.configure(ON);
  let x = 0; const run = runner(springs, m.mesh, () => { m.mesh.position.x = x; }), hair = m.bone('後髪1');
  run(0.5); run(0.3, 60, () => { x += 0.25; });
  const at = swing(hair); assert.ok(at > 3); springs.configure(OFF);
  let step = 0; const was = hair.quaternion.clone(); run(1, 60, () => { step = Math.max(step, was.angleTo(hair.quaternion) * DEG); was.copy(hair.quaternion); });
  assert.ok(step < at / 3, `eased, not dropped: ${step.toFixed(1)} of ${at.toFixed(1)}`);
  assert.ok(hair.quaternion.equals(new Quaternion())); assert.equal(springs.running, false);
  springs.configure(ON); run(0.3, 60, () => { x += 0.25; }); springs.setVisible(false); assert.ok(hair.quaternion.equals(new Quaternion()));
  springs.setVisible(true); run(0.3, 60, () => { x += 0.25; }); springs.dispose(); assert.ok(hair.quaternion.equals(new Quaternion()));
  springs.frame(1 / 60); assert.ok(hair.quaternion.equals(new Quaternion()), 'gone is gone');
});

test('the frame it is switched off in is hardly another one: how freely it swings goes with the fade too', async t => {
  const after: Quaternion[] = [];
  for (const switched of [false, true]) {
    const m = await looseModel(); t.after(m.close); const springs = MmdSprings.of(m.mesh)!; springs.configure(ON); let x = 0;
    const run = runner(springs, m.mesh, () => { m.mesh.position.x = x; }); run(0.5); run(0.2, 60, () => { x += 0.25; }); if (switched) springs.configure(OFF);
    x += 0.25; run(1 / 60); after.push(m.bone('後髪1').quaternion.clone()); springs.dispose();
  }
  const by = after[0].angleTo(after[1]) * DEG; assert.ok(by < 0.5, `${by} deg`);
});

test('on a screen whose frames are no whole number of its steps a lock swings as evenly as she moves', async t => {
  const m = await looseModel(); t.after(m.close); const springs = MmdSprings.of(m.mesh)!; springs.configure(ON); const dt = 1 / 90, lock = m.bone('後髪1'), was = new Quaternion(), turns: number[] = [];
  for (let i = 0; i < 270; i++) { m.mesh.position.x = 1.5 * Math.sin(i * dt * 4); m.mesh.updateMatrixWorld(true); springs.frame(dt); if (i > 90) turns.push(lock.quaternion.angleTo(was) * DEG); was.copy(lock.quaternion); }
  const top = Math.max(...turns), uneven = Math.max(...turns.slice(1).map((turn, i) => Math.abs(turn - turns[i]))) / top;
  assert.ok(top > 0.1, `it swings: ${top} deg a frame`); assert.ok(uneven < 0.3, `one frame to the next its speed changes by ${uneven} of the fastest`); springs.dispose();
});

test('no lock swings twice: the soft layer reads these bones as physics while they swing, and has them back when they do not', async t => {
  const m = await looseModel(); t.after(m.close);
  const springs = MmdSprings.of(m.mesh)!, physics = () => partSourceFromMmd(m.mesh).bones.filter(b => b.physics).map(b => b.name);
  assert.deepEqual(physics(), []); springs.configure(ON);
  assert.deepEqual(physics().sort(), DRESSED.map(b => b.name).sort()); springs.configure(OFF); assert.deepEqual(physics(), []);
  springs.configure(ON); springs.dispose(); assert.deepEqual(physics(), []);
});

test('in the window: off as shipped; opened, it runs in her frame with the saved switch, no Ammo, and says it was guessed', async t => {
  const m = await looseModel(); t.after(m.close); t.after(() => setEarlyOn([]));
  let ammo = 0; const none = { supported: false, bones: 0, bodies: 0, reason: 'none' };
  const runtime: WindowPhysicsRuntime = { loadAmmo: () => { ammo++; return new Promise(() => {}); }, support: () => ({ hair: none, chest: none }), make: () => { throw new Error('no'); }, outputBones: () => ({ hair: [], chest: [] }) };
  const order: string[] = []; const attached: unknown[] = [];
  const figure = { mesh: m.mesh, configureJelly: () => { order.push(`soft ${guessedBones(m.mesh).size > 0}`); }, attachPhysics: (p: unknown) => { attached.push(p); order.push('attach'); }, hidePhysics: () => {} };
  const shipped = new WindowPhysics(runtime); void shipped.set(ON); void shipped.attach(figure);
  assert.equal(attached.length, 0, 'off as shipped'); assert.equal(shipped.state(false).guessed, undefined); assert.equal(shipped.running, false);
  setEarlyOn(['mmd-springs']); order.length = 0;
  const physics = new WindowPhysics(runtime); void physics.set(ON); void physics.attach(figure);
  assert.ok(attached[0] instanceof MmdSprings); assert.deepEqual(order, ['attach', 'soft true'], 'the soft layer looks after it knows whose the hair is');
  assert.equal(ammo, 0); assert.equal(physics.running, true); assert.ok(physics.movingBones().includes(m.bone('後髪1')), 'the frame pace sees it swing');
  const state = physics.state(false); assert.equal(state.support.hair.supported, true); assert.equal(state.support.chest.supported, false, 'the chest is not guessed');
  assert.deepEqual(state.guessed, { strings: { hair: 3, skirt: 2, tail: 1 }, on: true });
  assert.equal(guessedSwingWords(state.guessed), '这个模型没带物理，头发和衣服的摆动是软件猜的：头发 3 串、裙摆和衣摆 2 串、尾巴 1 串。认不准的没有动。'); assert.equal(guessedSwingWords(undefined), null);
  physics.previewOnly = true; assert.equal(physics.state(false).guessed!.on, true, 'the control window runs nothing itself, but the card there speaks of her'); physics.previewOnly = false;
  // Switched off, or at no strength: the card must not say they swing.
  const still = '这个模型没带物理，软件猜出这几串可以摆：头发 3 串、裙摆和衣摆 2 串、尾巴 1 串。打开「头发物理」、强度大于 0，它们才会动。';
  void physics.set(OFF); assert.equal(physics.running, false); assert.equal(guessedSwingWords(physics.state(false).guessed), still);
  void physics.set(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 0 } })); assert.equal(guessedSwingWords(physics.state(false).guessed), still);
});

test('a bow on her chest goes with the hair switch, on and swinging; her chest itself is never guessed', async t => {
  const m = await looseModel([...strand('胸リボン', '上半身2', [0, 15.5, -1.3], [0, -0.9, -0.1], 3), ...strand('左胸', '上半身2', [0.6, 15, -1], [0, -0.1, -0.5], 2), ...strand('bust_tail', '上半身2', [-0.6, 15, -1], [0, -0.9, -0.5], 3), ...strand('oppai_L', '上半身2', [-0.3, 15, -1], [0, -0.9, -0.5], 3)]); t.after(m.close);
  const s = MmdSprings.of(m.mesh)!; t.after(() => s.dispose()); assert.deepEqual(s.found.map(chain => chain.name), ['胸リボン1']);
  s.configure(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: false, strength: 1 } })); assert.deepEqual(s.rig.chains.map(chain => chain.part), ['hair']);
  const bow = m.bone('胸リボン1'), run = runner(s, m.mesh, time => { m.bone('上半身2').quaternion.setFromAxisAngle(Y, 0.5 * Math.sin(time * 5)); }); let most = 0; const rest = bow.quaternion.clone();
  for (let i = 0; i < 120; i++) { run(1 / 60); most = Math.max(most, bow.quaternion.angleTo(rest) * DEG); }
  assert.ok(most > 2, `it swings (${most.toFixed(1)})`);
});

test('hidden or stuck while she was being carried along: her hair does not flick when she is back', async t => {
  for (const how of ['gap', 'hide']) {
    const m = await looseModel(), s = MmdSprings.of(m.mesh)!; s.configure(ON); let x = 0; const run = runner(s, m.mesh, () => { m.mesh.position.x = x; });
    const off = () => Math.max(...s.rig.chains.flatMap(c => c.joints.map(j => j.bone.quaternion.angleTo(j.restLocal) * DEG)));
    for (let i = 0; i < 60; i++) run(1 / 60);
    for (let i = 0; i < 120; i++) { x += 25 / 60; run(1 / 60); }
    if (how === 'gap') { s.restore(); m.mesh.updateMatrixWorld(true); s.frame(3); } else { s.setVisible(false); s.setVisible(true); run(1 / 60); }
    const back = off(); let most = back; for (let i = 0; i < 60; i++) { run(1 / 60); most = Math.max(most, off()); }
    assert.ok(most < back + 3, `${how}: ${back.toFixed(1)} as she came back, then up to ${most.toFixed(1)}`); s.dispose(); m.close();
  }
});

test('in full screen: the same, asked for once per figure', async t => {
  const m = await looseModel(); t.after(m.close); t.after(() => setEarlyOn([]));
  let ammo = 0, attached = 0; const order: string[] = [];
  const target = { mesh: m.mesh, physics: null as MmdSprings | null, get hasPhysics() { return !!this.physics; }, attachPhysics(p: MmdSprings) { attached++; this.physics = p; }, configurePhysics(s: typeof ON) { this.physics?.configure(s); }, configureJelly() { order.push(`soft ${guessedBones(m.mesh).size > 0}`); } };
  const sync = new FigurePhysicsSync(() => { ammo++; return new Promise(() => {}); }), scene = { physics: ON } as never, tier = () => PERF_TIERS[0], ask = () => sync.sync(target as never, scene, tier, () => true);
  await ask(); assert.equal(attached, 0, 'off as shipped');
  setEarlyOn(['mmd-springs']); const other = new FigurePhysicsSync(() => { ammo++; return new Promise(() => {}); }); order.length = 0;
  await other.sync(target as never, scene, tier, () => true); await other.sync(target as never, scene, tier, () => true);
  assert.equal(attached, 1); assert.equal(target.physics!.running, true); assert.equal(ammo, 0); assert.deepEqual(order, ['soft true', 'soft true']);
});

for (const fps of [30, 60]) test(`a real body with its rigid bodies taken out, on her own frames at ${fps} fps: she turns, walks and is dragged; her hair and cape swing, and nothing jumps`, async t => {
  const f = await loadPublicGeneForTargets(); t.after(() => f.close());
  const her = actor(f.mesh, 'spring', await standClip(f.mesh), null), rig = her.springs!.rig, bones = rig.chains.flatMap(c => c.joints.map(j => j.bone));
  assert.ok(rig.chains.length >= 25, `${rig.chains.length} strings`); assert.ok(!bones.some(b => /胸|耳|飾|腕|足/.test(b.name)));
  her.begin('stand'); for (let i = 0; i < 2 * fps; i++) her.step(i ? 1 / fps : 0);
  for (const scene of ['turn', 'walk', 'drag'] as const) {
    her.begin(scene); let most = 0, jump = 0; const was = bones.map(b => b.quaternion.clone()), step = bones.map(() => new Quaternion());
    for (let i = 0; i < 5 * fps; i++) {
      her.step(1 / fps);
      bones.forEach((b, k) => { const now = b.quaternion.clone().multiply(was[k].clone().invert()); if (i > 1) jump = Math.max(jump, now.angleTo(step[k]) * DEG); step[k].copy(now); was[k].copy(b.quaternion); most = Math.max(most, swing(b, rig.chains.flatMap(c => c.joints)[k].restLocal)); });
    }
    assert.ok(most > 8 && most < 76, `${scene}: ${most.toFixed(1)}`);
    assert.ok(jump < (scene === 'drag' ? 13 : 8) * 60 / fps, `${scene}: a jump of ${jump.toFixed(1)} degrees`);
  }
  her.figure.dispose();
});
