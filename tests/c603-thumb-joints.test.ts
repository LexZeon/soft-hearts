// DeepSeek c603 #4 (docs/claude/2026-12-20-deepseek-c603-fixes.md "head, mouth, thumb"), with Codex T-1556 / T-1559 (the bridge, read only):
// c601 #6 found a thumb's last joint among every digit it may be written with (THUMB_DIGITS_ANY), but the hand shapes still read the fixed
// digits 0, 1, 2. A thumb numbered 1, 2, 3 never posed its highest joint and took the rows one off (1 → row 1, 2 → row 2); a thumb with only
// joint 3 was not posed at all. The hand shapes now pose the thumb's own joints, lowest number first, the rows counted from its first joint
// (a missing middle joint still keeps its row: T-1106); a thumb numbered 0..2 (every bundled model) is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Quaternion, Skeleton, SphereGeometry, type SkinnedMesh } from 'three';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';
import { substeps } from '../src/unbound/dynamics';

type Joint = { bone: Bone; finger: number; joint: number };
type Inside = { sides: { s: number; shapeJoints: Joint[]; tips: Bone[] }[] };

/** The synthetic body with a right thumb of these names (each under the one before, on the wrist). */
function withThumb(names: string[]): { mesh: SkinnedMesh; thumb: Bone[] } {
  const mesh = armBody();
  let parent: Bone = boneOf(mesh, '右手首');
  const thumb: Bone[] = [];
  for (const [i, name] of names.entries()) {
    const b = new Bone(); b.name = name; b.position.set(-0.2 - 0.15 * i, 0, -0.25);
    parent.add(b); parent = b; thumb.push(b);
  }
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton([...mesh.skeleton.bones, ...thumb]));
  return { mesh, thumb };
}
function rightSide(mesh: SkinnedMesh) {
  const side = (new ArmReach(mesh) as unknown as Inside).sides.find(s => s.s === -1);
  assert.ok(side, 'the right arm is built');
  return side!;
}
/** The thumb's hand-shape joints: [bone name, row]. */
const thumbRows = (names: string[]) => rightSide(withThumb(names).mesh).shapeJoints.filter(j => j.finger === 0).map(j => [j.bone.name, j.joint]);

// ui-zh-ok: MMD bone names inside a model, not interface text
test('a thumb numbered 1,2,3 has all three joints posed by hand shapes, in rows 0,1,2', () => {
  assert.deepEqual(thumbRows(['右親指１', '右親指２', '右親指３']), [['右親指１', 0], ['右親指２', 1], ['右親指３', 2]]);
});

test('a thumb with only one joint named 3 is still posed by hand shapes, from the first row', () => {
  assert.deepEqual(thumbRows(['右親指３']), [['右親指３', 0]]);
});

test('half-width digits and English names are the same thumb as full-width ones', () => {
  assert.deepEqual(thumbRows(['右親指1', '右親指2', '右親指3']), [['右親指1', 0], ['右親指2', 1], ['右親指3', 2]]);
  assert.deepEqual(thumbRows(['RightThumb1', 'RightThumb2', 'RightThumb3']), [['RightThumb1', 0], ['RightThumb2', 1], ['RightThumb3', 2]]);
  // The clearance tip (c601 #6) reads the same joints: the highest one.
  assert.deepEqual(rightSide(withThumb(['RightThumb1', 'RightThumb2', 'RightThumb3']).mesh).tips.filter(b => /Thumb/.test(b.name)).map(b => b.name), ['RightThumb3']);
});

test('a thumb numbered 0..2 keeps its rows; the old standard 1,2 starts at row 0; a missing middle joint keeps its row (T-1106)', () => {
  assert.deepEqual(thumbRows(['右親指０', '右親指１', '右親指２']), [['右親指０', 0], ['右親指１', 1], ['右親指２', 2]]);
  assert.deepEqual(thumbRows(['右親指１', '右親指２']), [['右親指１', 0], ['右親指２', 1]]);
  assert.deepEqual(thumbRows(['右親指０', '右親指２']), [['右親指０', 0], ['右親指２', 2]]);
  assert.deepEqual(thumbRows(['右親指１', '右親指３']), [['右親指１', 0], ['右親指３', 2]]);
  // Four numbered joints and no tip bone: the hand shape has three rows; the fourth (the end) is left to the motion, as before.
  assert.deepEqual(thumbRows(['右親指０', '右親指１', '右親指２', '右親指３']), [['右親指０', 0], ['右親指１', 1], ['右親指２', 2]]);
});

test('a V sign poses a thumb numbered 1,2,3 exactly as the same thumb numbered 0,1,2 (real ArmReach, 60 fps)', () => {
  const posed = (names: string[]) => {
    const { mesh, thumb } = withThumb(names);
    const head = mesh.skeleton.bones.indexOf(boneOf(mesh, '頭')), g = new SphereGeometry(0.95, 16, 12).translate(0, 15, 0);
    const n = g.getAttribute('position').count;
    g.setAttribute('skinIndex', new Float32BufferAttribute(Array(n).fill(head), 1));
    g.setAttribute('skinWeight', new Float32BufferAttribute(Array(n).fill(1), 1));
    mesh.geometry.dispose(); mesh.geometry = g;
    const reach = new ArmReach(mesh);
    reach.set({ left: null, right: { pose: 'vsign', weight: 1, wave: 0 } });
    const { count, h } = substeps(1 / 60);
    for (let i = 0; i < count * 150; i++) reach.advance(h);
    reach.apply(() => {});
    assert.ok(reach.raised > 0.9, `the hand is up (${reach.raised})`);
    return thumb.map(b => b.quaternion.angleTo(new Quaternion()) * 180 / Math.PI);
  };
  const standard = posed(['右親指０', '右親指１', '右親指２']), shifted = posed(['右親指１', '右親指２', '右親指３']);
  assert.ok(standard.every(a => a > 5), `the standard thumb is shaped: ${standard.map(a => a.toFixed(2))}`);
  for (const [k, a] of shifted.entries()) assert.ok(Math.abs(a - standard[k]) < 1e-6, `joint ${k}: ${a.toFixed(4)} vs ${standard[k].toFixed(4)} deg`);
});
