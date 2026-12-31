/**
 * Where the side of her waist is (docs/claude/2026-12-08-akimbo-plan.md), measured on her own mesh as it is drawn now, in the frame of
 * the bone that carries her waist (上半身: the spine's root, at the waist on MMD models and on the standard skeleton a VRM is driven by).
 *
 * Her surface is found by casting short rays at her triangles, not by her vertices: a low-poly coat has a vertex only every few
 * centimetres, so the nearest vertex says little about where the cloth is. Triangles count whose three vertices' heaviest bones are not
 * under an arm or the neck (arms, hands, head and hair are left out; clothes, a coat or a cloak on her body stay in: that is where a hand
 * would rest). In a band from a little above the wrist down to past the fingertips:
 *  - front to back: rays from in front and from behind (a few across her middle, a few heights) give the waist's middle and half depth;
 *  - each side, where the hand will lie (12-09, F3: fingers inside her on the wider hip): rays from outside toward her middle along the
 *    hand's own line on her side, from the wrist past the fingertips and across the hand's width (`hand.rows` × `hand.across`). Each ray
 *    keeps its first (outermost) hit; side-surface.ts lays the hand on what they found. Each hit also keeps how much of it rides her
 *    lower body (the skin weights of the bones under 下半身 / the hips, not under 上半身 / the spine) and where it sits in that bone's
 *    frame, so her idle's hip sway carries the surface under her fingers along with it every frame.
 *  - `surface`: how far out her surface reaches at the palm (the 75th percentile of the palm rows' hits), for the proportion check.
 * Too few hits (no skinned body there): null, and the caller keeps the clip as authored.
 *
 * Bone frames at rest carry no rotation on MMD models and on the standard skeleton, so the anchor bone's local axes are her rest axes:
 * `fwd` (toward the viewer), up (+y) and each side's `out` come from the arm rig (hand-rig.ts).
 * Every call counts (`waistMeasures()`): the measure is the heavy part (every vertex skinned once), done ahead in idle time (window-clips.ts).
 */
