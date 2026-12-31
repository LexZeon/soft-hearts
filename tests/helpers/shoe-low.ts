// What a viewer sees of a planted foot: the lowest SKINNED vertex of each shoe, against her floor (world y = 0, where the figure puts
// it). Not the toe bone (the shoe reaches past it, so a rigid roll about the toe bone sinks the shoe tip), not the probe points the
// contact owner reads itself. Used by the peek and sole-follow checks (C-520 T-761 follow-up).
import { Vector3, type SkinnedMesh } from 'three';
import { UNITS_PER_M } from '../../src/unbound/figure';

/** Each foot's shoe: the vertices within 6 cm of the floor now (she must be standing), given to the foot whose ankle is nearer. */
export function findShoes(mesh: SkinnedMesh, ankles: readonly Vector3[]): number[][] {
  mesh.updateMatrixWorld(true); mesh.skeleton.update();
  const v = new Vector3(), count = mesh.geometry.getAttribute('position').count, shoes: number[][] = ankles.map(() => []);
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    if (v.y > 0.06 * UNITS_PER_M) continue;
    let best = 0;
    for (let k = 1; k < ankles.length; k++) if (Math.hypot(v.x - ankles[k].x, v.z - ankles[k].z) < Math.hypot(v.x - ankles[best].x, v.z - ankles[best].z)) best = k;
    shoes[best].push(i);
  }
  return shoes;
}

/** The lowest of these vertices as posed now (mm above the floor; negative: under it), and where it is (world m). */
export function lowestOf(mesh: SkinnedMesh, indices: readonly number[]): { mm: number; x: number; z: number } {
  mesh.updateMatrixWorld(true); mesh.skeleton.update();
  const v = new Vector3();
  let low = { mm: Infinity, x: 0, z: 0 };
  for (const i of indices) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    const mm = v.y / UNITS_PER_M * 1000;
    if (mm < low.mm) low = { mm, x: v.x / UNITS_PER_M, z: v.z / UNITS_PER_M };
  }
  return low;
}
