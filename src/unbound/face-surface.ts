/**
 * Her head's own triangles as the arm layer measures a hand against them (wrist round 3, docs/claude/2026-12-20-one-wrist-one-owner.md;
 * Codex T-1821, T-1828, T-1829, T-1830): the nearest point of the surface to a joint (with which way the surface faces there, for inside or
 * outside) and the shortest distance from a whole finger segment to it. Before, the hand was a few fingertip points measured against surface
 * samples: a segment whose two ends were outside could pass through her (T-1830), and a sample set could read 19.900 mm as 20.102 (T-1828).
 *
 * The triangles sit in a bounding-volume tree (axis-aligned boxes, split at the middle of the longest side, a few triangles per leaf), built
 * once per model. A query visits the nearest boxes first and skips every box that cannot hold anything nearer than what it has, or than the
 * `limit` it is given: a hand far from her face (beyond the distance where the reading would change anything) visits only the root box
 * (Codex T-1858). The answer is exact for the triangles given; the order the model lists them in changes nothing (T-1853).
 *
 * Pure: plain arrays, head-local rest coordinates in model units; no three.js objects in the loop.
 */

/** One answer: the distance (units), and for a point the nearest triangle, its barycentric weights and the surface's facing there. */
export interface SurfaceHit {
  /** Shortest distance (model units); Infinity when nothing lies within the query's limit. */
  distance: number;
  /** Point queries: (p − nearest) · the surface's facing there, interpolated from the corners' normals (positive: in front of it). */
  along: number;
}

/** How a query went (tests, probes): boxes it opened, triangles it measured. */
export interface SurfaceStats { boxes: number; triangles: number }

const LEAF = 8;

export class FaceSurface {
  /** Triangle corners (9 per triangle) and the corners' normals (9 per triangle). */
  private readonly tri: Float64Array;
  private readonly nrm: Float64Array;
  /** Tree: per node its box (6), and either its children (left, right) or its triangles (start, count) in `order`. */
  private readonly box: Float64Array;
  private readonly kids: Int32Array;
  private readonly span: Int32Array;
  private readonly order: Int32Array;
  private nodes = 0;
  readonly stats: SurfaceStats = { boxes: 0, triangles: 0 };

  /** `corners`: 9 numbers per triangle (a, b, c); `normals`: the same layout, the corners' normals (any length; zero: the triangle's own). */
  constructor(corners: ArrayLike<number>, normals: ArrayLike<number>) {
    const n = Math.floor(corners.length / 9);
    this.tri = Float64Array.from({ length: n * 9 }, (_, i) => corners[i]);
    this.nrm = new Float64Array(n * 9);
    for (let t = 0; t < n; t++) {
      const o = 9 * t, e1x = this.tri[o + 3] - this.tri[o], e1y = this.tri[o + 4] - this.tri[o + 1], e1z = this.tri[o + 5] - this.tri[o + 2];
      const e2x = this.tri[o + 6] - this.tri[o], e2y = this.tri[o + 7] - this.tri[o + 1], e2z = this.tri[o + 8] - this.tri[o + 2];
      let fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      for (let k = 0; k < 3; k++) {
        let x = normals[o + 3 * k] ?? 0, y = normals[o + 3 * k + 1] ?? 0, z = normals[o + 3 * k + 2] ?? 0;
        const l = Math.hypot(x, y, z);
        if (!(l > 1e-9) || !Number.isFinite(l)) { x = fx; y = fy; z = fz; } else { x /= l; y /= l; z /= l; }
        this.nrm[o + 3 * k] = x; this.nrm[o + 3 * k + 1] = y; this.nrm[o + 3 * k + 2] = z;
      }
    }
    const capacity = 2 * n + 1; // every leaf holds at least one triangle
    this.box = new Float64Array(capacity * 6); this.kids = new Int32Array(capacity * 2).fill(-1); this.span = new Int32Array(capacity * 2);
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    if (n) this.build(0, n);
  }

  get size(): number { return this.order.length; }

  /** The tree's root box (units): min x, y, z, max x, y, z; null when empty. */
  get bounds(): Float64Array | null { return this.order.length ? this.box.subarray(0, 6) : null; }

