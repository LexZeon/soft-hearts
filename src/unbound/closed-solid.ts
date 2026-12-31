/**
 * A closed surface as head-apart.ts asks it: whether a point lies inside it, and whether another closed surface reaches into it. 2026-12-20,
 * round 5 (docs/claude/2026-12-20-face-skin-anchors.md "第五轮"; DeepSeek c609 1.1 and 1.3). Split out of head-apart.ts, whose rules it
 * serves (that file says what is asked and why; this one, how it is read fast and robustly).
 *
 *  - Both surfaces' triangles go into a tree (tri-tree.ts): `a` is read only where it meets `b`'s box, and `b` only along the rays and
 *    near the edges asked, so a 100,800-triangle head with a small closed ring costs about what their overlap does. Two surfaces none of
 *    whose triangles come within WELD of each other (told by their boxes and their planes) neither touch nor cross: one corner of each
 *    connected part answers.
 *  - Inside: a ray from the point; the triangles it passes counted with the way each faces (the winding number of a surface whose triangles
 *    turn one way: the number the solid angles sum to), or their parity when they do not all turn one way. A ray passing a triangle by its
 *    edge or corner, or along its plane, is not trusted: the next of three rays is cast, and after three such the solid angles are summed.
 *    A point on the surface (within WELD of it) touches it and is not inside.
 *  - Reaching in: a corner of `a` inside `b`, an edge of `a` passing through a triangle of `b` (not at its edges or corners), or the middle
 *    of an edge or a triangle of `a` inside `b` (two boxes sliding over each other along shared planes: every corner on the other's surface,
 *    every edge in its planes).
 *
 * Pure: head-local points; every loop is bounded by the triangles given.
 */
import type { P3 } from './head-face-anchor';
import { alongRay, mayTouch, nearBox, triTree, type TriTree } from './tri-tree';

/** Corners closer than this (model units, 0.00008 mm) are one corner. */
export const WELD = 1e-6;
/** Barycentric margin: a segment or ray this close to a triangle's edge passes by it, not through it. */
const EDGE = 1e-9;
export type Tri = [P3, P3, P3];
export type Box = { min: P3; max: P3 };

/** A surface's triangles as read here: each corner's weld number (3 per triangle), whether they all turn one way, its box and its tree. */
interface Solid {
  tris: readonly Tri[];
  ids: Int32Array;
  welded: number;
  oriented: boolean;
  box: Box;
  tree: TriTree | null;
  /** One triangle of each of its connected parts (corners at one place joined), once asked. */
  parts: Int32Array | null;
}
/** What has been read of each list of triangles (head-apart.ts pieceSurfaces registers the pieces it makes). */
const solids = new WeakMap<readonly Tri[], Solid>();

/** Records what is known of `tris` (its corners' weld numbers, whether its triangles turn one way), so it is not read again. */
export function register(tris: readonly Tri[], ids: Int32Array, welded: number, oriented: boolean): void {
  solids.set(tris, { tris, ids, welded, oriented, box: boxOf(tris), tree: null, parts: null });
}
function solidOf(tris: readonly Tri[]): Solid {
  const known = solids.get(tris);
  if (known) return known;
  const { id: ids, count: welded } = weldOf(tris.flat());
  // Whether every edge is run once each way (the triangles turn one way): 4 per use, + 2 for the first use's way, + 1 once it repeats.
  const edges = new EdgeTable(3 * tris.length);
  for (let t = 0; t < tris.length; t++) for (let j = 0; j < 3; j++) edges.use(ids[3 * t + j], ids[3 * t + (j + 1) % 3]);
  let oriented = true;
  edges.each((_lo, _hi, k) => { if (k & 1) oriented = false; });
  const solid: Solid = { tris, ids, welded, oriented, box: boxOf(tris), tree: null, parts: null };
  solids.set(tris, solid);
  return solid;
}
function treeOf(s: Solid): TriTree {
  if (!s.tree) {
    const flat = new Float64Array(9 * s.tris.length);
    s.tris.forEach((t, i) => { for (let j = 0; j < 3; j++) { flat[9 * i + 3 * j] = t[j].x; flat[9 * i + 3 * j + 1] = t[j].y; flat[9 * i + 3 * j + 2] = t[j].z; } });
    s.tree = triTree(flat);
  }
  return s.tree;
}