import { Matrix4, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import type { FrontHit, WaistFront } from './thumb-front';

/** One ray's hit on her side: where the hand's line crosses her surface. */
export interface SideSample {
  /** Along the hand's line (from the palm's centre toward the fingertips) and across it, anchor-local units. */
  readonly s: number; readonly u: number;
  /** How far the hand's bones must stay off her surface here (anchor-local units): the hand's half thickness at that part of it. */
  readonly clear: number;
  /** The row this hit is in (input order) and the part of the hand over it (the proportion check reads the palm's). */
  readonly row: number; readonly part: HandPart;
  /** The hit, anchor-local; the same point in the lower body bone's frame (null: no such bone); its share riding the lower body (0..1). */
  readonly p: Vector3; readonly pl: Vector3 | null; readonly w: number;
}
export interface WaistSide {
  readonly out: Vector3;
  /** How far out her surface reaches along `out` at the palm (anchor-local units). */
  readonly surface: number;
  readonly hits: number;
  /** The hand's frame on that side (anchor-local, orthonormal): `along` the hand on her side (no outward part), `across` it, `centre` (out part 0). */
  readonly along: Vector3; readonly across: Vector3; readonly centre: Vector3;
  readonly samples: readonly SideSample[];
  /** The front of her hip round her waist's axis, for the thumb (thumb-front.ts, round 7); absent when no fan was asked for. */
  readonly front?: WaistFront | null;
}
export interface WaistSection {
  /** Anchor-local height of the band's middle. */
  readonly y: number;
  /** Front to back: the middle and the half depth (along `fwd`). */
  readonly middle: number; readonly halfDepth: number;
  readonly left: WaistSide | null; readonly right: WaistSide | null;
  readonly triangles: number;
}
export type HandPart = 'wrist' | 'palm' | 'knuckle' | 'finger' | 'thumb';
export interface HandLine {
  /** The hand's direction on her side, [forward, up] in her waist's frame (its outward part comes from her surface). */
  along: readonly [number, number];
  /** Rows along the hand (anchor-local units from the palm's centre toward the fingertips) and how far the bones stay off her there. */
  rows: readonly { s: number; clear: number; part: HandPart; across: readonly number[] }[];
}
export interface WaistInput {
  meshes: readonly SkinnedMesh[];
  /** Vertices whose heaviest bone is one of these or under one of them are not her waist (her arms, her neck and head). */
  excluded: readonly Object3D[];
  anchor: Bone;
  fwd: Vector3;
  /** Each side's outward direction (anchor-local, horizontal), or null when that arm is not reached. */
  out: { left: Vector3 | null; right: Vector3 | null };
  /** Anchor-local height of the band's middle, its half height, and where the palm goes front to back (a share of the half depth). */
  y: number; band: number; ahead: number;
  hand: HandLine;
  /**
   * Her lower body: the bone that carries it on the skeleton the stage drives (下半身), and in the skinning skeleton the bones whose
   * vertices ride it (`roots` and everything under them, except what is under `not`). Absent: every hit rides 上半身.
   */
  lower?: { bone: Bone; roots: readonly Object3D[]; not: readonly Object3D[] } | null;
  /** The thumb's fan round her waist's axis (thumb-front.ts frontRays: angles from out toward her front, heights from `y`). */
  front?: { angles: readonly number[]; heights: readonly number[] } | null;
}

const MIN_SIDE_HITS = 8;
const MIN_PALM_HITS = 4;
let measures = 0;
/** How many times her waist has been measured in this process (the test seam for "the action's first frame does not measure"). */
export const waistMeasures = (): number => measures;
const quantile = (values: number[], q: number) => { values.sort((a, b) => a - b); return values[Math.min(values.length - 1, Math.max(0, Math.floor(q * (values.length - 1))))]; };

/** Her body's triangles between `low` and `high`, anchor-local (9 numbers each), and each corner's share riding her lower body (3 each). */
function bandTriangles(input: WaistInput, low: number, high: number): { tris: Float32Array; lower: Float32Array } {
  const { anchor } = input;
  anchor.updateWorldMatrix(true, false);
  const toAnchor = new Matrix4().copy(anchor.matrixWorld).invert(), v = new Vector3(), out: number[] = [], lowerOut: number[] = [];
  const memo = (test: (node: Object3D) => boolean) => {
    const known = new Map<Object3D, boolean>();
    return (bone: Object3D | undefined): boolean => {
      if (!bone) return false;
      let found = known.get(bone);
      if (found === undefined) { found = test(bone); known.set(bone, found); }
      return found;
    };
  };
  const under = (bone: Object3D, set: readonly Object3D[]) => { for (let node: Object3D | null = bone; node; node = node.parent) if (set.includes(node)) return true; return false; };
  const isExcluded = memo(bone => under(bone, input.excluded));
  const lowerSpec = input.lower;
  // Walking up from the bone: the first of `not` or `roots` met decides (the spine sits under the hips on a VRM, beside 下半身 on MMD).
  const isLower = memo(bone => {
    if (!lowerSpec) return false;
    for (let node: Object3D | null = bone; node; node = node.parent) { if (lowerSpec.not.includes(node)) return false; if (lowerSpec.roots.includes(node)) return true; }
    return false;
  });
  for (const mesh of input.meshes) {
    const geometry = mesh.geometry, position = geometry?.getAttribute('position'), index = geometry?.getAttribute('skinIndex'), weight = geometry?.getAttribute('skinWeight');
    if (!position || !index || !weight || !mesh.skeleton) continue;
    mesh.updateWorldMatrix(true, false);
    for (const bone of mesh.skeleton.bones) bone.updateWorldMatrix(true, false);
    const placed = new Float32Array(position.count * 3), body = new Uint8Array(position.count), lowerShare = new Float32Array(position.count);
    const toLocal = new Matrix4().multiplyMatrices(toAnchor, mesh.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      let best = -1, heaviest = 0, total = 0, low = 0;
      for (let k = 0; k < index.itemSize; k++) {
        const w = weight.getComponent(i, k), b = index.getComponent(i, k);
        if (w > heaviest) { heaviest = w; best = b; }
        if (w > 0) { total += w; if (isLower(mesh.skeleton.bones[b])) low += w; }
      }
      if (best < 0 || isExcluded(mesh.skeleton.bones[best])) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(toLocal);
      if (!Number.isFinite(v.x + v.y + v.z)) continue;
      body[i] = 1; placed[i * 3] = v.x; placed[i * 3 + 1] = v.y; placed[i * 3 + 2] = v.z; lowerShare[i] = total > 0 ? low / total : 0;
    }
    const order = geometry.index, count = order ? order.count : position.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const a = order ? order.getX(t) : t, b = order ? order.getX(t + 1) : t + 1, c = order ? order.getX(t + 2) : t + 2;
      if (!body[a] || !body[b] || !body[c]) continue;
      const ya = placed[a * 3 + 1], yb = placed[b * 3 + 1], yc = placed[c * 3 + 1];
      if (Math.max(ya, yb, yc) < low || Math.min(ya, yb, yc) > high) continue;
      for (const k of [a, b, c]) { out.push(placed[k * 3], placed[k * 3 + 1], placed[k * 3 + 2]); lowerOut.push(lowerShare[k]); }
    }
  }
  return { tris: Float32Array.from(out), lower: Float32Array.from(lowerOut) };
}

