/**
 * Where a hand can lie on her chest (I-313): the front of the model's own upper chest, just under the collarbones and above the bust, in the
 * chest bone's rest frame. Read once from her own vertices (clothes count: the hand lies on them), so it fits any model; a body with none to read
 * there (or a shape that cannot be right) gets a usual chest's depth. The arm reach's 'chest' goal is measured from it (arm-reach-goal.ts).
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { restPosition } from './arm-reach-head';

const UNITS = 1 / MMD_UNIT_M;
/** Under the shoulders' height (m), half the band's height and width, and what the front is where nothing can be read, or may be at most (from the shoulders' plane). */
const BAND = { below: 0.065, half: 0.02, wide: 0.035, usual: 0.1, least: 0.04, most: 0.2 } as const;

/** The skin's meshes when they are not `mesh` itself (a VRM's standard skeleton has no vertices of its own). */
export interface ChestSource { readonly meshes: readonly SkinnedMesh[] }

/** The middle of her upper chest's surface, from the chest bone (units, its rest frame: x her left, y up, z forward). */
export function chestFront(mesh: SkinnedMesh, chest: Bone, shoulder: Bone, source?: ChestSource | null): Vector3 {
  const chestRest = restPosition(mesh, chest), at = restPosition(mesh, shoulder), y = at.y - BAND.below * UNITS, front: number[] = [], p = new Vector3();
  const take = () => { if (Math.abs(p.x - chestRest.x) < BAND.wide * UNITS && Math.abs(p.y - y) < BAND.half * UNITS && p.z - at.z > BAND.least * UNITS && p.z - at.z < BAND.most * UNITS) front.push(p.z); };
  const position = mesh.geometry?.getAttribute('position');
  if (position && !source) for (let i = 0; i < position.count; i++) { p.fromBufferAttribute(position, i); take(); }
  else for (const part of source?.meshes ?? []) { // drawn at rest as the reach is made: read where they are drawn
    const own = part.geometry.getAttribute('position'), into = new Matrix4().makeTranslation(chestRest.x, chestRest.y, chestRest.z).multiply(chest.matrixWorld.clone().invert()).multiply(part.matrixWorld);
    for (let i = 0; own && i < own.count; i++) { part.getVertexPosition(i, p).applyMatrix4(into); take(); }
  }
  front.sort((a, b) => a - b);
  // Not the furthest point: a tie, a pendant or a lock of hair hangs in front of it.
  const z = front.length ? front[Math.floor(0.8 * (front.length - 1))] : at.z + BAND.usual * UNITS;
  return new Vector3(0, y - chestRest.y, z - chestRest.z);
}
