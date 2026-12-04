/**
 * Where a part is now: model space at rest (parts/types.ts) → the world, carried by one bone as it is posed. Read only.
 *
 * A drawn vertex goes geometry space → bindMatrix → bone inverse → bone. `rest` and the geometry's own positions may differ by a fixed turn
 * or scale (a VRM 0.x is turned to face us, a VRM is in metres under a scaled root), so that map is fitted once per mesh from the two
 * arrays. All of it is measured from the model itself; nothing is stored.
 */
import { Matrix4, Vector3, type Bone } from 'three';
import type { PartMesh, PartSource } from './parts/types';
import type { HeadNow } from './tool';

/** Least squares: the affine map taking `from` points to `to` points (xyz triples); null when they do not span space or do not fit. */
export function fitAffine(from: ArrayLike<number>, to: ArrayLike<number>, count: number, tolerance = 1e-3): Matrix4 | null {
  const stride = Math.max(1, Math.floor(count / 2000));
  const n = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), r = [0, 1, 2].map(() => [0, 0, 0, 0]);
  // About the centre, so the numbers stay well scaled wherever the mesh is.
  const c = [0, 0, 0];
  let used = 0, size = 0;
  for (let i = 0; i < count; i += stride) { for (let k = 0; k < 3; k++) c[k] += from[i * 3 + k]; used++; }
  if (used < 4) return null;
  for (let k = 0; k < 3; k++) c[k] /= used;
  for (let i = 0; i < count; i += stride) {
    const p = [from[i * 3] - c[0], from[i * 3 + 1] - c[1], from[i * 3 + 2] - c[2], 1];
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) n[a][b] += p[a] * p[b];
      for (let k = 0; k < 3; k++) r[k][a] += p[a] * to[i * 3 + k];
    }
    size = Math.max(size, Math.hypot(p[0], p[1], p[2]));
  }
  const inverse = new Matrix4().set(n[0][0], n[0][1], n[0][2], n[0][3], n[1][0], n[1][1], n[1][2], n[1][3], n[2][0], n[2][1], n[2][2], n[2][3], n[3][0], n[3][1], n[3][2], n[3][3]);
  const scale = used * size ** 6;
  if (!(size > 0) || !(Math.abs(inverse.determinant()) > 1e-9 * used * scale)) return null;
  inverse.invert();
  const e = inverse.elements, rows = r.map(row => [0, 1, 2, 3].map(a => [0, 1, 2, 3].reduce((sum, b) => sum + e[a * 4 + b] * row[b], 0)));
  if (!rows.flat().every(Number.isFinite)) return null;
  const out = new Matrix4().set(rows[0][0], rows[0][1], rows[0][2], rows[0][3], rows[1][0], rows[1][1], rows[1][2], rows[1][3], rows[2][0], rows[2][1], rows[2][2], rows[2][3], 0, 0, 0, 1)
    .multiply(new Matrix4().makeTranslation(-c[0], -c[1], -c[2]));
  // It must be that map, not merely the nearest one.
  const p = new Vector3(), spread = Math.cbrt(Math.abs(out.determinant())) * size;
  for (let i = 0; i < count; i += stride) {
    p.set(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]).applyMatrix4(out);
    if (Math.hypot(p.x - to[i * 3], p.y - to[i * 3 + 1], p.z - to[i * 3 + 2]) > tolerance * spread) return null;
  }
  return out;
}

/** The object a PartSource bone is, its place in a mesh's skeleton, and that mesh: by the vertices it carries, else by its name. */
export function boneOf(source: PartSource, index: number): { mesh: PartMesh; slot: number; bone: Bone } | null {
  const name = source.bones[index]?.name;
  let best: { mesh: PartMesh; slot: number; bone: Bone; weight: number } | null = null;
  for (const mesh of source.meshes) {
    const skin = mesh.mesh.geometry.getAttribute('skinIndex'), bones = mesh.mesh.skeleton?.bones;
    if (!skin || !bones) continue;
    let weight = 0, slot = -1;
    for (let v = 0; v < skin.count; v++) for (let k = 0; k < 4; k++) {
      if (mesh.bone[v * 4 + k] !== index || !(mesh.weight[v * 4 + k] > 0)) continue;
      weight += mesh.weight[v * 4 + k];
      if (slot < 0) slot = skin.getComponent(v, k);
    }
    if (slot < 0) slot = name ? bones.findIndex(bone => bone.name === name) : -1;
    const bone = bones[slot];
    if (bone && (!best || weight > best.weight)) best = { mesh, slot, bone, weight };
  }
  return best && { mesh: best.mesh, slot: best.slot, bone: best.bone };
}

/** Her head carried by its bone: `now()` reads this frame's pose. Null when the model gives no way to tell. */
export class CarriedPart {
  private readonly rest: Matrix4; // model space at rest → the bone's own space
  private readonly world = new Matrix4();
  private readonly back = new Matrix4();
  private readonly axis = new Vector3();

  private constructor(private readonly bone: Bone, rest: Matrix4, private readonly width: number) { this.rest = rest; }

  static of(source: PartSource, boneIndex: number, width: number): CarriedPart | null {
    const at = boneOf(source, boneIndex);
    const position = at?.mesh.mesh.geometry.getAttribute('position');
    if (!at || !position || !(width > 0)) return null;
    const own = new Float32Array(position.count * 3);
    let same = at.mesh.rest.length === own.length;
    for (let v = 0; v < position.count; v++) for (let k = 0; k < 3; k++) {
      own[v * 3 + k] = position.getComponent(v, k);
      if (same && own[v * 3 + k] !== at.mesh.rest[v * 3 + k]) same = false;
    }
    const toGeometry = same ? new Matrix4() : fitAffine(at.mesh.rest, own, position.count);
    const inverse = at.mesh.mesh.skeleton.boneInverses[at.slot];
    if (!toGeometry || !inverse) return null;
    return new CarriedPart(at.bone, new Matrix4().copy(inverse).multiply(at.mesh.mesh.bindMatrix).multiply(toGeometry), width);
  }

  now(): HeadNow | null {
    this.bone.updateWorldMatrix(true, false);
    this.world.multiplyMatrices(this.bone.matrixWorld, this.rest);
    if (!this.world.elements.every(Number.isFinite) || Math.abs(this.world.determinant()) < 1e-18) return null;
    this.back.copy(this.world).invert();
    return { toWorld: this.world, fromWorld: this.back, width: this.width, worldWidth: this.width * this.axis.setFromMatrixColumn(this.world, 0).length() };
  }
}
