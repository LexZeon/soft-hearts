/**
 * I-281 step 2. A blink that
 * sinks far past shut (read under `reshapeBelow` by step 1) was shaped by its author for that overshoot: scaled down to shut at 1, its
 * lids meet bulging and its liner floats above the seam. Such a blink is reshaped instead, from the eye openings step 1 reads
 * (./lid-closing.ts): at a full blink the upper lid's margin lands just past the lower lid's shut margin, the lid above it follows by the
 * same share, and a liner or lash layer is laid flat along the seam in front of the shut skin. Pure: the face's numbers in, new
 * full-weight offsets out; the caller writes them into the model's targets in memory (src/unbound/model/lid-closing.ts). It reproduces
 * the hand fix of One the owner approved (I-280, .local/one-fix/fix2.ts, which used one model's vertex numbers and UV rows) without them.
 *
 * Per eye (openings that overlap across x; a vertex belongs to the nearest eye; W: the widest upper margin's reach; every length below
 * is a share of W):
 * - the edge the lid closes onto: the lower margin itself where it is drawn (its shut polyline), never above the seam, a cubic through
 *   the lower margin's shut points; past the corners the seam alone. The seam is what the open lower margin's ends are extended along.
 * - an opening's own group (skin, eye white): each upper-margin vertex keeps the share of its whole offset (dx, dy and dz alike, so the
 *   author's sideways slide stays; the hand fix zeroed it) at which it lands `under` below the edge at the x it lands on (bisected: the
 *   edge has corners where the margin meets the seam); every other lowered vertex above the lower margin keeps the share of its two
 *   nearest upper-margin vertices.
 * - every other group (liner, lashes): a vertex lowered with the lid (by over step 1's lidShare of the face's largest drop), from
 *   `linerBelow` under the open upper margin to `linerReach` above it, is laid on the edge plus its height above the margin squeezed to
 *   `squeeze` (at most `linerMax`), `lift` in front of the shut skin where that skin is near its own shut depth (`linerDepth`); other
 *   lowered vertices above the lower margin keep their share as above.
 * Not reshaped (null, the caller scales as step 1 does): not read, read at or above `reshapeBelow`, a lower margin a cubic does not follow
 * (`seamFit`), or a result that does not itself read as shut at about 1 (`selfCheckFrom` .. `selfCheckTo`, read again by step 1).
 */
import { LID_CLOSING, readLids, type EyeOpening, type LidClosing, type LidClosingFace } from './lid-closing';

export interface LidReshapeFace extends LidClosingFace {
  /** The blink's sideways and depth offsets at full weight. */
  blinkDx(vertex: number): number;
  blinkDz(vertex: number): number;
}

export const LID_RESHAPE = {
  /** Reshaped when step 1 reads under this; above it the blink is only scaled (a small overshoot keeps its author's shape). */
  reshapeBelow: 0.9,
  /** Shares of W: how far the shut upper margin overlaps the lower one; how far the laid liner sits in front of the shut skin. */
  under: 0.007, lift: 0.007,
  /** The liner: its height above the open margin squeezed to this share, at most `linerMax`; laid when from `linerBelow` under the open
   *  margin to `linerReach` above it. */
  squeeze: 1 / 3, linerMax: 0.037, linerBelow: 0.25, linerReach: 0.6,
  /** The liner is laid on the shut skin only where that skin is within this of the liner's own shut depth (a wing drawn out past the
   *  face's outline keeps its own depth instead of being pressed onto the side of the head). */
  linerDepth: 0.3,
  /** An eye's vertices: across x within this share of W beyond its openings. */
  reach: 0.5,
  /** Lowered by less than this share of W: not part of the lid, left as it is. */
  still: 0.002,
  /** The lower margin's shut points may sit this far (share of W) from the fitted seam. */
  seamFit: 0.05,
  /** The reshaped face must read shut between these (it lands `under` past the seam, so a little under 1). */
  selfCheckFrom: 0.95, selfCheckTo: 1.05,
} as const;

/** The knobs, any values (tests and investigations try others). */
export type LidReshapeKnobs = { readonly [K in keyof typeof LID_RESHAPE]: number };

export interface LidReshape {
  /** New full-weight offsets for every vertex (unchanged where the lid is not). */
  readonly dx: Float32Array;
  readonly dy: Float32Array;
  readonly dz: Float32Array;
  /** Per vertex, the share of its normal's offset kept (1: unchanged). */
  readonly keep: Float32Array;
  /** Vertices given a new offset. */
  readonly moved: number;
}

export interface LidReshaping {
  /** What step 1 read. */
  readonly closing: LidClosing;
  readonly reshape: LidReshape | null;
  readonly why: 'reshaped' | 'unread' | 'not-needed' | 'seam' | 'self-check';
  /** The reshaped face read again (the self-check), when one was made. */
  readonly after?: LidClosing;
}