const e1 = new Vector3(), e2 = new Vector3(), p = new Vector3(), s = new Vector3(), q = new Vector3();
/** Where a ray met a triangle: its index and the barycentric weights of its second and third corners. */
export interface RayHit { tri: number; b: number; c: number }
/** The smallest distance along `dir` from `origin` at which the ray meets a triangle (both faces), or null; `hit` gets which and where. */
function firstHit(tris: Float32Array, origin: Vector3, dir: Vector3, maxT: number, hit?: RayHit): number | null {
  let best: number | null = null;
  for (let i = 0; i < tris.length; i += 9) {
    e1.set(tris[i + 3] - tris[i], tris[i + 4] - tris[i + 1], tris[i + 5] - tris[i + 2]);
    e2.set(tris[i + 6] - tris[i], tris[i + 7] - tris[i + 1], tris[i + 8] - tris[i + 2]);
    p.crossVectors(dir, e2);
    const det = e1.dot(p);
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    s.set(origin.x - tris[i], origin.y - tris[i + 1], origin.z - tris[i + 2]);
    const u = s.dot(p) * inv;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const w = dir.dot(q) * inv;
    if (w < 0 || u + w > 1) continue;
    const t = e2.dot(q) * inv;
    // The outermost layer: the first thing the ray meets coming from outside her (a coat over a sweater: the coat).
    if (t >= 0 && t <= maxT && (best === null || t < best)) { best = t; if (hit) { hit.tri = i / 9; hit.b = u; hit.c = w; } }
  }
  return best;
}

