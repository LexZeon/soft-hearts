/**
 * Tool "spot": the piece of her drawn surface under the pointer, and where it is afterwards. Read only.
 *
 * The bones' capsules (src/foundation/body-capsules.ts) say WHICH PART is pressed; this says which triangle of her own meshes is drawn there,
 * as she is posed now (linear blend, as the shader does it; a VRM's own meshes, not the standard skeleton): one pass over her vertices, at a
 * press only. `skinnedPoint` then carries that spot with her bones, frame by frame.
 */
import { Matrix4, Vector3, type Bone, type BufferAttribute, type Material, type SkinnedMesh } from 'three';
import type { PartSource } from '../parts/types';
import type { Vec3 } from '../grab/grab-spring';

/** A spot on a triangle of PartSource.meshes[mesh]: its corners and their shares. */
export interface SkinSpot { readonly mesh: number; readonly vertices: readonly [number, number, number]; readonly shares: readonly [number, number, number] }
export interface SkinHit extends SkinSpot {
  /** Model space at rest. */
  readonly rest: Vec3;
  /** The surface's way out there at rest (unit), on the side you see. */
  readonly normal: Vec3;
  /** How far along the ray (world). */
  readonly distance: number;
}

const toWorld = new Matrix4(), boneMatrix = new Matrix4(), p = new Vector3(), q = new Vector3();

/** Is this drawn at all, and from this side? An outline copy and a see-through overlay are not a surface to press. */
function drawn(material: Material | undefined, towardViewer: boolean): boolean {
  if (!material || !material.visible || material.opacity <= 0.01 || (material as Material & { isOutline?: boolean }).isOutline) return false;
  return material.side === 2 || (material.side === 1) !== towardViewer; // DoubleSide; BackSide (1) is seen from behind only
}
/** What skinning ends in → the world (an attached mesh's is the world already; its inverse may be a frame old here). */
const spaceOf = (mesh: SkinnedMesh): Matrix4 => mesh.bindMode === 'detached' ? toWorld.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse) : toWorld.identity();
const shown = (mesh: SkinnedMesh): boolean => { for (let node: SkinnedMesh['parent'] = mesh; node; node = node.parent) if (!node.visible) return false; return true; };

/** Every vertex of a mesh as it is posed now (world; its bones' world matrices are current). */
export function posedVertices(mesh: SkinnedMesh): Float32Array | null {
  const geometry = mesh.geometry, position = geometry.getAttribute('position'), skinIndex = geometry.getAttribute('skinIndex') as BufferAttribute | undefined, skinWeight = geometry.getAttribute('skinWeight') as BufferAttribute | undefined;
  const bones = mesh.skeleton?.bones;
  if (!position || !skinIndex || !skinWeight || !bones) return null;
  spaceOf(mesh);
  const matrices = new Float64Array(bones.length * 12);
  bones.forEach((bone, b) => {
    const inverse = mesh.skeleton.boneInverses[b];
    if (!inverse) return;
    const e = boneMatrix.multiplyMatrices(bone.matrixWorld, inverse).multiply(mesh.bindMatrix).premultiply(toWorld).elements;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) matrices[b * 12 + c * 3 + r] = e[c * 4 + r];
  });
  const out = new Float32Array(position.count * 3);
  for (let v = 0; v < position.count; v++) {
    const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
    let sx = 0, sy = 0, sz = 0;
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(v, k);
      if (!(w > 0)) continue;
      const at = skinIndex.getComponent(v, k) * 12;
      sx += w * (matrices[at] * x + matrices[at + 3] * y + matrices[at + 6] * z + matrices[at + 9]);
      sy += w * (matrices[at + 1] * x + matrices[at + 4] * y + matrices[at + 7] * z + matrices[at + 10]);
      sz += w * (matrices[at + 2] * x + matrices[at + 5] * y + matrices[at + 8] * z + matrices[at + 11]);
    }
    out[v * 3] = sx; out[v * 3 + 1] = sy; out[v * 3 + 2] = sz;
  }
  return out;
}

