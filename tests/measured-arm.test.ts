import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach, type HandTarget } from '../src/unbound/arm-reach';
import { BufferGeometry } from 'three';
type Variant = 'no-middle' | 'middle-on-chest' | 'whole' | 'twin-wrist' | 'wrist-on-chest' | 'both-bad' | 'left-only' | 'twists';

function skeleton(variant: Variant) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh<BufferGeometry>(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7);
  add(chest, '頭', 0, 3);
  const twin = variant === 'twin-wrist' ? add(chest, '右手首', 0, -2) : null; // listed before her real right wrist
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    if (s < 0 && variant === 'left-only') continue;
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1);
    const upperTwist = variant === 'twists' ? add(upper, `${prefix}腕捩`, s * 1.2, -0.3) : upper;
    const elbow = add(upperTwist, `${prefix}ひじ`, variant === 'twists' ? s * 1.3 : s * 2.5, variant === 'twists' ? -0.3 : -0.6);
    const foreTwist = variant === 'twists' ? add(elbow, `${prefix}手捩`, s * 1, -0.25) : elbow;
    const offChest = (variant === 'wrist-on-chest' && s < 0) || variant === 'both-bad';
    const wrist = add(offChest ? chest : foreTwist, `${prefix}手首`, variant === 'twists' ? s * 1.1 : s * 2.1, variant === 'twists' ? -0.25 : -0.5);
    add(wrist, `${prefix}人指１`, s * 0.65, 0, 0.22);
    const middle = add(variant === 'middle-on-chest' ? chest : wrist, variant === 'no-middle' ? 'absent' : `${prefix}中指１`, s * 0.65, 0);
    add(middle, `${prefix}中指２`, s * 0.35, 0);
    add(wrist, `${prefix}小指１`, s * 0.65, 0, -0.22);
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, bones };
}

const aim = { upper: { x: -1, y: -1, z: 1 }, fore: { x: 0, y: 1, z: 1 }, hand: { x: 0, y: 1, z: 0 }, palm: { x: 0, y: 0, z: 1 } };
const joint = [[0, 0], [0, 0], [0, 0]] as const;
const rps: HandTarget = { pose: 'aim', rps: true, weight: 1, wave: 0, aim, fingers: { thumb: joint, fingers: [joint, joint, joint, joint] } };
function sample(variant: Variant, target: HandTarget, enabled = true, missing = false) {
  const { mesh } = skeleton(variant), source = skeleton('whole');
  mesh.geometry = new BufferGeometry(); mesh.add(source.mesh);
  const data = { meshes: [source.mesh], bone: () => missing ? null : source.bones[1] };
  const reach = new ArmReach(mesh, enabled ? data : undefined), writes = new Set<string>();
  reach.set({ left: null, right: target });
  for (let i = 0; i < 120; i++) reach.advance(1 / 120);
  reach.apply(b => writes.add(b.name));
  assert.equal(reach.available, false);
  return { wrist: writes.has('右手首'), clearance: reach.clearance() };
}
const wave: HandTarget = { pose: 'wave-big', weight: 1, wave: 0 };
const give: HandTarget = { pose: 'aim', weight: 1, wave: 0, aim, fingers: undefined };
test('the rock-paper-scissors hand needs a head measured from the model, and a valid arm chain', () => {
  const target = rps;
  {
    assert.equal(sample('whole', target, false).wrist, false);
    assert.equal(sample('whole', target, true, true).wrist, false);
    for (const v of ['twin-wrist', 'wrist-on-chest', 'left-only', 'both-bad', 'no-middle', 'middle-on-chest'] as const) assert.equal(sample(v, target).wrist, false);
    assert.equal(sample('whole', target).wrist, true);
    assert.ok(Number.isFinite(sample('twists', target).clearance));
  }
});
test('a wave still needs only the bones, with or without a measured head', () => {
  assert.equal(sample('whole', wave, false).wrist, true);
  assert.equal(sample('whole', wave, true).wrist, true);
  for (const v of ['twin-wrist', 'wrist-on-chest', 'left-only', 'both-bad'] as const) assert.equal(sample(v, wave).wrist, false);
});
test('an offered hand (the give aim, tagged and with no finger shape) borrows the measured head, with a valid arm chain (Codex T-756/C524)', () => {
  const offer: HandTarget = { ...give, offer: true };
  assert.equal(sample('whole', give).wrist, false); // untagged
  assert.equal(sample('whole', offer, false).wrist, false);
  assert.equal(sample('whole', offer, true, true).wrist, false);
  for (const v of ['twin-wrist', 'wrist-on-chest', 'left-only', 'both-bad', 'no-middle', 'middle-on-chest'] as const) assert.equal(sample(v, offer).wrist, false);
  assert.equal(sample('whole', offer).wrist, true);
  assert.ok(Number.isFinite(sample('twists', offer).clearance));
});
test('the high five\'s raised palm (tagged, with or without a finger shape) borrows the measured head, with a valid arm chain (Codex T-820)', () => {
  for (const palm of [{ ...give, highFive: true as const }, { ...give, highFive: true as const, fingers: rps.fingers }]) {
    assert.equal(sample('whole', palm, false).wrist, false);
    assert.equal(sample('whole', palm, true, true).wrist, false);
    for (const v of ['twin-wrist', 'wrist-on-chest', 'left-only', 'both-bad', 'no-middle', 'middle-on-chest'] as const) assert.equal(sample(v, palm).wrist, false);
    assert.equal(sample('whole', palm).wrist, true);
  }
  for (const mixed of [{ ...give, highFive: true as const, offer: true as const }, { ...rps, highFive: true as const }, { ...give, highFive: true as const, aim: undefined }])
    assert.equal(sample('whole', mixed).wrist, false);
});
test('the hand held out to hold yours and the curled little finger (each tagged, with or without a finger shape) borrow the measured head (2026-12-14)', () => {
  for (const mark of ['hold', 'pinky'] as const) {
    for (const hand of [{ ...give, [mark]: true as const }, { ...give, [mark]: true as const, fingers: rps.fingers }]) {
      assert.equal(sample('whole', hand, false).wrist, false, mark);
      assert.equal(sample('whole', hand, true, true).wrist, false, mark);
      for (const v of ['twin-wrist', 'wrist-on-chest', 'left-only', 'both-bad', 'no-middle', 'middle-on-chest'] as const) assert.equal(sample(v, hand).wrist, false, `${mark} ${v}`);
      assert.equal(sample('whole', hand).wrist, true, mark);
    }
    // One mark per aim: with another game's mark, or without an arm, it is not carried.
    for (const mixed of [{ ...give, [mark]: true as const, highFive: true as const }, { ...rps, [mark]: true as const }, { ...give, [mark]: true as const, offer: true as const },
      { ...give, [mark]: true as const, aim: undefined }])
      assert.equal(sample('whole', mixed).wrist, false, `${mark} mixed`);
  }
  assert.equal(sample('whole', { ...give, hold: true, pinky: true }).wrist, false, 'hold and pinky at once');
});
test('mixed, untagged, incomplete, and face goals cannot borrow the measurement', () => {
  const values: HandTarget[] = [{ ...rps, rps: undefined }, { ...rps, fingers: undefined }, { ...rps, offer: true },
    { ...give, fingers: rps.fingers }, { ...give, offer: true, fingers: rps.fingers }, { ...give, offer: true, rps: true },
    { ...wave, pose: 'chin' as HandTarget['pose'] }];
  for (const t of values) assert.equal(sample('whole', t).wrist, false);
});

