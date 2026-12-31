import { Vector3 } from 'three';

export const MIN_VERTICES = 6;
export const COVER = 0.9;

export function distanceToSegment(p: Vector3, a: Vector3, b: Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, length2 = abx * abx + aby * aby + abz * abz;
  const t = length2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / length2)) : 0;
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby), p.z - (a.z + t * abz));
}

/** The 26 ways round a cube: whichever way the bone is turned, one of them is near the side that is looked at. */
const WAYS = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => new Vector3(x, y, z)))).filter(way => way.lengthSq() > 0).map(way => way.normalize());
export function outermost(points: readonly Vector3[]): Vector3[] {
  const best = WAYS.map(() => -Infinity), at: Vector3[] = [];
  for (const p of points) for (let k = 0; k < WAYS.length; k++) { const far = p.dot(WAYS[k]!); if (far > best[k]!) { best[k] = far; at[k] = p; } }
  return [...new Set(at)].filter(Boolean).map(p => p.clone());
}
