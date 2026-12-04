/**
 * Tool "grab": the skin never folds over itself (I-256). A vertex moves by `move · w`; on a triangle the weight is linear with in-plane
 * gradient g, and the moved triangle faces the other way exactly when 1 + move · g < 0 (the skin between the hand and a still place — an eye,
 * the nose, the ear — has been pushed past it). So a move is drawn only as far as every triangle still has room, eased into that, the same in
 * every direction at every frame rate (it depends on the move alone). Pure numbers.
 */
import type { Vec3 } from './grab-spring';

/** A triangle may be squeezed to this share of itself at most; the move is drawn as it is up to the knee. */
const ROOM = 0.82, KNEE = 0.5;

/** Triangles whose corners can move, from an index (or none: every three vertices). */
export function movingTriangles(index: { count: number; getX(i: number): number } | null, vertexCount: number, moves: ArrayLike<number>): Uint32Array {
  const out: number[] = [], count = index ? index.count : vertexCount;
  for (let i = 0; i + 2 < count; i += 3) {
    const [a, b, c] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    if (moves[a] > 0 || moves[b] > 0 || moves[c] > 0) out.push(a, b, c);
  }
  return Uint32Array.from(out);
}

/** The weight's gradient on each triangle that could fold for a move up to `limit` (xyz after xyz). `size`: the head's width; needles thinner than a thousandth of it are left out. */
export function gradients(rest: ArrayLike<number>, triangles: Uint32Array, weight: (v: number) => number, limit: number, size: number, out: number[]): void {
  const needle = (1e-3 * size) ** 2, matters = (0.35 / Math.max(1e-9, limit)) ** 2;
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t] * 3, b = triangles[t + 1] * 3, c = triangles[t + 2] * 3;
    const wa = weight(triangles[t]), d1 = weight(triangles[t + 1]) - wa, d2 = weight(triangles[t + 2]) - wa;
    if (d1 === 0 && d2 === 0) continue;
    const e1x = rest[b] - rest[a], e1y = rest[b + 1] - rest[a + 1], e1z = rest[b + 2] - rest[a + 2];
    const e2x = rest[c] - rest[a], e2y = rest[c + 1] - rest[a + 1], e2z = rest[c + 2] - rest[a + 2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, n2 = nx * nx + ny * ny + nz * nz;
    const longest = Math.max(e1x * e1x + e1y * e1y + e1z * e1z, e2x * e2x + e2y * e2y + e2z * e2z, (e1x - e2x) ** 2 + (e1y - e2y) ** 2 + (e1z - e2z) ** 2);
    if (!(n2 / Math.max(1e-30, longest) > needle)) continue; // its height, squared
    const gx = (d1 * (e2y * nz - e2z * ny) + d2 * (ny * e1z - nz * e1y)) / n2;
    const gy = (d1 * (e2z * nx - e2x * nz) + d2 * (nz * e1x - nx * e1z)) / n2;
    const gz = (d1 * (e2x * ny - e2y * nx) + d2 * (nx * e1y - ny * e1x)) / n2;
    if (gx * gx + gy * gy + gz * gz > matters) out.push(gx, gy, gz);
  }
}

/** How much of `move` may be drawn (0..1). */
export function foldRoom(move: readonly [number, number, number] | Vec3, grads: Float32Array): number {
  let most = 0;
  for (let i = 0; i < grads.length; i += 3) {
    const squeeze = -(move[0] * grads[i] + move[1] * grads[i + 1] + move[2] * grads[i + 2]);
    if (squeeze > most) most = squeeze;
  }
  if (most <= KNEE) return 1;
  return (KNEE + (ROOM - KNEE) * Math.tanh((most - KNEE) / (ROOM - KNEE))) / most;
}
