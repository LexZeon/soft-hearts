// Finger ownership in the arm reach (docs/claude/2026-12-20-finger-ownership.md; shared/foundation/hand-ownership.ts): a finger name finds only a
// bone of its own hand. DeepSeek c607 #6 (an unclear finger name gives the same reason whichever finger carries it) and Codex T-1797 (a helper
// under her chest with a finger's name was turned by the small wave), T-1801 (the hand's other fingers keep waving), T-1803 (fingers resting
// straight: the V and the rock-paper-scissors fist turned the helper), on the bundled models with bones renamed at test time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Float32BufferAttribute, Quaternion, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute, Vector3, type Bone as B } from 'three';
import { ArmReach, type HandShapeTable, type HandTarget } from '../src/unbound/arm-reach';
import { boneByNames, fingerJointAmbiguous } from '../shared/foundation/bone-lookup';
import { HandOwnership } from '../shared/foundation/hand-ownership';
import { boneNamed, helperNamed, helperOrders, loadModel, snapshot, turnedDeg, type ModelName } from './helpers/finger-owner-rigs';

// ---- DeepSeek c607 #6, ported: the reason does not depend on which finger carries the unclear name ----------------------------------------
function unclearReason(finger: 'index' | 'middle' | 'ring' | 'little', halfWidthMiddle: boolean): string | undefined {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const b = new Bone(); b.name = name; b.position.set(x, y, z); (parent ?? mesh).add(b); bones.push(b); return b;
  };
  const chest = add(null, '上半身', 0, 7); add(chest, '頭', 0, 3); // ui-zh-ok: MMD bone names
  const jp = { index: '人指', middle: '中指', ring: '薬指', little: '小指' } as const; // ui-zh-ok: MMD bone names
  const en = { index: 'Index', middle: 'Middle', ring: 'Ring', little: 'Little' } as const;
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok: MMD bone names
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1), elbow = add(upper, `${prefix}ひじ`, s * 2.5, -0.6), wrist = add(elbow, `${prefix}手首`, s * 2.1, -0.5); // ui-zh-ok
    for (const key of ['index', 'middle', 'ring', 'little'] as const) {
      const z = key === 'index' ? 0.22 : key === 'little' ? -0.22 : 0;
      if (s < 0 && key === finger) { add(wrist, `Right${en[key]}1`, s * 0.65, 0, z); add(wrist, `${en[key]}1_R`, s * 0.65, 0, z); continue; }
      add(wrist, `${prefix}${jp[key]}${s < 0 && key === 'middle' && halfWidthMiddle ? '1' : '１'}`, s * 0.65, 0, z);
    }
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  try {
    const reach = new ArmReach(mesh);
    reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0.5 } });
    reach.advance(1 / 30);
    return reach.receipts.get('right')?.reason;
  } finally { geometry.dispose(); }
}

test('c607 #6: a finger name two bones of the hand could be reads as finger-names-unclear on every finger, with or without a second fault', () => {
  for (const half of [true, false]) for (const finger of ['index', 'middle', 'ring', 'little'] as const)
    assert.equal(unclearReason(finger, half), 'finger-names-unclear', `${finger}${half ? ' with the half-width middle' : ''}`);
});

// ---- the lookup itself ---------------------------------------------------------------------------------------------------------------
test('the lookup: a finger name finds only a bone of its own hand; none on that side means no hand', () => {
  const wrist = { name: '右手首', parent: null }, chest = { name: '上半身', parent: null }; // ui-zh-ok: MMD bone names
  const real = { name: 'RightRing1', parent: wrist }, helper = { name: '右薬指１', parent: chest }; // ui-zh-ok
  const bones = [chest, helper, wrist, real];
  assert.equal(boneByNames(bones, ['右薬指１']), real, 'the helper has the exact name, but it is not in the hand'); // ui-zh-ok
  assert.equal(new HandOwnership(bones).finger('右薬指１').stray, false, 'found in the hand: not stray'); // ui-zh-ok
  assert.equal(boneByNames([chest, helper], ['右薬指１']), null, 'no right wrist: no right hand, no right finger'); // ui-zh-ok
  const twin = { name: '右薬指１', parent: real }; // ui-zh-ok: a second bone of that name inside the hand
  const inHand = [chest, wrist, { ...real, name: '右薬指１' }, twin];
  assert.equal(boneByNames(inHand, ['右薬指１']), null, 'two of the hand\'s bones with the name: neither'); // ui-zh-ok
  assert.equal(fingerJointAmbiguous(inHand, '右薬指１'), true); // ui-zh-ok
  assert.equal(boneByNames(bones, ['右腕', '上半身']), chest, 'other names are looked up as before'); // ui-zh-ok
});