/** Null when too little of her body is at that height (a model without a skinned body there). */
export function measureWaist(input: WaistInput): WaistSection | null {
  measures++;
  const up = new Vector3(0, 1, 0), fwd = input.fwd.clone().normalize();
  const line = new Vector3(input.hand.along[0], input.hand.along[1], 0);
  if (!(line.lengthSq() > 1e-9) || !input.hand.rows.length) return null;
  // The band: the front-to-back rays' and every row of the hand's (the hand's line goes down from the palm to past the fingertips).
  const reach = Math.max(...input.hand.rows.map(row => Math.abs(row.s) + Math.max(0, ...row.across.map(Math.abs))));
  const fanHeights = input.front?.heights ?? [];
  const low = Math.min(input.y - input.band, input.y - reach, ...fanHeights.map(h => input.y + h)), high = Math.max(input.y + input.band, input.y + reach, ...fanHeights.map(h => input.y + h));
  const { tris, lower } = bandTriangles(input, low, high);
  if (tris.length < 9 * 4) return null;
  let extent = 0;
  for (let i = 0; i < tris.length; i += 3) extent = Math.max(extent, Math.abs(tris[i]), Math.abs(tris[i + 1] - input.y), Math.abs(tris[i + 2]));
  const far = 2 * extent + 1, origin = new Vector3(), dir = new Vector3();
  // Front to back: across her middle (a third of her width each way) and up and down the band.
  const across = new Vector3().crossVectors(up, fwd).normalize(), fronts: number[] = [], backs: number[] = [];
  for (const x of [-0.3, -0.15, 0, 0.15, 0.3]) for (const dy of [-0.5, 0, 0.5]) {
    const base = new Vector3().addScaledVector(across, x * extent).addScaledVector(up, input.y + dy * input.band);
    const hitFront = firstHit(tris, origin.copy(base).addScaledVector(fwd, far), dir.copy(fwd).negate(), 2 * far);
    if (hitFront !== null) fronts.push(far - hitFront);
    const hitBack = firstHit(tris, origin.copy(base).addScaledVector(fwd, -far), dir.copy(fwd), 2 * far);
    if (hitBack !== null) backs.push(hitBack - far);
  }
  if (fronts.length < 3 || backs.length < 3) return null;
  const front = quantile(fronts, 0.5), back = quantile(backs, 0.5);
  if (!(front > back)) return null;
  const middle = (front + back) / 2, halfDepth = (front - back) / 2, palmAt = middle + input.ahead * halfDepth;
  const lowerBone = input.lower?.bone ?? null;
  let toLower: Matrix4 | null = null;
  if (lowerBone) {
    lowerBone.updateWorldMatrix(true, false);
    toLower = new Matrix4().copy(lowerBone.matrixWorld).invert().multiply(input.anchor.matrixWorld);
  }
  const hit: RayHit = { tri: 0, b: 0, c: 0 };
  const side = (outIn: Vector3 | null): WaistSide | null => {
    if (!outIn) return null;
    // The hand's frame on this side, orthonormal: out, the hand's line on her side (no outward part), and across the hand.
    const out = outIn.clone().normalize();
    const along = new Vector3().addScaledVector(fwd, line.x).addScaledVector(up, line.y);
    along.addScaledVector(out, -along.dot(out)).normalize();
    const acrossHand = new Vector3().crossVectors(out, along).normalize();
    const centre = new Vector3().addScaledVector(up, input.y).addScaledVector(fwd, palmAt);
    centre.addScaledVector(out, -centre.dot(out));
    const samples: SideSample[] = [], palmHits: number[] = [];
    input.hand.rows.forEach((row, r) => {
      for (const u of row.across) {
        origin.copy(centre).addScaledVector(along, row.s).addScaledVector(acrossHand, u).addScaledVector(out, far);
        const t = firstHit(tris, origin, dir.copy(out).negate(), far, hit);
        if (t === null) continue;
        const point = origin.clone().addScaledVector(out, -t);
        const w = (1 - hit.b - hit.c) * lower[hit.tri * 3] + hit.b * lower[hit.tri * 3 + 1] + hit.c * lower[hit.tri * 3 + 2];
        samples.push({ s: row.s, u, clear: row.clear, row: r, part: row.part, p: point, pl: toLower ? point.clone().applyMatrix4(toLower) : null,
          w: Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : 0 });
        if (row.part === 'palm') palmHits.push(far - t);
      }
    });
    if (samples.length < MIN_SIDE_HITS || palmHits.length < MIN_PALM_HITS) return null;
    return { out, surface: quantile(palmHits, 0.75), hits: samples.length, along, across: acrossHand, centre, samples, front: fan(out) };
  };
  // The thumb's fan (thumb-front.ts): from her waist's axis (her middle front to back, her centre across) out at each angle from her
  // side toward her front, each ray coming in to the axis and keeping its first hit.
  const axis = new Vector3().addScaledVector(up, input.y).addScaledVector(fwd, middle);
  const fan = (out: Vector3): WaistFront | null => {
    const rays = input.front;
    if (!rays || !rays.angles.length || !rays.heights.length) return null;
    const ahead = fwd.clone().addScaledVector(out, -fwd.dot(out)).setY(0).normalize(), ray = new Vector3(), hits: FrontHit[] = [];
    const base = axis.clone().addScaledVector(out, -axis.dot(out));
    rays.angles.forEach((angle, a) => rays.heights.forEach((h, k) => {
      ray.copy(out).multiplyScalar(Math.cos(angle)).addScaledVector(ahead, Math.sin(angle));
      origin.copy(base).addScaledVector(up, h).addScaledVector(ray, far);
      const t = firstHit(tris, origin, dir.copy(ray).negate(), far, hit);
      if (t === null) return;
      const point = origin.clone().addScaledVector(ray, -t);
      const w = (1 - hit.b - hit.c) * lower[hit.tri * 3] + hit.b * lower[hit.tri * 3 + 1] + hit.c * lower[hit.tri * 3 + 2];
      hits.push({ a, h: k, p: point, pl: toLower ? point.clone().applyMatrix4(toLower) : null, w: Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : 0 });
    }));
    return hits.length ? { axis: base, fwd: ahead, out, angles: rays.angles, heights: rays.heights, hits } : null;
  };
  return { y: input.y, middle, halfDepth, left: side(input.out.left), right: side(input.out.right), triangles: tris.length / 9 };
}