  private build(start: number, count: number): number {
    const node = this.nodes++, b = 6 * node;
    let lx = Infinity, ly = Infinity, lz = Infinity, hx = -Infinity, hy = -Infinity, hz = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
    for (let i = start; i < start + count; i++) {
      const o = 9 * this.order[i];
      for (let k = 0; k < 9; k += 3) {
        const x = this.tri[o + k], y = this.tri[o + k + 1], z = this.tri[o + k + 2];
        if (x < lx) lx = x; if (y < ly) ly = y; if (z < lz) lz = z; if (x > hx) hx = x; if (y > hy) hy = y; if (z > hz) hz = z;
      }
      const cx = this.tri[o] + this.tri[o + 3] + this.tri[o + 6], cy = this.tri[o + 1] + this.tri[o + 4] + this.tri[o + 7], cz = this.tri[o + 2] + this.tri[o + 5] + this.tri[o + 8];
      if (cx < cx0) cx0 = cx; if (cy < cy0) cy0 = cy; if (cz < cz0) cz0 = cz; if (cx > cx1) cx1 = cx; if (cy > cy1) cy1 = cy; if (cz > cz1) cz1 = cz;
    }
    this.box.set([lx, ly, lz, hx, hy, hz], b);
    if (count <= LEAF) { this.span[2 * node] = start; this.span[2 * node + 1] = count; return node; }
    // The longest side of the centres' box, split at the median (ties by index: the same split for any order of the same triangles' places).
    const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0, axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const key = (t: number) => this.tri[9 * t + axis] + this.tri[9 * t + 3 + axis] + this.tri[9 * t + 6 + axis];
    const part = Array.from(this.order.subarray(start, start + count)).sort((a, c) => key(a) - key(c) || this.tieBreak(a, c));
    this.order.set(part, start);
    const half = count >> 1;
    const left = this.build(start, half), right = this.build(start + half, count - half);
    this.kids[2 * node] = left; this.kids[2 * node + 1] = right;
    return node;
  }

  /** Equal centres: by the corners' coordinates, so the tree does not depend on the order the triangles came in. */
  private tieBreak(a: number, c: number): number {
    for (let k = 0; k < 9; k++) { const d = this.tri[9 * a + k] - this.tri[9 * c + k]; if (d) return d; }
    return a - c;
  }

  /** Squared distance from the point to node `node`'s box. */
  private pointBox(node: number, x: number, y: number, z: number): number {
    const b = 6 * node;
    const dx = Math.max(this.box[b] - x, 0, x - this.box[b + 3]), dy = Math.max(this.box[b + 1] - y, 0, y - this.box[b + 4]), dz = Math.max(this.box[b + 2] - z, 0, z - this.box[b + 5]);
    return dx * dx + dy * dy + dz * dz;
  }
  /** Squared distance from the box (lx..hx) to node `node`'s box: a lower bound for anything inside the first one. */
  private boxBox(node: number, q: Float64Array): number {
    const b = 6 * node;
    const dx = Math.max(this.box[b] - q[3], 0, q[0] - this.box[b + 3]), dy = Math.max(this.box[b + 1] - q[4], 0, q[1] - this.box[b + 4]), dz = Math.max(this.box[b + 2] - q[5], 0, q[2] - this.box[b + 5]);
    return dx * dx + dy * dy + dz * dz;
  }

  private readonly cp = new Float64Array(5);
  private readonly qb = new Float64Array(6);
  private readonly stack = new Int32Array(128);

  /**
   * The nearest point of the surface to (x, y, z) within `limit` (units): its distance and which way the surface faces there. A
   * distance of Infinity: nothing within the limit (the root box alone answered).
   */
  point(x: number, y: number, z: number, limit = Infinity, out: SurfaceHit = { distance: Infinity, along: 0 }): SurfaceHit {
    out.distance = Infinity; out.along = 0;
    if (!this.order.length) return out;
    let best = limit * limit, bestTri = -1, bu = 0, bv = 0, bw = 0, qx = 0, qy = 0, qz = 0;
    let top = 0;
    this.stack[top++] = 0;
    while (top) {
      const node = this.stack[--top];
      this.stats.boxes++;
      if (this.pointBox(node, x, y, z) > best) continue;
      const l = this.kids[2 * node];
      if (l < 0) {
        const s = this.span[2 * node], c = this.span[2 * node + 1];
        for (let i = s; i < s + c; i++) {
          const t = this.order[i];
          this.stats.triangles++;
          const d = this.closestOnTriangle(t, x, y, z);
          if (d < best || (d === best && bestTri >= 0 && t < bestTri)) { best = d; bestTri = t; bu = this.cp[0]; bv = this.cp[1]; bw = 1 - bu - bv; qx = this.cp[2]; qy = this.cp[3]; qz = this.cp[4]; }
        }
        continue;
      }
      const r = this.kids[2 * node + 1], dl = this.pointBox(l, x, y, z), dr = this.pointBox(r, x, y, z);
      // Nearer box last on the stack: opened first.
      if (dl <= dr) { this.stack[top++] = r; this.stack[top++] = l; } else { this.stack[top++] = l; this.stack[top++] = r; }
    }
    if (bestTri < 0) return out;
    const o = 9 * bestTri;
    // The facing at the nearest point: the corners' normals by its barycentric weights (u for a, v for b, w for c).
    const nx = bw * this.nrm[o] + bu * this.nrm[o + 3] + bv * this.nrm[o + 6], ny = bw * this.nrm[o + 1] + bu * this.nrm[o + 4] + bv * this.nrm[o + 7], nz = bw * this.nrm[o + 2] + bu * this.nrm[o + 5] + bv * this.nrm[o + 8];
    out.distance = Math.sqrt(best);
    out.along = (x - qx) * nx + (y - qy) * ny + (z - qz) * nz;
    return out;
  }

