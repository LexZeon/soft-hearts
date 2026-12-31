// DeepSeek c601 #5 (docs/claude/2026-12-19-deepseek-c601-fixes.md): measureHead read the mouth from her skin (the head's large connected
// pieces) but the cheek band, and the chin the mouth and cheek heights come from, from every head-carried vertex. A small piece bound to the
// head (a charm, a pin, a ribbon end: its own disconnected piece, which skinMask leaves out of her face) in front of her cheek became the
// cheek anchor, 118.4 mm from the centre of a 90 mm head; one under her chin became her chin. Both now read her skin; Gene, Mumi and the
// synthetic rigs measure exactly as before (the record).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Float32BufferAttribute, Matrix4, Uint32BufferAttribute, Vector3, type SkinnedMesh, type Bone } from 'three';
import { mouthRig } from './helpers/mouth-cover-rig';
import { measureHead } from '../src/unbound/arm-reach-head';
import { MMD_UNIT_M } from '../shared/unbound/world';

const MM = 0.001 / MMD_UNIT_M; // model units per millimetre
const R = 90;

/** A small square piece (4 vertices, 2 triangles, ±2 mm) bound to the head at `local` (head rest frame, model units). */
function addPiece(mesh: SkinnedMesh, head: Bone, local: Vector3): void {
  const headIndex = mesh.skeleton.bones.indexOf(head), geo = mesh.geometry;
  const pos = Array.from(geo.getAttribute('position').array as ArrayLike<number>), nor = Array.from(geo.getAttribute('normal').array as ArrayLike<number>);
  const ids = Array.from(geo.getAttribute('skinIndex').array as ArrayLike<number>), wts = Array.from(geo.getAttribute('skinWeight').array as ArrayLike<number>);
  const idx = Array.from(geo.getIndex()!.array as ArrayLike<number>), base = pos.length / 3;
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const world = head.localToWorld(new Vector3(local.x + dx * 2 * MM, local.y + dy * 2 * MM, local.z));
    pos.push(world.x, world.y, world.z); nor.push(0, 0, 1); ids.push(headIndex, 0, 0, 0); wts.push(1, 0, 0, 0);
  }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geo.setAttribute('skinIndex', new Float32BufferAttribute(ids, 4)); geo.setAttribute('skinWeight', new Float32BufferAttribute(wts, 4));
  geo.setIndex(new Uint32BufferAttribute(idx, 1)); geo.computeBoundingBox();
}

function rigWithHeights() {
  const rig = mouthRig({ R, eye: 34, shoulder: 176, digit: 1 });
  const { mesh, bone, centerLocal } = rig, head = bone.head, headIndex = mesh.skeleton.bones.indexOf(head);
  mesh.updateMatrixWorld(true);
  const toHead = (v: Vector3) => v.clone().applyMatrix4(new Matrix4().copy(mesh.skeleton.boneInverses[headIndex]));
  const eyeY = (toHead(bone.eye1.getWorldPosition(new Vector3())).y + toHead(bone['eye-1'].getWorldPosition(new Vector3())).y) / 2;
  const mouthY = (centerLocal.y - R * MM) + (eyeY - (centerLocal.y - R * MM)) * 0.33;
  return { mesh, head, centerLocal, cheekY: mouthY + (eyeY - mouthY) * 0.25 };
}
const fromCentre = (p: Vector3, c: Vector3) => Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) / MM;

test('a small accessory in front of the cheek is not the cheek anchor (skin only)', () => {
  const { mesh, head, centerLocal, cheekY } = rigWithHeights(), plain = measureHead(mesh, head)!;
  // At cheek height, 8 cm out and 7.5 cm forward of the head's middle: far outside the 90 mm head, in front of the eye pivots.
  addPiece(mesh, head, new Vector3(80 * MM, cheekY, centerLocal.z + 75 * MM));
  const shape = measureHead(mesh, head)!, cheek = shape.cheek.left, dist = fromCentre(cheek, centerLocal);
  assert.ok(dist <= R * 1.02, `cheek anchor is outside the head skin: ${dist.toFixed(1)} mm from the centre (head radius ${R} mm), at (${(cheek.x / MM).toFixed(1)}, ${(cheek.y / MM).toFixed(1)}, ${(cheek.z / MM).toFixed(1)}) mm`);
  assert.deepEqual(shape.cheek.left.toArray(), plain.cheek.left.toArray(), 'the cheek is where it is without the piece');
  assert.deepEqual(shape.cheek.right.toArray(), plain.cheek.right.toArray());
});

test('a small accessory under the chin (a ribbon end bound to the head) is not her chin, so the mouth and cheek heights stay hers', () => {
  const { mesh, head, centerLocal } = rigWithHeights(), plain = measureHead(mesh, head)!;
  addPiece(mesh, head, new Vector3(0, centerLocal.y - R * MM - 25 * MM, centerLocal.z + 40 * MM));
  const shape = measureHead(mesh, head)!;
  assert.ok(fromCentre(shape.chin, centerLocal) <= R * 1.02, `chin ${fromCentre(shape.chin, centerLocal).toFixed(1)} mm from the centre`);
  assert.deepEqual(shape.chin.toArray(), plain.chin.toArray());
  assert.deepEqual(shape.mouth.toArray(), plain.mouth.toArray());
  assert.deepEqual(shape.cheek.left.toArray(), plain.cheek.left.toArray());
});
