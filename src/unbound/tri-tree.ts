/**
 * A bounding-volume tree over triangles, so a question about one place (which triangles lie near this edge, which ones a ray from this point
 * passes) reads only the triangles near it, not all of them. 2026-12-20, round 5 (docs/claude/2026-12-20-face-skin-anchors.md "第五轮";
 * DeepSeek c609 1.3): head-apart.ts asked every corner of one piece against every triangle of the other, and a 100,800-triangle head with a
 * small closed ring bound to it took 4-5.7 s to measure.
 *
 * Built by putting the triangles in the order of where their middles lie (a Morton curve) and halving that order down to at most LEAF
 * triangles a leaf: its depth is about log2(n / LEAF), so every walk below has a fixed bound, and building it is one numeric sort.
 * Pure: flat coordinates, no three.js.
 *
 * DeepSeek c611 §2: boxes along the three axes cannot tell apart two sheets lying in parallel tilted planes (every box meets every other,
 * every middle falls in one cell), and mayTouch read every pair of their triangles: four times the triangles, sixteen times the pairs. Each
 * node now also holds a slab: the range of its corners along its own axis (the way its triangles mostly face), and two nodes whose slabs
 * lie apart along either node's axis are apart whatever their boxes say.
 */

/** Triangles a leaf holds at most. */
const LEAF = 8;

export interface TriTree {
  /** The triangles' corners, 9 numbers each (ax ay az bx by bz cx cy cz), in the tree's order. */
  readonly corners: Float64Array;
  /** Each triangle's own box, 6 numbers (min x y z, max x y z), in the tree's order. */
  readonly triBoxes: Float64Array;
  /** Each triangle's place in the input (by the tree's order). */
  readonly order: Int32Array;
  /** Each node's box: 6 numbers (min x y z, max x y z). */
  readonly boxes: Float64Array;
  /** Each node: its first triangle and how many (a leaf), or its two children (-1 - left, right) when `count` is -1. */
  readonly first: Int32Array;
  readonly count: Int32Array;
  readonly nodes: number;
  /** Each node's axis (3 numbers, length 1; all 0 when its triangles face no one way) and the range of its corners along it (2 numbers). */
  readonly axes: Float64Array;
  readonly slabs: Float64Array;
}