interface Shape {
  /** The smooth seam (a cubic through the lower margin's shut points; straight on past them). */
  seam(x: number): number;
  /** Where the shut upper margin lands: `under` below the seam, or below the lower margin itself where it dips under the seam. */
  edgeY(x: number): number;
  openEdgeY(x: number): number;
  lowArc(x: number): number;
  /** The upper margin: each vertex's open place and the share of its drop it keeps. */
  readonly anchors: readonly { x: number; y: number; keep: number }[];
}

/** Reshapes the face's blink when it sinks far past shut (see the file comment). `read`: step 1's reading of this face, when at hand. */
export function reshapeLids(face: LidReshapeFace, knobs: LidReshapeKnobs = LID_RESHAPE, read = readLids(face)): LidReshaping {
  const closing = read.closing;
  if (closing.point === null) return { closing, reshape: null, why: 'unread' };
  if (closing.point >= knobs.reshapeBelow) return { closing, reshape: null, why: 'not-needed' };
  const n = face.count, index = face.index, groups = face.groups?.length ? face.groups : [{ start: 0, count: index.length }];
  const dx = new Float32Array(n), dy = new Float32Array(n), dz = new Float32Array(n), keep = new Float32Array(n).fill(1);
  for (let v = 0; v < n; v++) { dx[v] = face.blinkDx(v); dy[v] = face.blinkDy(v); dz[v] = face.blinkDz(v); }
  const groupOf = new Int32Array(n).fill(-1);
  let down = 0;
  groups.forEach((group, g) => {
    for (let i = Math.max(0, group.start); i < Math.min(index.length, group.start + group.count); i++) {
      const v = index[i]; if (groupOf[v] < 0) groupOf[v] = g;
      if (dy[v] < down) down = dy[v];
    }
  });
  // Eyes: openings overlapping across x.
  const eyes: { openings: EyeOpening[]; x0: number; x1: number }[] = [];
  for (const o of [...read.openings].sort((a, b) => a.x0 - b.x0)) {
    const eye = eyes.find(e => o.x0 <= e.x1 && o.x1 >= e.x0);
    if (eye) { eye.openings.push(o); eye.x0 = Math.min(eye.x0, o.x0); eye.x1 = Math.max(eye.x1, o.x1); } else eyes.push({ openings: [o], x0: o.x0, x1: o.x1 });
  }
  const widths = eyes.map(e => Math.max(...e.openings.map(o => o.x1 - o.x0)));
  // Each vertex's eye: the nearest across x (the skin between the eyes is lowered with the lids too, and follows them).
  const eyeOf = new Int32Array(n).fill(-1), beyond = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    let best = Infinity;
    eyes.forEach((e, i) => { const x = face.x(v), off = Math.max(0, e.x0 - x, x - e.x1); if (off < best) { best = off; eyeOf[v] = i; } });
    beyond[v] = best;
  }
  const openingGroups = new Set(read.openings.map(o => o.group));
  let moved = 0;
  const share = (v: number, k: number) => { dx[v] *= k; dy[v] *= k; dz[v] *= k; keep[v] = k; moved++; };
  const follow = (v: number, shape: Shape, W: number) => { // a lowered vertex above the lower margin keeps its nearest margin's share
    if (dy[v] < -knobs.still * W && face.y(v) > shape.lowArc(face.x(v)) + 1e-4 * W) share(v, blend(shape.anchors, face.x(v), face.y(v)));
  };
  for (let e = 0; e < eyes.length; e++) {
    const eye = eyes[e], W = widths[e], weld = 1e-4 * W;
    const shapes = new Map<number, Shape>();
    for (const o of eye.openings) {
      const shape = shapeOf(o, face, knobs.under * W);
      if (!shape || seamOff(o, face, shape) > knobs.seamFit * W) return { closing, reshape: null, why: 'seam' };
      if (!shapes.has(o.group)) shapes.set(o.group, shape);
    }
    const ref = eye.openings.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a)), refShape = shapes.get(ref.group)!;
    // Only a layer that reaches down to the lid's margin is laid flat on it (a liner, a lash). One wholly above the open margin (a brow, a
    // double-lid line, a decal) is a feature of its own: it follows the lid, and is not pressed onto the seam.
    const onLid = new Set<number>();
    for (let v = 0; v < n; v++) {
      const g = groupOf[v];
      if (eyeOf[v] !== e || g < 0 || openingGroups.has(g) || beyond[v] > knobs.reach * W) continue;
      const h = face.y(v) - refShape.openEdgeY(face.x(v));
      if (h <= 0 && h >= -knobs.linerBelow * W) onLid.add(g);
    }
    // The lid's own groups: the margin keeps the share of its motion that lands it on the seam, the rest above the lower margin follows.
    for (let v = 0; v < n; v++) {
      if (eyeOf[v] !== e || !openingGroups.has(groupOf[v])) continue;
      const shape = shapes.get(groupOf[v]) ?? refShape, x = face.x(v), y = face.y(v);
      const on = shapes.has(groupOf[v]) ? shape.anchors.find(a => Math.abs(a.x - x) <= weld && Math.abs(a.y - y) <= weld) : undefined;
      if (on) share(v, on.keep); else follow(v, shape, W);
    }
    // Every other group: the liner laid along the seam in front of the shut lid; the rest follows.
    const front = facing(face, groups[ref.group], eyeOf, e), shut = shutTriangles(face, groups, openingGroups, eyeOf, e, dx, dy, dz);
    for (let v = 0; v < n; v++) {
      if (eyeOf[v] !== e || groupOf[v] < 0 || openingGroups.has(groupOf[v])) continue;
      const x = face.x(v), y = face.y(v), h = y - refShape.openEdgeY(x);
      if (onLid.has(groupOf[v]) && beyond[v] <= knobs.reach * W && dy[v] < LID_CLOSING.lidShare * down && h >= -knobs.linerBelow * W && h <= knobs.linerReach * W) {
        const k = blend(refShape.anchors, x, y), landX = x + k * dx[v], at = refShape.edgeY(landX) + Math.min(Math.max(0, h) * knobs.squeeze, knobs.linerMax * W);
        const own = face.z(v) + k * dz[v], skin = surfaceZ(shut, front, landX, at);
        const z = skin === null || Math.abs(skin + front * knobs.lift * W - own) > knobs.linerDepth * W ? own : skin + front * knobs.lift * W;
        keep[v] = k; dx[v] = landX - x; dy[v] = at - y; dz[v] = z - face.z(v); moved++;
      } else follow(v, refShape, W);
    }
  }
  const after = readLids({ count: n, index, groups: face.groups, x: face.x, y: face.y, z: face.z, blinkDx: v => dx[v], blinkDy: v => dy[v] });
  const points = after.openings.map(o => o.point).filter((p): p is number => p !== null);
  if (!points.length || points.some(p => p < knobs.selfCheckFrom || p > knobs.selfCheckTo)) return { closing, reshape: null, why: 'self-check', after: after.closing };
  return { closing, reshape: { dx, dy, dz, keep, moved }, why: 'reshaped', after: after.closing };
}

