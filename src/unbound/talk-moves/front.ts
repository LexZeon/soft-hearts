/**
 * How far her front stands out, from her belly to her collar (clothes count: a hand goes round them), read once from her own vertices so a hand
 * in front of her clears a thick coat on one model and does not hang in the air on another. Arms, head and what hangs from the head are left out.
 */
import { Matrix4, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { restPosition } from '../arm-reach-head';

export interface FrontSource { readonly meshes: readonly SkinnedMesh[]; readonly excluded: readonly Object3D[] }
/** Rows from her shoulders down, in arm lengths; the depth where nothing can be read, and the most it may be. */
const ROWS = 7, STEP = 0.12, USUAL = 0.2, MOST = 0.42;

/** Her front at each row (arm lengths forward of her shoulders' plane). `arm`: her arm's length, `half` the half width between her shoulders (units). */
export function readFront(mesh: SkinnedMesh, chest: Bone, shoulder: Bone, arm: number, half: number, source: FrontSource | null): number[] {
  const at = restPosition(mesh, shoulder), chestRest = restPosition(mesh, chest), rows: number[][] = Array.from({ length: ROWS }, () => []), p = new Vector3();
  for (const part of source?.meshes ?? [mesh]) {
    const own = part.geometry?.getAttribute('position'), ids = part.geometry?.getAttribute('skinIndex'), weights = part.geometry?.getAttribute('skinWeight');
    if (!own || !ids || !weights || !part.skeleton) continue;
    const off = part.skeleton.bones.map(bone => { for (let b: Object3D | null = bone; b; b = b.parent) if (source?.excluded.includes(b)) return true; return false; });
    // An MMD model's vertices are in her rest pose already; a VRM's are read where they are drawn, then taken back into her chest's rest frame.
    const into = part === mesh ? null : new Matrix4().makeTranslation(chestRest.x, chestRest.y, chestRest.z).multiply(chest.matrixWorld.clone().invert()).multiply(part.matrixWorld);
    for (let i = 0; i < own.count; i++) {
      let best = 0, bone = -1;
      for (let j = 0; j < ids.itemSize; j++) { const w = weights.getComponent(i, j); if (w > best) { best = w; bone = ids.getComponent(i, j); } }
      if (bone < 0 || off[bone]) continue;
      if (into) part.getVertexPosition(i, p).applyMatrix4(into); else p.fromBufferAttribute(own, i);
      const row = Math.round((at.y - p.y) / arm / STEP), z = (p.z - at.z) / arm;
      if (row >= 0 && row < ROWS && Math.abs(p.x - chestRest.x) < half * 0.9 && z > 0 && z < MOST) rows[row].push(z);
    }
  }
  // Not the furthest point: a pendant or a tie hangs in front of her.
  const read = rows.map(row => { row.sort((a, b) => a - b); return row.length > 3 ? row[Math.floor(0.9 * (row.length - 1))] : USUAL; });
  return read.map((z, i) => Math.max(z, (read[i - 1] ?? 0) - 0.05, (read[i + 1] ?? 0) - 0.05)); // no sharp ledge between two rows
}
/** Her front at `y` arm lengths from her shoulders (minus: below), between the rows. */
export function frontAt(rows: readonly number[], y: number): number {
  const r = Math.min(ROWS - 1, Math.max(0, -y / STEP)), i = Math.min(ROWS - 2, Math.floor(r));
  return rows[i] + (rows[i + 1] - rows[i]) * (r - i);
}
/**
 * Her chin in her head bone's own frame (units): the lowest of what faces forward near the middle of her head, and how far forward it stands.
 * null when nothing there can be read (then a usual head: the player's own numbers).
 */
export function readChin(mesh: SkinnedMesh, head: Bone, arm: number, source: FrontSource | null): Vector3 | null {
  if (!source) return null;
  const rest = restPosition(mesh, head), p = new Vector3(), found: Vector3[] = [];
  for (const part of source.meshes) {
    const own = part.geometry?.getAttribute('position'), ids = part.geometry?.getAttribute('skinIndex'), weights = part.geometry?.getAttribute('skinWeight');
    if (!own || !ids || !weights || !part.skeleton) continue;
    const above = part.skeleton.bones.map(bone => { for (let b: Object3D | null = bone; b; b = b.parent) if (source.excluded.includes(b)) return true; return false; });
    const into = part === mesh ? null : head.matrixWorld.clone().invert().multiply(part.matrixWorld);
    for (let i = 0; i < own.count; i++) {
      let best = 0, bone = -1;
      for (let j = 0; j < ids.itemSize; j++) { const w = weights.getComponent(i, j); if (w > best) { best = w; bone = ids.getComponent(i, j); } }
      if (bone < 0 || !above[bone]) continue;
      if (into) part.getVertexPosition(i, p).applyMatrix4(into); else p.fromBufferAttribute(own, i).sub(rest);
      if (Math.abs(p.x) < 0.05 * arm && Math.abs(p.y) < 0.16 * arm && p.z > 0.03 * arm && p.z < 0.45 * arm) found.push(p.clone());
    }
  }
  if (found.length < 8) return null;
  const deep = found.map(q => q.z).sort((a, b) => a - b)[Math.floor(0.9 * (found.length - 1))];
  const front = found.filter(q => q.z > 0.75 * deep).map(q => q.y).sort((a, b) => a - b);
  return new Vector3(0, front[Math.floor(0.05 * (front.length - 1))], deep);
}