/** The tree over `corners` (9 numbers per triangle). */
export function triTree(corners: ArrayLike<number>): TriTree {
  const n = Math.floor(corners.length / 9), order = new Int32Array(n);
  // The triangles in the order of where their middles lie (a Morton curve over 10 bits an axis): neighbours on it lie near each other.
  let lx = Infinity, ly = Infinity, lz = Infinity, hx = -Infinity, hy = -Infinity, hz = -Infinity;
  const mid = new Float64Array(3 * n);
  for (let t = 0; t < n; t++) {
    const x = (corners[9 * t] + corners[9 * t + 3] + corners[9 * t + 6]) / 3, y = (corners[9 * t + 1] + corners[9 * t + 4] + corners[9 * t + 7]) / 3;
    const z = (corners[9 * t + 2] + corners[9 * t + 5] + corners[9 * t + 8]) / 3;
    mid[3 * t] = x; mid[3 * t + 1] = y; mid[3 * t + 2] = z;
    if (x < lx) lx = x; if (x > hx) hx = x; if (y < ly) ly = y; if (y > hy) hy = y; if (z < lz) lz = z; if (z > hz) hz = z;
  }
  const cell = (v: number, lo: number, hi: number) => (hi > lo ? Math.min(1023, Math.floor((v - lo) / (hi - lo) * 1024)) : 0);
  const spread = (v: number) => { let x = v & 1023; x = (x | (x << 16)) & 0x030000ff; x = (x | (x << 8)) & 0x0300f00f; x = (x | (x << 4)) & 0x030c30c3; return (x | (x << 2)) & 0x09249249; };
  // A key a number can hold exactly: the curve's 30 bits above the triangle's place (up to 2^23 triangles).
  const keys = new Float64Array(n);
  for (let t = 0; t < n; t++) keys[t] = ((spread(cell(mid[3 * t], lx, hx)) | (spread(cell(mid[3 * t + 1], ly, hy)) << 1) | (spread(cell(mid[3 * t + 2], lz, hz)) << 2)) >>> 0) * 8388608 + t;
  keys.sort();
  // More triangles than the key holds (no head has that many): their own order, a looser tree but the same answers.
  for (let i = 0; i < n; i++) order[i] = n < 8388608 ? keys[i] % 8388608 : i;
  // Halves of that order down to LEAF triangles: a node of n has fewer than 2n / (LEAF / 2) + 1 below it.
  const most = Math.max(1, 2 * Math.ceil(n / (LEAF >> 1)) + 1);
  const boxes = new Float64Array(6 * most), first = new Int32Array(most), count = new Int32Array(most);
  let nodes = 1;
  const stack: [number, number, number][] = [[0, n, 0]];
  while (stack.length) {
    const [from, to, node] = stack.pop()!;
    if (to - from <= LEAF) { first[node] = from; count[node] = to - from; continue; }
    const left = nodes++, right = nodes++, half = (from + to) >> 1;
    first[node] = -1 - left; count[node] = -1;
    stack.push([from, half, left], [half, to, right]);
  }
  const sorted = new Float64Array(9 * n), triBoxes = new Float64Array(6 * n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 9; k++) sorted[9 * i + k] = corners[9 * order[i] + k];
    for (let k = 0; k < 3; k++) {
      const a = sorted[9 * i + k], b = sorted[9 * i + 3 + k], c = sorted[9 * i + 6 + k];
      triBoxes[6 * i + k] = Math.min(a, b, c); triBoxes[6 * i + 3 + k] = Math.max(a, b, c);
    }
  }
  // Boxes from the leaves up: a node's children come after it.
  for (let node = nodes - 1; node >= 0; node--) {
    const o = 6 * node;
    if (count[node] >= 0) {
      for (let k = 0; k < 3; k++) { boxes[o + k] = Infinity; boxes[o + 3 + k] = -Infinity; }
      for (let i = first[node], end = i + count[node]; i < end; i++) for (let k = 0; k < 3; k++) {
        boxes[o + k] = Math.min(boxes[o + k], triBoxes[6 * i + k]); boxes[o + 3 + k] = Math.max(boxes[o + 3 + k], triBoxes[6 * i + 3 + k]);
      }
    } else {
      const a = 6 * (-1 - first[node]), b = a + 6;
      for (let k = 0; k < 3; k++) { boxes[o + k] = Math.min(boxes[a + k], boxes[b + k]); boxes[o + 3 + k] = Math.max(boxes[a + 3 + k], boxes[b + 3 + k]); }
    }
  }
  const { axes, slabs } = slabsOf(sorted, boxes, first, count, nodes);
  return { corners: sorted, triBoxes, order, boxes, first, count, nodes, axes, slabs };
}

/**
 * Each node's axis and slab. A leaf's axis is its triangles' normals added up, each turned to face the way of the first (so a sheet folded
 * on itself still has one), and its slab is exact. A node above takes its children's sums the same way, and its slab is bounded from
 * theirs (towardAxis): wider than its corners' own range at most, never narrower, so two slabs apart are always apart.
 */
