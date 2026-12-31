// T-718 (Codex, 2026-12-13): the arm writers (src/unbound/arm-reach.ts ArmReach, src/initiative/give-performance.ts) found her arm
// by name and took the first bone with each name. On a skeleton with a second 右手首 under her chest (listed first), or a 右手首 that
// hangs off her chest instead of her elbow, they turned that bone. At f3ec50408 both failed here: the wave and the offer wrote the
// chest's twin ("duplicate ... not written": 'right' !== 'left'). Now an arm counts only when it is one arm
// (shared/foundation/bone-chain.ts): the side is left alone, and her offer goes with her other, whole arm.
// Synthetic skeletons only (no model of anyone's); the bones are built the way an MMD import has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach, type HandTarget } from '../src/unbound/arm-reach';
import { GivePerformance } from '../src/initiative/give-performance';
import { buildHandRig } from '../src/initiative/hand-rig';
import { buildRpsRig } from '../src/initiative/rps-performance';
import { limbChain, limbChainFault } from '../shared/foundation/bone-chain';

type Variant = 'whole' | 'twin-wrist' | 'wrist-on-chest' | 'both-bad' | 'left-only' | 'twists';

function skeleton(variant: Variant) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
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
    add(wrist, `${prefix}中指１`, s * 0.65, 0);
    add(wrist, `${prefix}小指１`, s * 0.65, 0, -0.22);
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, bones, twin, dispose: () => geometry.dispose() };
}

/** A right-hand wave, or her offer (two seconds of the give performance handed to the arm reach); which bones turned. */
function exercise(variant: Variant, give: boolean) {
  const { mesh, bones, twin, dispose } = skeleton(variant);
  const reach = new ArmReach(mesh), performer = new GivePerformance(null);
  let side: 'left' | 'right' = 'right';
  let target: HandTarget = { pose: 'wave-big', weight: 1, wave: 0.7 };
  if (give) {
    performer.start({ id: 'g', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 });
    for (let i = 0; i < 120; i++) performer.frame(1 / 60, mesh);
    const aim = performer.armAim();
    if (aim) { side = aim.side; target = { pose: 'aim', weight: aim.weight, wave: 0, aim }; }
    else target = { pose: 'aim', weight: 0, wave: 0 };
  }
  reach.set({ left: side === 'left' ? target : null, right: side === 'right' ? target : null });
  for (let i = 0; i < 60; i++) reach.advance(1 / 60);
  const written = new Set<Bone>();
  reach.apply(bone => written.add(bone));
  const turned = bones.filter(b => b.quaternion.angleTo(mesh.quaternion) > 1e-5).map(b => (b === twin ? 'twin ' : '') + b.name);
  performer.dispose(); dispose();
  return { side, turned, twinWritten: !!twin && written.has(twin) };
}

test('T-718: a second 右手首 under her chest, or her right wrist hanging off her chest: nothing on the right is turned; her offer uses her left arm', () => {
  for (const variant of ['twin-wrist', 'wrist-on-chest'] as const) {
    const wave = exercise(variant, false), offer = exercise(variant, true);
    assert.deepEqual(wave.turned, [], `${variant}: the right-hand wave leaves her alone`);
    assert.equal(wave.twinWritten || offer.twinWritten, false, `${variant}: her chest's twin is never written`);
    assert.equal(offer.side, 'left', `${variant}: she offers with her whole arm`);
    assert.deepEqual(offer.turned, ['左腕', '左ひじ', '左手首'], `${variant}: only her left arm moves`);
  }
});

test('T-718: neither arm whole: her offer writes no arm at all', () => {
  assert.deepEqual(exercise('both-bad', true).turned, []);
});

test('T-718: whole arms (twist bones in between too) and a model with only a left arm move as before', () => {
  assert.deepEqual(exercise('whole', false).turned, ['右腕', '右ひじ', '右手首']);
  assert.deepEqual(exercise('whole', true), { side: 'right', turned: ['右腕', '右ひじ', '右手首'], twinWritten: false });
  assert.deepEqual(exercise('twists', true).side, 'right');
  assert.ok(exercise('twists', false).turned.includes('右手首'), 'twist bones between the joints are fine');
  assert.deepEqual(exercise('left-only', true), { side: 'left', turned: ['左腕', '左ひじ', '左手首'], twinWritten: false });
});