  /**
   * The shortest distance (units) from the segment a–b to the surface, 0 when it passes through a triangle; Infinity when nothing lies
   * within `limit`.
   */
  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, limit = Infinity): number {
    if (!this.order.length) return Infinity;
    const q = this.qb;
    q[0] = Math.min(ax, bx); q[1] = Math.min(ay, by); q[2] = Math.min(az, bz); q[3] = Math.max(ax, bx); q[4] = Math.max(ay, by); q[5] = Math.max(az, bz);
    let best = limit * limit, top = 0;
    this.stack[top++] = 0;
    while (top && best > 0) {
      const node = this.stack[--top];
      this.stats.boxes++;
      if (this.boxBox(node, q) > best) continue;
      const l = this.kids[2 * node];
      if (l < 0) {
        const s = this.span[2 * node], c = this.span[2 * node + 1];
        for (let i = s; i < s + c && best > 0; i++) {
          this.stats.triangles++;
          const d = this.segmentTriangle(this.order[i], ax, ay, az, bx, by, bz);
          if (d < best) best = d;
        }
        continue;
      }
      const r = this.kids[2 * node + 1], dl = this.boxBox(l, q), dr = this.boxBox(r, q);
      if (dl <= dr) { this.stack[top++] = r; this.stack[top++] = l; } else { this.stack[top++] = l; this.stack[top++] = r; }
    }
    return best < limit * limit || limit === Infinity ? Math.sqrt(best) : Infinity; // nothing nearer than the limit: Infinity
  }

  /** Squared distance from (x, y, z) to triangle t; cp: barycentric weights of b and c, then the nearest point. (Ericson, Real-Time Collision Detection 5.1.5.) */
  private closestOnTriangle(t: number, px: number, py: number, pz: number): number {
    const T = this.tri, o = 9 * t, cp = this.cp;
    const ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
    const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az, apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    let v = 0, w = 0;
    if (d1 <= 0 && d2 <= 0) { v = 0; w = 0; }
    else {
      const bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
      if (d3 >= 0 && d4 <= d3) { v = 1; w = 0; }
      else {
        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); w = 0; }
        else {
          const cpx = px - cx, cpy = py - cy, cpz = pz - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
          if (d6 >= 0 && d5 <= d6) { v = 0; w = 1; }
          else {
            const vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6); }
            else {
              const va = d3 * d6 - d5 * d4;
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); v = 1 - w; }
              else { const den = va + vb + vc; v = den !== 0 ? vb / den : 0; w = den !== 0 ? vc / den : 0; }
            }
          }
        }
      }
    }
    const qx = ax + abx * v + acx * w, qy = ay + aby * v + acy * w, qz = az + abz * v + acz * w;
    cp[0] = v; cp[1] = w; cp[2] = qx; cp[3] = qy; cp[4] = qz;
    const dx = px - qx, dy = py - qy, dz = pz - qz;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Squared shortest distance between segment p–q and triangle t (0 when the segment meets it). */
  private segmentTriangle(t: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number): number {
    const T = this.tri, o = 9 * t;
    if (segmentMeetsTriangle(T, o, px, py, pz, qx, qy, qz)) return 0;
    let best = Math.min(this.closestOnTriangle(t, px, py, pz), this.closestOnTriangle(t, qx, qy, qz));
    for (let e = 0; e < 3; e++) {
      const i = o + 3 * e, j = o + 3 * ((e + 1) % 3);
      const d = segmentSegment(px, py, pz, qx, qy, qz, T[i], T[i + 1], T[i + 2], T[j], T[j + 1], T[j + 2]);
      if (d < best) best = d;
    }
    return best;
  }
}

/** Whether segment p–q meets the triangle at T[o..o+8] (Möller–Trumbore on the segment; touching counts). */
function segmentMeetsTriangle(T: Float64Array, o: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number): boolean {
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const e1x = T[o + 3] - ax, e1y = T[o + 4] - ay, e1z = T[o + 5] - az, e2x = T[o + 6] - ax, e2y = T[o + 7] - ay, e2z = T[o + 8] - az;
  const dx = qx - px, dy = qy - py, dz = qz - pz;
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  const scale = Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z) * Math.hypot(dx, dy, dz);
  if (!(Math.abs(det) > 1e-12 * scale)) return false; // parallel: the edge tests give its distance
  const f = 1 / det, sx = px - ax, sy = py - ay, sz = pz - az;
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) return false;
  const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x;
  const v = f * (dx * kx + dy * ky + dz * kz);
  if (v < 0 || u + v > 1) return false;
  const s = f * (e2x * kx + e2y * ky + e2z * kz);
  return s >= 0 && s <= 1;
}

/** Squared distance between segments p1–q1 and p2–q2 (Ericson 5.1.9). */
export function segmentSegment(p1x: number, p1y: number, p1z: number, q1x: number, q1y: number, q1z: number, p2x: number, p2y: number, p2z: number, q2x: number, q2y: number, q2z: number): number {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z, d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  const EPS = 1e-18;
  let s = 0, t = 0;
  if (a <= EPS && e <= EPS) { s = 0; t = 0; }
  else if (a <= EPS) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, denom = a * e - b * b;
      s = denom > EPS * a * e ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const x = p1x + d1x * s - (p2x + d2x * t), y = p1y + d1y * s - (p2y + d2y * t), z = p1z + d1z * s - (p2z + d2z * t);
  return x * x + y * y + z * z;
}