/** Whether closed surface `a` reaches into closed surface `b` or the other way round. */
export function reachesEither(a: readonly Tri[], b: readonly Tri[]): boolean {
  const sa = solidOf(a), sb = solidOf(b);
  if (!meets(sa.box, sb.box)) return false;
  // Surfaces nowhere near each other (no two of their triangles within WELD: tri-tree.ts mayTouch) neither touch nor cross: each
  // connected part of one lies wholly inside the other or wholly outside it, so one corner of each part answers what every corner,
  // edge and middle would.
  if (!mayTouch(treeOf(sa), treeOf(sb), WELD)) return holds(sa, sb) || holds(sb, sa);
  return reaches(sa, sb) || reaches(sb, sa);
}

/** Whether a connected part of `a` lies inside `b` (for surfaces that do not meet: one corner of each part). */
function holds(a: Solid, b: Solid): boolean {
  for (const t of partsOf(a)) { const p = a.tris[t][0]; if (inBox(p, b.box) && inside(p, b)) return true; }
  return false;
}
function partsOf(s: Solid): Int32Array {
  if (s.parts) return s.parts;
  const up = new Int32Array(s.welded).fill(-1), root = (i: number) => { while (up[i] >= 0) { if (up[up[i]] >= 0) up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (i: number, j: number) => { const a = root(i), b = root(j); if (a !== b) up[a] = b; };
  for (let t = 0; t < s.tris.length; t++) { join(s.ids[3 * t], s.ids[3 * t + 1]); join(s.ids[3 * t + 1], s.ids[3 * t + 2]); }
  const seen = new Uint8Array(s.welded), parts: number[] = [];
  for (let t = 0; t < s.tris.length; t++) { const r = root(s.ids[3 * t]); if (!seen[r]) { seen[r] = 1; parts.push(t); } }
  return s.parts = Int32Array.from(parts);
}

/** Whether a corner of `a` lies inside `b`, an edge of `a` passes through a triangle of `b`, or the middle of one of its edges or triangles lies inside `b`. */
function reaches(a: Solid, b: Solid): boolean {
  const bb = b.box, lo = [bb.min.x, bb.min.y, bb.min.z], hi = [bb.max.x, bb.max.y, bb.max.z], ta = treeOf(a), ca = ta.corners;
  // a's triangles whose own boxes meet b's: only there can a corner, an edge or a middle of a lie in b or pass through it.
  const near: number[] = [], own = ta.triBoxes;
  nearBox(ta, lo, hi, i => {
    const o = 6 * i;
    if (own[o] <= hi[0] && own[o + 3] >= lo[0] && own[o + 1] <= hi[1] && own[o + 4] >= lo[1] && own[o + 2] <= hi[2] && own[o + 5] >= lo[2]) near.push(i);
    return false;
  });
  if (!near.length) return false;
  const at = (i: number, j: number): P3 => ({ x: ca[9 * i + 3 * j], y: ca[9 * i + 3 * j + 1], z: ca[9 * i + 3 * j + 2] });
  const weld = (i: number, j: number) => a.ids[3 * ta.order[i] + j];
  // Each corner once.
  const asked = new Uint8Array(a.welded);
  for (const i of near) for (let j = 0; j < 3; j++) {
    const w = weld(i, j);
    if (asked[w]) continue;
    asked[w] = 1;
    const p = at(i, j);
    if (inBox(p, bb) && inside(p, b)) return true;
  }
  // Each edge once: through a triangle of b near it.
  const edges = new EdgeTable(3 * near.length), list: [P3, P3][] = [], tb = treeOf(b), cb = tb.corners, elo = [0, 0, 0], ehi = [0, 0, 0];
  for (const i of near) for (let j = 0; j < 3; j++) if (edges.use(weld(i, j), weld(i, (j + 1) % 3)) < 8) list.push([at(i, j), at(i, (j + 1) % 3)]);
  for (const [p, q] of list) {
    elo[0] = Math.min(p.x, q.x); elo[1] = Math.min(p.y, q.y); elo[2] = Math.min(p.z, q.z); ehi[0] = Math.max(p.x, q.x); ehi[1] = Math.max(p.y, q.y); ehi[2] = Math.max(p.z, q.z);
    if (elo[0] > hi[0] || ehi[0] < lo[0] || elo[1] > hi[1] || ehi[1] < lo[1] || elo[2] > hi[2] || ehi[2] < lo[2]) continue;
    if (nearBox(tb, elo, ehi, s => crosses(p, q, cb, 9 * s))) return true;
  }
  // Round 5 (DeepSeek c609 1.1): the middles of its edges and its triangles. Where the surfaces meet in general (not along a plane), a
  // corner or an edge has already said so.
  const mid = { x: 0, y: 0, z: 0 };
  for (const [p, q] of list) {
    mid.x = (p.x + q.x) / 2; mid.y = (p.y + q.y) / 2; mid.z = (p.z + q.z) / 2;
    if (inBox(mid, bb) && inside(mid, b)) return true;
  }
  for (const i of near) {
    const o = 9 * i;
    mid.x = (ca[o] + ca[o + 3] + ca[o + 6]) / 3; mid.y = (ca[o + 1] + ca[o + 4] + ca[o + 7]) / 3; mid.z = (ca[o + 2] + ca[o + 5] + ca[o + 8]) / 3;
    if (inBox(mid, bb) && inside(mid, b)) return true;
  }
  return false;
}

/** Three rays, none along an axis (a model's flat faces mostly are), none in a plane two of the others span. */
const RAYS = [[0.5363, 0.6157, 0.5773], [-0.4211, 0.7071, 0.5681], [0.6630, -0.3420, 0.6659]].map(d => { const l = Math.hypot(d[0], d[1], d[2]); return d.map(v => v / l); });

/** Whether `p` lies inside closed surface `b` (see above). A point on it (at a corner, an edge or a face) touches it and is not inside. */
function inside(p: P3, b: Solid): boolean {
  const tree = treeOf(b), at = [p.x, p.y, p.z];
  for (const d of RAYS) {
    const read = cast(at, d, tree);
    if (read === 'on') return false;
    if (read !== 'unsure') return b.oriented ? Math.abs(read.winding) >= 1 : read.parity === 1;
  }
  return windingSum(p, b.tris);
}

/** The triangles the ray from `p` along `d` passes through: their count with the way each faces, and its parity; or why it cannot tell. */
function cast(p: readonly number[], d: readonly number[], tree: TriTree): { winding: number; parity: number } | 'on' | 'unsure' {
  const c = tree.corners;
  let winding = 0, parity = 0, unsure = false, on = false;
  alongRay(tree, p, d, -WELD, i => {
    const o = 9 * i, ax = c[o], ay = c[o + 1], az = c[o + 2];
    const e1x = c[o + 3] - ax, e1y = c[o + 4] - ay, e1z = c[o + 5] - az, e2x = c[o + 6] - ax, e2y = c[o + 7] - ay, e2z = c[o + 8] - az;
    const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x, det = e1x * hx + e1y * hy + e1z * hz;
    const sx = p[0] - ax, sy = p[1] - ay, sz = p[2] - az;
    const scale = Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z);
    if (!(Math.abs(det) > 1e-12 * scale)) {
      // Along its plane: unsure when it runs in it (p within WELD of the plane), else it misses.
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, nl = Math.hypot(nx, ny, nz);
      if (!(nl > 0) || Math.abs(sx * nx + sy * ny + sz * nz) <= WELD * nl) unsure = true;
      return false;
    }
    const f = 1 / det, u = f * (sx * hx + sy * hy + sz * hz);
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = f * (d[0] * qx + d[1] * qy + d[2] * qz), t = f * (e2x * qx + e2y * qy + e2z * qz);
    if (u < -EDGE || v < -EDGE || u + v > 1 + EDGE || t < -WELD) return false;
    if (t <= WELD) { on = true; return true; }
    if (u <= EDGE || v <= EDGE || u + v >= 1 - EDGE) { unsure = true; return false; }
    winding += det > 0 ? 1 : -1;
    parity ^= 1;
    return false;
  });
  return on ? 'on' : unsure ? 'unsure' : { winding, parity };
}

/**
 * The solid angle `b` covers seen from `p`, over 4π (its winding number: 1 inside and 0 outside whichever way the triangles turn), when no
 * ray could tell. A point at one of its corners touches it and is not inside.
 */
function windingSum(p: P3, b: readonly Tri[]): boolean {
  let total = 0;
  for (const [A, B, C] of b) {
    const ax = A.x - p.x, ay = A.y - p.y, az = A.z - p.z, bx = B.x - p.x, by = B.y - p.y, bz = B.z - p.z, cx = C.x - p.x, cy = C.y - p.y, cz = C.z - p.z;
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz), lc = Math.hypot(cx, cy, cz);
    if (la < WELD || lb < WELD || lc < WELD) return false;
    const det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const div = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    total += 2 * Math.atan2(det, div);
  }
  return Math.abs(total) / (4 * Math.PI) > 0.5;
}