// ---- the bundled models with a helper of a finger's name -----------------------------------------------------------------------------
const RING = '右薬指１'; // ui-zh-ok: MMD bone name
const FIST: HandShapeTable = { thumb: [[18, -28], [35, 0], [45, 0]], fingers: [[[80, 0], [95, 0], [65, 0]], [[80, 0], [95, 0], [65, 0]], [[80, 0], [95, 0], [65, 0]], [[80, 0], [95, 0], [65, 0]]] };
const AIM = { upper: { x: 0, y: -1, z: 0 }, fore: { x: 0, y: 0, z: 1 }, hand: { x: 0, y: 0, z: 1 }, palm: { x: 0, y: -1, z: 0 } };

/** Runs one right-hand request for `frames` (30 Hz), with `bend` (deg about local z) laid on `bent` every frame first (Codex T-1797's pre-bend). */
function run(mesh: SkinnedMesh, target: HandTarget, bent: readonly B[], bend = 0, frames = 40) {
  const reset = snapshot(mesh), reach = new ArmReach(mesh), written = new Set<B>(), base = new Map<B, Quaternion>();
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), bend * Math.PI / 180);
  try {
    for (let f = 0; f < frames; f++) {
      reset();
      for (const bone of bent) { bone.quaternion.multiply(turn); base.set(bone, bone.quaternion.clone()); }
      mesh.updateMatrixWorld(true);
      reach.set({ left: null, right: target });
      reach.advance(1 / 30);
      reach.apply(bone => written.add(bone));
    }
    const turned = new Map(bent.map(bone => [bone, turnedDeg(bone, base.get(bone) ?? new Quaternion())]));
    return { written, turned, receipt: reach.receipts.get('right'), reach };
  } finally { reset(); }
}

for (const model of ['gene', 'mumi', 'one'] as ModelName[]) for (const order of helperOrders(model)) {
  test(`T-1797/T-1801 ${model}, helper ${order} the finger: the wave straightens the real ring root, never the helper; every finger of the hand still moves`, async () => {
    const { mesh, close } = await loadModel(model);
    try {
      const real = boneNamed(mesh, RING), helper = helperNamed(mesh, model, order, RING);
      const { written, turned, receipt } = run(mesh, { pose: 'wave-small', weight: 1, wave: 0.5 }, [real, helper], 20);
      assert.equal(receipt?.state, 'wrote', 'the hand waves');
      assert.ok(written.has(real) && !written.has(helper), 'the real finger is written, the helper never');
      assert.ok(turned.get(real)! > 0.5, `the real ring root straightens (${turned.get(real)!.toFixed(3)}°)`);
      assert.ok(turned.get(helper)! < 1e-4, 'the helper stays as it was (angleTo rounds to ~2e-6°)');
      const wrist = boneNamed(mesh, '右手首'); // ui-zh-ok: MMD bone name
      const fingers = wrist.children.filter(c => /^右(人指|中指|薬指|小指)１$/.test(c.name)); // ui-zh-ok: MMD bone names
      assert.equal(fingers.length, 4);
      for (const f of fingers) assert.ok(written.has(f as B), `${f.name} is written`);
    } finally { close(); }
  });
}

