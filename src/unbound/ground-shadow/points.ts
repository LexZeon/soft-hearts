/**
 * Her outline for the contact shadow: for each bone, the extreme vertices of what it moves (26 directions in the bone's own
 * rest space), measured once per model. Each frame they are placed by the bone's world matrix, as a skinned vertex weighted
 * fully to that bone would be, so no bone names are needed and soles, hips, hands, hair and hems are all found on any model.
 * A VRM's vertices are in the model's own meshes (the standard skeleton's mesh has none). Hidden or fully transparent
 * materials are left out: what is not drawn casts nothing.
 */
import { Matrix4, Vector3, type BufferGeometry, type Material, type Object3D, type SkinnedMesh } from 'three';
import { StandardBody } from '../model/standard-body';

export interface PointGroup { bone: Object3D; local: Float32Array; reachR: number }

const MIN_VERTICES = 6;
const DIRECTIONS: readonly [number, number, number][] = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z] as [number, number, number])))
  .filter(([x, y, z]) => x || y || z).map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l] as [number, number, number]; });

/** 1 per vertex that is drawn (its group's material is visible). */
function drawnVertices(geometry: BufferGeometry, material: Material | Material[] | undefined, count: number): Uint8Array {
  const drawn = new Uint8Array(count), list = Array.isArray(material) ? material : [material];
  const shown = (m: Material | undefined) => !m || (m.visible !== false && !(m.transparent && m.opacity <= 0.02));
  const groups = geometry.groups;
  if (!Array.isArray(material) || !groups.length) { if (shown(list[0])) drawn.fill(1); return drawn; }
  const index = geometry.index;
  for (const group of groups) {
    if (!shown(list[group.materialIndex ?? 0])) continue;
    const end = Math.min(group.start + group.count, index ? index.count : count);
    for (let i = group.start; i < end; i++) drawn[index ? index.getX(i) : i] = 1;
  }
  return drawn;
}

/** The meshes that carry her vertices: the model's own for a VRM, else the mesh itself. */
export function outlineMeshes(mesh: SkinnedMesh): readonly SkinnedMesh[] {
  return StandardBody.ofMesh(mesh)?.model.meshes ?? [mesh];
}

export function measureOutline(meshes: readonly SkinnedMesh[]): PointGroup[] {
  const found = new Map<Object3D, number[]>();
  const v = new Vector3();
  for (const mesh of meshes) {
    if (mesh.visible === false) continue;
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), skinIndex = geometry.getAttribute('skinIndex'), skinWeight = geometry.getAttribute('skinWeight');
    const skeleton = mesh.skeleton;
    if (!position || !skinIndex || !skinWeight || !skeleton) continue;
    const bind = mesh.bindMatrix ?? new Matrix4();
    const toLocal = skeleton.bones.map((_, k) => skeleton.boneInverses[k] ? new Matrix4().multiplyMatrices(skeleton.boneInverses[k], bind) : null);
    const drawn = drawnVertices(geometry, mesh.material as Material | Material[], position.count);
    for (let i = 0; i < position.count; i++) {
      if (!drawn[i]) continue;
      let best = -1, weight = 0;
      for (let k = 0; k < skinIndex.itemSize; k++) { const w = skinWeight.getComponent(i, k); if (w > weight) { weight = w; best = skinIndex.getComponent(i, k); } }
      const bone = skeleton.bones[best], matrix = toLocal[best];
      if (!bone || !matrix) continue;
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      let list = found.get(bone);
      if (!list) found.set(bone, list = []);
      list.push(v.x, v.y, v.z);
    }
  }
  const out: PointGroup[] = [];
  for (const [bone, flat] of found) {
    const count = flat.length / 3;
    if (count < MIN_VERTICES) continue;
    const at = new Int32Array(DIRECTIONS.length), score = new Float64Array(DIRECTIONS.length).fill(-Infinity);
    let reachR = 0;
    for (let i = 0; i < count; i++) {
      const x = flat[3 * i], y = flat[3 * i + 1], z = flat[3 * i + 2];
      reachR = Math.max(reachR, x * x + y * y + z * z);
      for (let d = 0; d < DIRECTIONS.length; d++) { const dot = x * DIRECTIONS[d][0] + y * DIRECTIONS[d][1] + z * DIRECTIONS[d][2]; if (dot > score[d]) { score[d] = dot; at[d] = i; } }
    }
    const keep = [...new Set(at)], local = new Float32Array(keep.length * 3);
    keep.forEach((i, k) => local.set([flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]], 3 * k));
    out.push({ bone, local, reachR: Math.sqrt(reachR) });
  }
  return out;
}

/**
 * The group's points in world space into `out`; 0 when its bone is too high for anything of it to come within `top` (world y)
 * (the common case, one matrix read).
 */
export function placeGroup(group: PointGroup, top: number, out: Float32Array): number {
  const e = group.bone.matrixWorld.elements;
  const scale = Math.hypot(e[0], e[1], e[2]) || 1;
  if (e[13] - group.reachR * scale > top) return 0;
  const p = group.local;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return p.length / 3;
}