function slabsOf(corners: Float64Array, boxes: Float64Array, first: Int32Array, count: Int32Array, nodes: number): { axes: Float64Array; slabs: Float64Array } {
  const axes = new Float64Array(3 * nodes), slabs = new Float64Array(2 * nodes), sums = new Float64Array(3 * nodes);
  for (let node = nodes - 1; node >= 0; node--) {
    let sx = 0, sy = 0, sz = 0;
    const add = (x: number, y: number, z: number) => { if (sx * x + sy * y + sz * z < 0) { x = -x; y = -y; z = -z; } sx += x; sy += y; sz += z; };
    if (count[node] >= 0) {
      for (let i = first[node], end = i + count[node]; i < end; i++) {
        const o = 9 * i, ux = corners[o + 3] - corners[o], uy = corners[o + 4] - corners[o + 1], uz = corners[o + 5] - corners[o + 2];
        const vx = corners[o + 6] - corners[o], vy = corners[o + 7] - corners[o + 1], vz = corners[o + 8] - corners[o + 2];
        add(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      }
    } else {
      const l = -1 - first[node];
      add(sums[3 * l], sums[3 * l + 1], sums[3 * l + 2]); add(sums[3 * l + 3], sums[3 * l + 4], sums[3 * l + 5]);
    }
    sums[3 * node] = sx; sums[3 * node + 1] = sy; sums[3 * node + 2] = sz;
    const length = Math.hypot(sx, sy, sz);
    if (!(length > 0) || !Number.isFinite(length)) { slabs[2 * node] = -Infinity; slabs[2 * node + 1] = Infinity; continue; }
    const nx = sx / length, ny = sy / length, nz = sz / length;
    axes[3 * node] = nx; axes[3 * node + 1] = ny; axes[3 * node + 2] = nz;
    let lo = Infinity, hi = -Infinity;
    if (count[node] >= 0) {
      for (let k = 9 * first[node], end = 9 * (first[node] + count[node]); k < end; k += 3) {
        const d = nx * corners[k] + ny * corners[k + 1] + nz * corners[k + 2];
        if (d < lo) lo = d; if (d > hi) hi = d;
      }
    } else {
      const l = -1 - first[node], range: [number, number] = [0, 0];
      for (const c of [l, l + 1]) { towardAxis(axes, slabs, boxes, c, nx, ny, nz, range); lo = Math.min(lo, range[0]); hi = Math.max(hi, range[1]); }
    }
    slabs[2 * node] = lo; slabs[2 * node + 1] = hi;
  }
  return { axes, slabs };
}

/**
 * Bounds of node c's corners along the unit axis n, into `out`: its box seen along n, narrowed by its own slab when it has one. Along n a
 * corner p lies at m·p + (n - m)·p, m being c's axis (turned to face n's way): the first part within c's slab, the second within its box
 * seen along n - m. Exact when the axes agree; for axes far apart, the box alone.
 */
function towardAxis(axes: Float64Array, slabs: Float64Array, boxes: Float64Array, c: number, nx: number, ny: number, nz: number, out: [number, number]): void {
  const b = 6 * c;
  let lo = boxLow(boxes, b, nx, ny, nz), hi = -boxLow(boxes, b, -nx, -ny, -nz);
  const s = axes[3 * c] * nx + axes[3 * c + 1] * ny + axes[3 * c + 2] * nz;
  if (s !== 0) {
    const turn = s < 0 ? -1 : 1, mx = turn * axes[3 * c], my = turn * axes[3 * c + 1], mz = turn * axes[3 * c + 2];
    const mlo = turn > 0 ? slabs[2 * c] : -slabs[2 * c + 1], mhi = turn > 0 ? slabs[2 * c + 1] : -slabs[2 * c];
    const dx = nx - mx, dy = ny - my, dz = nz - mz;
    lo = Math.max(lo, mlo + boxLow(boxes, b, dx, dy, dz));
    hi = Math.min(hi, mhi - boxLow(boxes, b, -dx, -dy, -dz));
  }
  out[0] = lo; out[1] = hi;
}

/** The least of d·p over the box at `b` in `boxes`. */
function boxLow(boxes: Float64Array, b: number, dx: number, dy: number, dz: number): number {
  return (dx >= 0 ? dx * boxes[b] : dx * boxes[b + 3]) + (dy >= 0 ? dy * boxes[b + 1] : dy * boxes[b + 4]) + (dz >= 0 ? dz * boxes[b + 2] : dz * boxes[b + 5]);
}

/**
 * Calls `visit` with each triangle (its place in the tree's order) whose leaf box meets the box [lo, hi]; stops as soon as `visit` returns
 * true, and returns whether it did.
 */
export function nearBox(tree: TriTree, lo: readonly number[], hi: readonly number[], visit: (i: number) => boolean): boolean {
  if (!tree.nodes) return false;
  const stack = [0], b = tree.boxes;
  while (stack.length) {
    const node = stack.pop()!, o = 6 * node;
    if (b[o] > hi[0] || b[o + 3] < lo[0] || b[o + 1] > hi[1] || b[o + 4] < lo[1] || b[o + 2] > hi[2] || b[o + 5] < lo[2]) continue;
    if (tree.count[node] < 0) { const left = -1 - tree.first[node]; stack.push(left, left + 1); continue; }
    for (let i = tree.first[node], end = i + tree.count[node]; i < end; i++) if (visit(i)) return true;
  }
  return false;
}

/**
 * Calls `visit` with each triangle whose leaf box the ray from `p` along `d` meets at a distance of at least `from` (negative: a little
 * behind `p` as well); stops as soon as `visit` returns true, and returns whether it did.
 */
export function alongRay(tree: TriTree, p: readonly number[], d: readonly number[], from: number, visit: (i: number) => boolean): boolean {
  if (!tree.nodes) return false;
  const stack = [0], b = tree.boxes;
  while (stack.length) {
    const node = stack.pop()!, o = 6 * node;
    let near = from, far = Infinity, hit = true;
    for (let k = 0; k < 3 && hit; k++) {
      if (d[k] === 0) { if (p[k] < b[o + k] || p[k] > b[o + 3 + k]) hit = false; continue; }
      let t0 = (b[o + k] - p[k]) / d[k], t1 = (b[o + 3 + k] - p[k]) / d[k];
      if (t0 > t1) { const t = t0; t0 = t1; t1 = t; }
      if (t0 > near) near = t0;
      if (t1 < far) far = t1;
      if (near > far) hit = false;
    }
    if (!hit) continue;
    if (tree.count[node] < 0) { const left = -1 - tree.first[node]; stack.push(left, left + 1); continue; }
    for (let i = tree.first[node], end = i + tree.count[node]; i < end; i++) if (visit(i)) return true;
  }
  return false;
}

/**
 * Whether a triangle of `a` and a triangle of `b` may come within `margin` of each other (touch or cross). No: for every pair, their
 * boxes lie more than `margin` apart along some axis, or one triangle lies wholly more than `margin` beyond the other's plane. Stops at
 * the first pair neither separates. Two nodes whose slabs lie more than `margin` apart along either one's axis are apart as a whole (DeepSeek
 * c611 §2). `tally` counts the pairs of nodes and of triangles read (tests count the work, not the time).
 */
export function mayTouch(a: TriTree, b: TriTree, margin: number, tally?: { nodes: number; pairs: number }): boolean {
  if (!a.nodes || !b.nodes) return false;
  const range: [number, number] = [0, 0];
  // Whether node q of Q lies more than margin beyond node p of P's slab, along P's axis.
  const slabApart = (P: TriTree, p: number, Q: TriTree, q: number) => {
    const lo = P.slabs[2 * p], hi = P.slabs[2 * p + 1];
    if (!(hi - lo < Infinity)) return false;
    towardAxis(Q.axes, Q.slabs, Q.boxes, q, P.axes[3 * p], P.axes[3 * p + 1], P.axes[3 * p + 2], range);
    return range[0] > hi + margin || range[1] < lo - margin;
  };
  const A = a.boxes, B = b.boxes, stack = [0, 0];
  const apart = (P: Float64Array, p: number, Q: Float64Array, q: number) =>
    P[p] > Q[q + 3] + margin || Q[q] > P[p + 3] + margin || P[p + 1] > Q[q + 4] + margin || Q[q + 1] > P[p + 4] + margin || P[p + 2] > Q[q + 5] + margin || Q[q + 2] > P[p + 5] + margin;
  const TA = a.triBoxes, TB = b.triBoxes;
  // Whether triangle j of Q lies wholly more than margin beyond the plane of triangle i of P (one side or the other).
  const beyond = (P: Float64Array, i: number, Q: Float64Array, j: number) => {
    const o = 9 * i, ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, m = margin * Math.hypot(nx, ny, nz);
    if (!(m > 0) && margin > 0) return false;
    let above = 0, below = 0;
    for (let k = 9 * j; k < 9 * j + 9; k += 3) {
      const d = nx * (Q[k] - P[o]) + ny * (Q[k + 1] - P[o + 1]) + nz * (Q[k + 2] - P[o + 2]);
      if (d > m) above++; else if (d < -m) below++;
    }
    return above === 3 || below === 3;
  };
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!;
    if (tally) tally.nodes++;
    if (apart(A, 6 * x, B, 6 * y) || slabApart(a, x, b, y) || slabApart(b, y, a, x)) continue;
    const leafA = a.count[x] >= 0, leafB = b.count[y] >= 0;
    if (leafA && leafB) {
      for (let i = a.first[x], ei = i + a.count[x]; i < ei; i++) {
        if (apart(TA, 6 * i, B, 6 * y)) continue;
        for (let j = b.first[y], ej = j + b.count[y]; j < ej; j++) {
          if (tally) tally.pairs++;
          if (apart(TA, 6 * i, TB, 6 * j) || beyond(a.corners, i, b.corners, j) || beyond(b.corners, j, a.corners, i)) continue;
          return true;
        }
      }
      continue;
    }
    // Split the bigger of the two (by its box's longest side), or the one that is not a leaf.
    const size = (T: Float64Array, n: number) => Math.max(T[6 * n + 3] - T[6 * n], T[6 * n + 4] - T[6 * n + 1], T[6 * n + 5] - T[6 * n + 2]);
    if (leafB || (!leafA && size(A, x) >= size(B, y))) { const l = -1 - a.first[x]; stack.push(l, y, l + 1, y); }
    else { const l = -1 - b.first[y]; stack.push(x, l, x, l + 1); }
  }
  return false;
}