test('disjoint head parts are measured together, one part listed twice is not enough', () => {
  const { mesh } = skeleton('whole'), source = skeleton('whole');
  mesh.geometry = new BufferGeometry(); mesh.add(source.mesh);
  const a = source.mesh, b = new SkinnedMesh(a.geometry.clone());
  b.bind(source.mesh.skeleton); mesh.add(b);
  for (const [k, part] of [a, b].entries()) {
    const w = part.geometry.getAttribute('skinWeight');
    for (let i = 0; i < w.count; i++) w.setX(i, i % 5 === k ? 1 : 0);
  }
  const moves = (meshes: SkinnedMesh[]) => {
    const reach = new ArmReach(mesh, { meshes, bone: () => source.bones[1] });
    reach.set({ left: null, right: rps });
    for (let i = 0; i < 120; i++) reach.advance(1 / 120);
    let moved = false;
    reach.apply(bone => { if (bone.name === '右手首') moved = true; });
    return moved;
  };
  assert.equal(moves([]), false);
  assert.equal(moves([a, a]), false);
  assert.equal(moves([b]), false);
  assert.equal(moves([a, b]), true);
});

test('the window stack tags a hand target only when the rock-paper-scissors aim is the only one on it', async () => {
  const { stack } = await import('../src/unbound/window-mode/window-games');
  const { Vector3 } = await import('three');
  const one = (extra: object) => ({ side: 'right' as const, weight: 1, upper: new Vector3(0, -1, 0), fore: new Vector3(0, -1, 0), hand: new Vector3(0, -1, 0), palm: new Vector3(0, 0, 1), fingers: null, ...extra });
  assert.equal(stack([one({ rps: true })])?.rps, true);
  assert.equal(stack([one({})])?.rps, undefined);
  assert.equal(stack([one({ rps: true }), one({})])?.rps, undefined);
  assert.equal(stack([one({ offer: true })])?.offer, true);
  assert.equal(stack([one({ offer: true }), one({ rps: true })])?.offer, undefined);
  assert.equal(stack([one({ highFive: true })])?.highFive, true);
  assert.equal(stack([one({ highFive: true }), one({ offer: true })])?.highFive, undefined);
  for (const mark of ['hold', 'pinky'] as const) {
    assert.equal(stack([one({ [mark]: true })])?.[mark], true, mark);
    assert.equal(stack([one({ [mark]: true }), one({ rps: true })])?.[mark], undefined, mark);
  }
});
