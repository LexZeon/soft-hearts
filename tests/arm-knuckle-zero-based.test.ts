// DeepSeek c598 #6 (docs/claude/2026-12-15-arm-release-receipt.md): a model that numbers a finger from 0 (右中指０ on the wrist, 右中指１, 右中指２).
// The arm reach looked the knuckle up as "joint 1" by name and got the second joint: the palm was measured 0.35 units too far and the small
// wave's palm missed its goal by 15.4 mm. Now the finger starts at the bone on the wrist (arm-finger-roots.ts); a numbering it cannot read leaves
// the side alone, as 中指1 does; MMD numbering and a palm bone between the wrist and the fingers are as before. Real ArmReach, synthetic bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Quaternion, Skeleton, Vector3, type SkinnedMesh } from 'three';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';
import { fingerNumbering } from '../src/unbound/arm-finger-roots';
import { MMD_UNIT_M } from '../shared/unbound/world';

/** The right `finger` renumbered from 0: its root becomes ０ and two joints are added under it (１ the middle, ２ the last). */
function zeroBased(finger: '中指' | '人指' | '小指'): SkinnedMesh {
  const mesh = armBody(), bones = mesh.skeleton.bones.slice();
  const root = boneOf(mesh, `右${finger}１`); // ui-zh-ok: MMD bone names
  root.name = `右${finger}０`; // ui-zh-ok: MMD bone names
  let parent: Bone = root;
  for (const digit of ['１', '２']) {
    const child = new Bone(); child.name = `右${finger}${digit}`; child.position.x = digit === '１' ? -0.35 : -0.3; // ui-zh-ok: MMD bone names
    parent.add(child); bones.push(child); parent = child;
  }
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  return mesh;
}
/** The small wave's palm against its goal (m), after the springs settle. */
function palmMiss(mesh: SkinnedMesh, root: string): number {
  const reach = new ArmReach(mesh);
  assert.equal(reach.can('right', 'wave-small'), true, 'the side is driven');
  const world = (name: string) => boneOf(mesh, name).getWorldPosition(new Vector3()).multiplyScalar(MMD_UNIT_M);
  const goal = world('右腕').add(new Vector3(0.02, -0.06, 0.2)); // ui-zh-ok: MMD bone name
  reach.set({ left: null, right: { pose: 'wave-small', wave: 0, weight: 1 } });
  for (let i = 0; i < 300; i++) reach.advance(1 / 60);
  reach.apply(() => {});
  const pad = new Vector3(0, -0.01, 0).applyQuaternion(boneOf(mesh, '右手首').getWorldQuaternion(new Quaternion())); // ui-zh-ok: MMD bone name
  return world('右手首').lerp(world(root), 0.55).add(pad).distanceTo(goal); // ui-zh-ok: MMD bone name
}

test('a middle finger numbered from 0: the palm is measured to the bone on the wrist (the small wave lands)', () => {
  const miss = palmMiss(zeroBased('中指'), '右中指０'); // ui-zh-ok: MMD bone name
  assert.ok(miss < 0.001, `palm ${(miss * 1000).toFixed(1)} mm off its goal: the second joint was taken for the knuckle`);
});

test('MMD numbering keeps its palm exactly; an index or little finger numbered from 0 is read the same way', () => {
  assert.ok(palmMiss(armBody(), '右中指１') < 0.001); // ui-zh-ok: MMD bone name
  for (const finger of ['人指', '小指'] as const) { // ui-zh-ok: MMD bone names
    const mesh = zeroBased(finger), reach = new ArmReach(mesh);
    assert.equal(reach.can('right', 'wave-small'), true, `${finger} from 0: the side is driven`);
  }
});

test('the numbering rule: on the wrist as before; from 0 when only its joint 0 is between; unreadable leaves the side alone; a palm bone changes nothing', () => {
  const b = (name: string, parent: Bone | null) => ({ name, parent }) as unknown as Bone;
  const wrist = b('右手首', null); // ui-zh-ok: MMD bone names
  const one = b('右中指１', wrist); // ui-zh-ok: MMD bone names
  assert.deepEqual(fingerNumbering([wrist, one], wrist, one), { root: one, digits: ['１', '２', '３'] });
  const zero = b('右中指０', wrist), second = b('右中指１', zero); // ui-zh-ok: MMD bone names
  assert.deepEqual(fingerNumbering([wrist, zero, second], wrist, second), { root: zero, digits: ['０', '１', '２'] });
  const odd = b('右中指２', wrist), under = b('右中指１', odd); // ui-zh-ok: MMD bone names
  assert.equal(fingerNumbering([wrist, odd, under], wrist, under), null, 'a joint 2 above joint 1: unreadable');
  const palm = b('右手のひら', wrist), onPalm = b('右中指１', palm); // ui-zh-ok: MMD bone names
  assert.deepEqual(fingerNumbering([wrist, palm, onPalm], wrist, onPalm), { root: onPalm, digits: ['１', '２', '３'] });
  assert.deepEqual(fingerNumbering([wrist], wrist, null), { root: null, digits: ['１', '２', '３'] });
  // In the reach: the unreadable numbering leaves the right side alone (as 中指1 does); the left side still waves.
  const mesh = armBody(), bones = mesh.skeleton.bones.slice(), root = boneOf(mesh, '右中指１'); // ui-zh-ok: MMD bone name
  root.name = '右中指２'; // ui-zh-ok: MMD bone name
  const child = new Bone(); child.name = '右中指１'; child.position.x = -0.35; root.add(child); bones.push(child); // ui-zh-ok: MMD bone name
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton(bones));
  const reach = new ArmReach(mesh);
  assert.equal(reach.can('right', 'wave-small'), false);
  assert.equal(reach.can('left', 'wave-small'), true);
});