/** An opening's seam (its lower margin, shut), its open margins as y(x), and its upper margin's shares: the share of its own motion
 *  (sideways, down and in depth alike, so the lid keeps its author's path) that lands each upper-margin vertex on the edge. */
function shapeOf(o: EyeOpening, face: LidReshapeFace, under: number): Shape | null {
  const shut = o.lower.map(v => [face.x(v) + face.blinkDx(v), face.y(v) + face.blinkDy(v)] as const), seam = cubicThrough(shut);
  if (!seam) return null;
  const margin = lineThrough(shut), lo = Math.min(...shut.map(p => p[0])), hi = Math.max(...shut.map(p => p[0]));
  const edgeY = (x: number) => (x >= lo && x <= hi ? Math.min(seam(x), margin(x)) : seam(x)) - under;
  const anchors = o.upper.map(v => {
    const x = face.x(v), y = face.y(v), d = face.blinkDy(v), s = face.blinkDx(v);
    // The share at which it first reaches the edge under where it then is (it slides sideways, so the edge under it moves): bisected.
    const above = (k: number) => y + k * d > edgeY(x + k * s);
    let lo = 0, hi = 1;
    if (d < 0 && !above(1)) { if (!above(0)) hi = 0; else for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (above(m)) lo = m; else hi = m; } }
    return { x, y, keep: hi };
  });
  const open = lineThrough(o.upper.map(v => [face.x(v), face.y(v)])), ux0 = face.x(o.upper[0]), ux1 = face.x(o.upper[o.upper.length - 1]);
  // Past the corners the open margin goes on along the seam's line (where a liner's tail runs on past the eye).
  const openEdgeY = (x: number) => (x < ux0 ? open(ux0) + seam(x) - seam(ux0) : x > ux1 ? open(ux1) + seam(x) - seam(ux1) : open(x));
  return { seam, edgeY, anchors, openEdgeY, lowArc: lineThrough(o.lower.map(v => [face.x(v), face.y(v)])) };
}

/** How far the lower margin's shut points sit from the seam fitted through them. */
function seamOff(o: EyeOpening, face: LidReshapeFace, shape: Shape): number {
  return Math.max(...o.lower.map(v => Math.abs(shape.seam(face.x(v) + face.blinkDx(v)) - face.y(v) - face.blinkDy(v))));
}