test('T-1803 gene: fingers resting straight, the V, the rock-paper-scissors fist and the cheek turn the real ring joint (root or second), never the helper', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    for (const joint of [RING, '右薬指２']) for (const order of helperOrders('gene')) { // ui-zh-ok: MMD bone name
      const real = boneNamed(mesh, joint), helper = helperNamed(mesh, 'gene', order, joint);
      for (const target of [{ pose: 'vsign', weight: 1, wave: 0 }, { pose: 'aim', weight: 1, wave: 0, aim: AIM, fingers: FIST }, { pose: 'cheek', weight: 1, wave: 0 }] as HandTarget[]) {
        const { turned, written, receipt } = run(mesh, target, [real, helper], 0, 60);
        const tag = `${joint} ${target.pose} ${order}`;
        assert.equal(receipt?.state, 'wrote', tag);
        assert.ok(turned.get(real)! > (target.pose === 'cheek' ? 0.5 : 30), `${tag}: the real joint turns (${turned.get(real)!.toFixed(2)}°)`);
        assert.ok(!written.has(helper) && turned.get(helper)! < 1e-4, `${tag}: the helper is not turned`);
      }
      helper.name = order === 'before' ? '右肩連' : '前クローク1End'; // ui-zh-ok: put the name back for the other order
    }
  } finally { close(); }
});

test('T-1797: an index root that only shares its name with a helper is the hand\'s own root (it was refused as a nonstandard chain)', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const helper = helperNamed(mesh, 'gene', 'before', '右人指１'); // ui-zh-ok: MMD bone name
    const real = boneNamed(mesh, '右薬指２').parent!; // ui-zh-ok: the ring root, a sibling of the real index root
    assert.ok(real);
    const { written, receipt } = run(mesh, { pose: 'wave-small', weight: 1, wave: 0.5 }, []);
    assert.equal(receipt?.state, 'wrote');
    assert.ok(!written.has(helper));
    assert.ok([...written].some(b => b.name === '右人指１' && b !== helper), 'the real index root is written'); // ui-zh-ok
  } finally { close(); }
});

test('T-1797: the real finger named only by an English alias, the standard name on a helper: the alias in the hand is the finger', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, RING); real.name = 'RightRing1';
    const helper = helperNamed(mesh, 'gene', 'before', RING);
    const { written, turned } = run(mesh, { pose: 'wave-small', weight: 1, wave: 0.5 }, [real, helper], 20);
    assert.ok(written.has(real) && !written.has(helper));
    assert.ok(turned.get(real)! > 0.5 && turned.get(helper)! < 1e-4);
  } finally { close(); }
});

test('c599: a helper outside the hand whose name reads as a finger joint no longer makes the hand\'s own alias-named finger unclear', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    const real = boneNamed(mesh, '右中指１'); real.name = 'RightMiddle1'; // ui-zh-ok: MMD bone name
    helperNamed(mesh, 'gene', 'before', 'Middle1_R');
    const reach = new ArmReach(mesh);
    assert.equal(reach.can('right', 'wave-small'), true, 'the right hand is not left alone');
    assert.equal(reach.can('right', 'vsign'), true);
  } finally { close(); }
});

test('two bones of the hand with one finger name: the hand is left alone with finger-names-unclear (it used to depend on their order)', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    boneNamed(mesh, '右薬指２').name = RING; // ui-zh-ok: the ring's second joint, under the root, takes the root's name
    const { written, receipt } = run(mesh, { pose: 'wave-small', weight: 1, wave: 0.5 }, [], 0, 4);
    assert.equal(receipt?.state, 'missing');
    assert.equal(receipt?.reason, 'finger-names-unclear');
    assert.equal(written.size, 0);
  } finally { close(); }
});

test('T-1801: a helper outside the hand named as a thumb\'s third joint is not the thumb\'s end (the hand is measured from its own bones)', async () => {
  const { mesh, close } = await loadModel('gene');
  try {
    boneNamed(mesh, '右親指先').name = 'thumb_end_unread'; // ui-zh-ok: MMD bone name; no tip bone, so the thumb ends at its last joint
    const helper = helperNamed(mesh, 'gene', 'before', '右親指３'); // ui-zh-ok: MMD bone name
    const reach = new ArmReach(mesh);
    const right = (reach as unknown as { sides: { s: number; tips: B[]; shapeJoints: { bone: B }[] }[] }).sides.find(side => side.s === -1)!;
    assert.ok(right, 'the right hand is built');
    assert.ok(!right.tips.includes(helper), 'the helper is not one of the hand\'s ends');
    assert.ok(right.tips.includes(boneNamed(mesh, '右親指２')), 'the thumb ends at its own last joint'); // ui-zh-ok: MMD bone name
    assert.ok(!right.shapeJoints.some(joint => joint.bone === helper));
  } finally { close(); }
});