/** Whether segment p-q passes through the triangle at `o` in `c` (9 numbers) inside it (not at its ends, edges or corners). */
function crosses(p: P3, q: P3, c: Float64Array, o: number): boolean {
  const ax = c[o], ay = c[o + 1], az = c[o + 2];
  const e1 = { x: c[o + 3] - ax, y: c[o + 4] - ay, z: c[o + 5] - az }, e2 = { x: c[o + 6] - ax, y: c[o + 7] - ay, z: c[o + 8] - az };
  const d = sub(q, p), h = cross(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-18) return false;
  const s = { x: p.x - ax, y: p.y - ay, z: p.z - az }, u = dot(s, h) / det;
  if (!(u > EDGE && u < 1 - EDGE)) return false;
  const k = cross(s, e1), v = dot(d, k) / det;
  if (!(v > EDGE && u + v < 1 - EDGE)) return false;
  const t = dot(e2, k) / det;
  return t > EDGE && t < 1 - EDGE;
}

/**
 * Which points are one corner (closer than WELD, by their coordinates rounded to it): a number per point, the same for those at one place,
 * and how many places there are. Open addressing over the rounded coordinates, so a dense head is welded without a string per point.
 */
export function weldOf(points: readonly P3[]): { id: Int32Array; count: number } {
  const n = points.length, id = new Int32Array(n), key = new Float64Array(3 * n);
  let size = 16;
  while (size < 2 * n) size *= 2;
  const table = new Int32Array(size).fill(-1);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(points[i].x / WELD), y = Math.round(points[i].y / WELD), z = Math.round(points[i].z / WELD);
    key[3 * i] = x; key[3 * i + 1] = y; key[3 * i + 2] = z;
    let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) & (size - 1);
    for (;;) {
      const j = table[h];
      if (j < 0) { table[h] = i; id[i] = count++; break; }
      if (key[3 * j] === x && key[3 * j + 1] === y && key[3 * j + 2] === z) { id[i] = id[j]; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return { id, count };
}

/**
 * Edges by their two welded ends, at most `most` of them (open addressing): per edge 4 a use, + 2 when its first use runs it from the lower
 * number to the higher, + 1 once a later use runs it the same way as the first (the triangles do not all turn one way).
 */
export class EdgeTable {
  private readonly lo: Int32Array;
  private readonly hi: Int32Array;
  private readonly value: Int32Array;
  private readonly mask: number;
  constructor(most: number) {
    let size = 16;
    while (size < 2 * most) size *= 2;
    this.lo = new Int32Array(size).fill(-1); this.hi = new Int32Array(size); this.value = new Int32Array(size); this.mask = size - 1;
  }
  /** One use of the edge from u to v; returns its value after it. */
  use(u: number, v: number): number {
    const a = Math.min(u, v), b = Math.max(u, v), up = u < v ? 2 : 0;
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & this.mask;
    for (;;) {
      if (this.lo[h] < 0) { this.lo[h] = a; this.hi[h] = b; return this.value[h] = 4 + up; }
      if (this.lo[h] === a && this.hi[h] === b) { const had = this.value[h]; return this.value[h] = had + 4 + ((had & 2) === up && !(had & 1) ? 1 : 0); }
      h = (h + 1) & this.mask;
    }
  }
  /** Each edge: its lower and higher end and its value. */
  each(visit: (lo: number, hi: number, value: number) => void): void {
    for (let h = 0; h < this.lo.length; h++) if (this.lo[h] >= 0) visit(this.lo[h], this.hi[h], this.value[h]);
  }
}

export function boxOf(tris: readonly Tri[]): Box {
  const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const t of tris) for (const p of t) {
    if (p.x < min.x) min.x = p.x; if (p.x > max.x) max.x = p.x; if (p.y < min.y) min.y = p.y; if (p.y > max.y) max.y = p.y; if (p.z < min.z) min.z = p.z; if (p.z > max.z) max.z = p.z;
  }
  return { min, max };
}
const meets = (a: Box, b: Box) => a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y && a.min.z <= b.max.z && b.min.z <= a.max.z;
const inBox = (p: P3, b: Box) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
const sub = (a: P3, b: P3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: P3, b: P3) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