test('T-718: limbChain: unique names, each joint under the one before (any bones between), never a loop', () => {
  const bone = (name: string, parent: { name: string; parent: unknown } | null) => ({ name, parent }) as { name: string; parent: never };
  const chest = bone('上半身', null), upper = bone('腕', chest), twist = bone('腕捩', upper), elbow = bone('ひじ', twist), wrist = bone('手首', elbow);
  assert.equal(limbChain([chest, upper, twist, elbow, wrist], upper, elbow, wrist), true);
  assert.equal(limbChain([chest, upper, twist, elbow, wrist, bone('手首', chest)], upper, elbow, wrist), false, 'a twin name');
  assert.equal(limbChain([chest, upper, twist, elbow, wrist], upper, wrist, elbow), false, 'out of order');
  const a = bone('a', null), b = bone('b', a); (a as { parent: unknown }).parent = b;
  assert.equal(limbChain([a, b, chest], chest, a), false, 'a parent loop ends');
});

test('T-718: the hand rig (hold on her body, hand to the mouse) and the wave rig (the user waves at her) use the same chain check', () => {
  for (const variant of ['twin-wrist', 'wrist-on-chest'] as const) {
    const { mesh, bones, twin, dispose } = skeleton(variant);
    const named = (name: string) => bones.filter(b => b.name === name);
    const side = buildHandRig(mesh, { side: 'right' })!;
    assert.deepEqual([side.upper, side.elbow, side.wrist, side.twist], [null, null, null, null], `${variant}: a hold on the broken right side writes nothing`);
    const hand = buildHandRig(mesh)!, wave = buildRpsRig(mesh)!;
    for (const rig of [hand, wave]) {
      assert.equal(rig.side, 'left', `${variant}: the arm she can use is her left`);
      assert.deepEqual([rig.upper, rig.elbow, rig.wrist], [named('左腕')[0], named('左ひじ')[0], named('左手首')[0]]);
      assert.notEqual(rig.wrist, twin);
    }
    dispose();
  }
  const { mesh, dispose } = skeleton('both-bad');
  for (const rig of [buildHandRig(mesh)!, buildRpsRig(mesh)!]) assert.deepEqual([rig.upper, rig.elbow, rig.wrist], [null, null, null], 'neither arm whole: no arm');
  dispose();
  const whole = skeleton('whole');
  for (const rig of [buildHandRig(whole.mesh)!, buildRpsRig(whole.mesh)!]) assert.deepEqual([rig.side, rig.wrist?.name], ['right', '右手首']);
  whole.dispose();
});

// Finger ownership round 3, step 3 (docs/claude/2026-12-20-finger-ownership.md「第三轮」): the wrist is found by structure now, so a twin of its name
// under her chest is never taken for it; the side is still left alone (a motion track of that name cannot tell the two apart, and the capability
// card says 右手腕（有重名骨骼）), and the arm layer now says why in the card's terms: the names are unclear, not that the arm is out of order.
test('round 3: a twin of the wrist name under her chest: the side stays down and says unclear names; a wrist hung off her chest is still out of order', () => {
  for (const [variant, reason] of [['twin-wrist', 'finger-names-unclear'], ['wrist-on-chest', 'nonstandard-chain']] as const) {
    const { mesh, dispose } = skeleton(variant);
    const reach = new ArmReach(mesh);
    reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0.5 } });
    reach.advance(1 / 30);
    assert.equal(reach.receipts.get('right')?.reason, reason, variant);
    assert.equal(reach.can('left', 'wave-small'), true, `${variant}: the left hand waves`);
    dispose();
  }
  const bone = (name: string, parent: { name: string; parent: unknown } | null) => ({ name, parent }) as { name: string; parent: never };
  const chest = bone('上半身', null), upper = bone('腕', chest), elbow = bone('ひじ', upper), wrist = bone('手首', elbow), twin = bone('手首', chest); // ui-zh-ok
  assert.equal(limbChainFault([chest, upper, elbow, wrist, twin], upper, elbow, wrist), 'shared-name');
  assert.equal(limbChainFault([chest, upper, elbow, wrist], upper, wrist, elbow), 'out-of-order');
  assert.equal(limbChainFault([chest, upper, elbow, wrist], upper, elbow, wrist), null);
});