/** Least-squares cubic through points (x, y); straight on past the ends; null with too few distinct x. */
export function cubicThrough(points: readonly (readonly [number, number])[]): ((x: number) => number) | null {
  if (points.length < 4) return null;
  const xs = points.map(p => p[0]), lo = Math.min(...xs), hi = Math.max(...xs), mid = (lo + hi) / 2, half = (hi - lo) / 2;
  if (!(half > 0)) return null;
  const t = (x: number) => (x - mid) / half, A = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), b = [0, 0, 0, 0];
  for (const [x, y] of points) { const q = [1, t(x), t(x) ** 2, t(x) ** 3]; for (let i = 0; i < 4; i++) { b[i] += q[i] * y; for (let j = 0; j < 4; j++) A[i][j] += q[i] * q[j]; } }
  for (let i = 0; i < 4; i++) {
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let r = i + 1; r < 4; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < 4; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const a = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < 4; c++) s -= A[i][c] * a[c]; a[i] = s / A[i][i]; }
  if (!a.every(Number.isFinite)) return null;
  const poly = (x: number) => a[0] + a[1] * t(x) + a[2] * t(x) ** 2 + a[3] * t(x) ** 3;
  const slope = (x: number) => (a[1] + 2 * a[2] * t(x) + 3 * a[3] * t(x) ** 2) / half;
  return x => (x < lo ? poly(lo) + slope(lo) * (x - lo) : x > hi ? poly(hi) + slope(hi) * (x - hi) : poly(x));
}

/** Points (x, y) as y(x), straight between neighbours by x, level past the ends. */
function lineThrough(points: readonly (readonly [number, number])[]): (x: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  return x => {
    if (x <= p[0][0]) return p[0][1];
    for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const s = p[i][0] - p[i - 1][0]; return s > 0 ? p[i - 1][1] + (x - p[i - 1][0]) * (p[i][1] - p[i - 1][1]) / s : p[i][1]; }
    return p[p.length - 1][1];
  };
}

/** The share kept at (x, y): its two nearest upper-margin vertices, nearer counting more. */
function blend(anchors: Shape['anchors'], x: number, y: number): number {
  let a = -1, b = -1, da = Infinity, db = Infinity;
  anchors.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (d < da) { b = a; db = da; a = i; da = d; } else if (d < db) { b = i; db = d; } });
  if (a < 0) return 1;
  if (b < 0 || da < 1e-12) return anchors[a].keep;
  return (anchors[a].keep / da + anchors[b].keep / db) / (1 / da + 1 / db);
}

/** Which way the face looks along z: the sign of the eye's skin triangles' summed normals (counter-clockwise is the front, as glTF). */
function facing(face: LidReshapeFace, group: { start: number; count: number }, eyeOf: Int32Array, eye: number): 1 | -1 {
  const index = face.index; let sum = 0;
  for (let t = Math.max(0, group.start); t + 2 < Math.min(index.length, group.start + group.count); t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (eyeOf[a] !== eye) continue;
    sum += (face.x(b) - face.x(a)) * (face.y(c) - face.y(a)) - (face.y(b) - face.y(a)) * (face.x(c) - face.x(a));
  }
  return sum < 0 ? -1 : 1;
}

/** The eye's lid triangles (the opening groups'), shut: three corners' x, y, z each. */
function shutTriangles(face: LidReshapeFace, groups: readonly { start: number; count: number }[], openingGroups: ReadonlySet<number>, eyeOf: Int32Array, eye: number, dx: Float32Array, dy: Float32Array, dz: Float32Array): Float64Array {
  const index = face.index, out: number[] = [];
  groups.forEach((group, g) => {
    if (!openingGroups.has(g)) return;
    for (let t = Math.max(0, group.start); t + 2 < Math.min(index.length, group.start + group.count); t += 3) {
      if (eyeOf[index[t]] !== eye) continue;
      for (let c = 0; c < 3; c++) { const v = index[t + c]; out.push(face.x(v) + dx[v], face.y(v) + dy[v], face.z(v) + dz[v]); }
    }
  });
  return Float64Array.from(out);
}

/** The shut lid's depth at (x, y): the frontmost triangle over it; null where none is. */
function surfaceZ(tri: Float64Array, front: 1 | -1, x: number, y: number): number | null {
  let best: number | null = null;
  for (let t = 0; t < tri.length; t += 9) {
    const ax = tri[t], ay = tri[t + 1], bx = tri[t + 3], by = tri[t + 4], cx = tri[t + 6], cy = tri[t + 7];
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-14) continue;
    const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, w = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area, s = 1 - u - w;
    if (u < -1e-9 || w < -1e-9 || s < -1e-9) continue;
    const z = u * tri[t + 2] + w * tri[t + 5] + s * tri[t + 8];
    if (best === null || front * z > front * best) best = z;
  }
  return best;
}