/** The first drawn triangle the ray meets, or (her edge) the drawn vertex nearest to it, within `miss` (world). */
export function pickSkin(source: PartSource, origin: Vector3, direction: Vector3, miss: number): SkinHit | null {
  source.root.updateMatrixWorld(true);
  let best = Infinity, hit: SkinSpot | null = null, edge = miss, edgeHit: SkinSpot | null = null, edgeAlong = Infinity;
  const ox = origin.x, oy = origin.y, oz = origin.z, dx = direction.x, dy = direction.y, dz = direction.z;
  source.meshes.forEach(({ mesh }, m) => {
    const posed = shown(mesh) ? posedVertices(mesh) : null;
    if (!posed) return;
    const index = mesh.geometry.index, count = index ? index.count : posed.length / 3, materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0];
      const front = drawn(material, true), back = drawn(material, false);
      if (!front && !back) continue;
      const end = Math.min(count, group.start + group.count);
      for (let i = Math.max(0, group.start); i + 2 < end; i += 3) {
        const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
        const ax = posed[a * 3] - ox, ay = posed[a * 3 + 1] - oy, az = posed[a * 3 + 2] - oz;
        // Off the ray by this much (the first corner): only for a press just past her edge.
        const along = ax * dx + ay * dy + az * dz;
        if (along > 0 && along < best) {
          const off = Math.hypot(ax - along * dx, ay - along * dy, az - along * dz);
          if (off < edge) { edge = off; edgeAlong = along; edgeHit = { mesh: m, vertices: [a, b, c], shares: [1, 0, 0] }; }
        }
        const e1x = posed[b * 3] - posed[a * 3], e1y = posed[b * 3 + 1] - posed[a * 3 + 1], e1z = posed[b * 3 + 2] - posed[a * 3 + 2];
        const e2x = posed[c * 3] - posed[a * 3], e2y = posed[c * 3 + 1] - posed[a * 3 + 1], e2z = posed[c * 3 + 2] - posed[a * 3 + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-18 || !(det > 0 ? front : back)) continue; // det > 0: it faces the ray's origin
        const u = -(ax * px + ay * py + az * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = -(ay * e1z - az * e1y), qy = -(az * e1x - ax * e1z), qz = -(ax * e1y - ay * e1x);
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (t > 0 && t < best) { best = t; hit = { mesh: m, vertices: [a, b, c], shares: [1 - u - v, u, v] }; }
      }
    }
  });
  const spot = (hit ?? edgeHit) as SkinSpot | null;
  if (!spot) return null;
  const rest = source.meshes[spot.mesh].rest, at = (k: 0 | 1 | 2): Vec3 => { const o = spot.vertices[k] * 3; return [rest[o], rest[o + 1], rest[o + 2]]; };
  const [a, b, c] = [at(0), at(1), at(2)];
  p.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(q.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
  // The side you see: the same turn as drawn (a back face seen through DoubleSide points the other way).
  const seen = spot === hit ? facing(source, spot, direction) : 1, length = p.length();
  return { ...spot, rest: [0, 1, 2].map(i => a[i] * spot.shares[0] + b[i] * spot.shares[1] + c[i] * spot.shares[2]) as Vec3,
    normal: length > 0 ? [seen * p.x / length, seen * p.y / length, seen * p.z / length] : [0, 0, 1], distance: spot === hit ? best : edgeAlong };
}

/** 1: the triangle's own winding faces against the ray; -1: you see its back. */
function facing(source: PartSource, spot: SkinSpot, direction: Vector3): 1 | -1 {
  const corners = [0, 1, 2].map(k => skinnedPoint(source.meshes[spot.mesh].mesh, { ...spot, shares: [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0] }, new Vector3()));
  return corners[1].sub(corners[0]).cross(corners[2].sub(corners[0])).dot(direction) <= 0 ? 1 : -1;
}

const one = new Matrix4(), from = new Vector3(), moved = new Vector3();
/** Where the spot is now as her bones carry it (world). */
export function skinnedPoint(mesh: SkinnedMesh, spot: SkinSpot, out: Vector3): Vector3 {
  const geometry = mesh.geometry, position = geometry.getAttribute('position'), skinIndex = geometry.getAttribute('skinIndex') as BufferAttribute, skinWeight = geometry.getAttribute('skinWeight') as BufferAttribute;
  mesh.updateWorldMatrix(true, false);
  spaceOf(mesh);
  out.set(0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const v = spot.vertices[i], share = spot.shares[i];
    if (share === 0) continue;
    from.fromBufferAttribute(position as BufferAttribute, v).applyMatrix4(mesh.bindMatrix);
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(v, k), b = skinIndex.getComponent(v, k), bone = mesh.skeleton.bones[b] as Bone | undefined, inverse = mesh.skeleton.boneInverses[b];
      if (!(w > 0) || !bone || !inverse) continue;
      bone.updateWorldMatrix(true, false);
      out.addScaledVector(moved.copy(from).applyMatrix4(one.multiplyMatrices(bone.matrixWorld, inverse)), w * share);
    }
  }
  return out.applyMatrix4(toWorld);
}
