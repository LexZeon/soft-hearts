import { Matrix4, Vector3, type SkinnedMesh } from 'three';
import type { BodyRig } from './contact';
import type { ShoeRollProfile } from './shoe-lift';

/** Before the first motion. Store only points that can touch first on a forward heel roll. */
export function measureShoeRoll(rig: BodyRig, units: number, floor: number, onProbe?: (lowestM: (side: number) => number) => void): [ShoeRollProfile, ShoeRollProfile] {
  const root = rig.mesh, p = new Vector3();
  root.updateMatrixWorld(true);
  const worldToRest = new Matrix4().copy(root.matrixWorld).invert();
  const ankles = rig.legs.map(l => l.ankle.getWorldPosition(new Vector3()).applyMatrix4(worldToRest));
  const samples: { forward: number; drop: number }[][] = [[], []];
  // Six extrema of the forward outsole, in the same rest scan as the roll outline.
  const best = [new Float64Array(6).fill(-Infinity), new Float64Array(6).fill(-Infinity)];
  const rim = [Array.from({length: 6}, () => new Vector3()), Array.from({length: 6}, () => new Vector3())];
  root.traverse(node => {
    const skin = node as SkinnedMesh;
    const g = skin.geometry;
    if (!skin.isSkinnedMesh || !skin.skeleton || !g.getAttribute('position') || !g.getAttribute('skinIndex') || !g.getAttribute('skinWeight')) return;
    const local = new Matrix4().multiplyMatrices(worldToRest, skin.matrixWorld);
    for (let j = 0; j < g.attributes.position.count; j++) {
      skin.getVertexPosition(j, p).applyMatrix4(local);
      if (p.y - floor > .065 * units || p.y < floor - 1e-6 * units || !p.x) continue;
      const k = p.x > 0 ? 0 : 1, a = ankles[k];
      const forward = (p.z - a.z) / units, drop = (a.y - p.y) / units;
      if (Math.abs(p.x - a.x) < .065 * units && forward > 0 && forward < .26 && drop > 0) {
        samples[k].push({ forward, drop });
        if (onProbe) for (let j = 0; j < 6; j++) {
          const pitch = j < 2 ? 0 : j < 4 ? .20 : .55;
          const score = drop + pitch * forward + (j % 2 ? .10 : -.10) * (p.x - a.x) / units;
          if (score > best[k][j]) { best[k][j] = score; rim[k][j].copy(p); }
        }
      }
    }
  });
  if (onProbe) {
    // Express the few points in the solved ankle frame. This is an estimate for a deformable shoe.
    const points = rim.map((side, k) => {
      if (!Number.isFinite(best[k][0])) return [];
      const restToAnkle = new Matrix4().copy(rig.legs[k].ankle.matrixWorld).invert().multiply(root.matrixWorld);
      return side.filter((v, i) => side.findIndex(q => q.equals(v)) === i).map(v => v.applyMatrix4(restToAnkle));
    });
    onProbe(k => {
      const m = rig.legs[k].ankle.matrixWorld.elements;
      let y = Infinity;
      for (const v of points[k]) y = Math.min(y, m[1]*v.x + m[5]*v.y + m[9]*v.z + m[13]);
      return y / units;
    });
  }
  function edge(points: typeof samples[number]): ShoeRollProfile {
    const result: typeof points = [];
    for (const point of points.sort((a, b) => b.forward - a.forward || b.drop - a.drop)) {
      if (!result.length || point.drop > result[result.length - 1].drop) result.push(point);
    }
    return result;
  }
  return [edge(samples[0]), edge(samples[1])];
}
