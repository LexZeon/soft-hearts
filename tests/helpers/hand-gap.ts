// How far each part of each hand's own drawn mesh is off her, as drawn on this frame (akimbo round 7, DeepSeek AKIMBO6 F33/F34): for the
// palm and each digit, the nearest of its vertices to her surface (arms and head left out). Measured from the mesh alone, independent of
// src/initiative/hand-thickness.ts: the round-six bounds added the whole palm's thickness, read by the code under test, to every finger,
// and so let One's little finger hang 0.525 palm lengths off her while its own knuckle was not raised at all.
//
// AKIMBO8 F40: with `signed` parts asked for and an outward direction per side, each of those parts' vertices also gets a sign by
// counting the surface crossings on a ray from it outward (an odd count: it is inside her). The part's `signed` is its most negative
// vertex (the deepest inside), in world units; the nearest-vertex `gap` above is unsigned.
import { Ray, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { fingerPartOfName } from '../../shared/foundation/universal-skeleton';
import { contactBody } from '../../src/unbound/window-mode/window-clips';
import { StandardBody } from '../../src/unbound/model/standard-body';

export const HAND_PARTS = ['palm', 'thumb', 'index', 'middle', 'ring', 'little'] as const;
export type HandPart = typeof HAND_PARTS[number];
/** Per part, the nearest of its vertices to her surface (world units; Infinity: none near her), its vertex count, and (when asked) the
 * most negative signed distance among them (world units; -Infinity: no inside vertex; NaN: not asked). */
export type HandGap = Record<HandPart, { gap: number; count: number; signed: number }>;
export interface HandGapOptions {
  /** Outward direction on each side (left, right): for the signed distance, a ray from the vertex this way. */
  outward: [Vector3, Vector3];
  /** The parts whose signed distance is wanted (others keep `signed: NaN`). */
  signed: readonly HandPart[];
}

/** The figure's mesh from one of its bones. */
export function figureMesh(bone: Object3D): SkinnedMesh {
  let n: Object3D | null = bone;
  while (n && !(n as SkinnedMesh).isSkinnedMesh) n = n.parent;
  if (!n) throw Error('no figure mesh');
  return n as SkinnedMesh;
}

/** Both hands ([left, right]) of the figure `mesh` (a VRM's drawn meshes are found from it). */
export function handGaps(mesh: SkinnedMesh, options?: HandGapOptions): [HandGap, HandGap] {
  const body = contactBody(mesh);
  if (!body) throw Error('no body');
  const std = StandardBody.ofMesh(mesh);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const wrists = (std ? [std.model.bone('wristLeft'), std.model.bone('wristRight')] : [mesh.skeleton.bones.find(b => b.name === '左手首'), mesh.skeleton.bones.find(b => b.name === '右手首')]) as (Object3D | undefined)[];
  const partOf = (b: Object3D | undefined): [0 | 1, HandPart] | null => {
    let part: HandPart | null = null;
    for (let n: Object3D | null | undefined = b; n; n = n.parent) {
      const side = wrists.indexOf(n);
      if (side >= 0) return [side as 0 | 1, part ?? 'palm'];
      const finger = fingerPartOfName(n.name)?.finger;
      if (!part && finger) part = finger as HandPart;
    }
    return null;
  };
  const hands: { p: Vector3; side: 0 | 1; part: HandPart }[] = [], tris: number[] = [];
  for (const m of body.meshes as SkinnedMesh[]) {
    const g = m.geometry, pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    if (!pos || !si || !sw) continue;
    m.updateMatrixWorld(true);
    const placed: Vector3[] = [], ok: boolean[] = [];
    for (let i = 0; i < pos.count; i++) {
      let k0 = -1, w0 = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > w0) { w0 = w; k0 = si.getComponent(i, k); } }
      const b = m.skeleton.bones[k0] as Bone | undefined, v = m.getVertexPosition(i, new Vector3()); m.localToWorld(v);
      placed.push(v);
      ok.push(!body.excluded.some(x => { for (let n: Object3D | null | undefined = b; n; n = n.parent) if (n === x) return true; return false; }));
      const hand = partOf(b);
      if (hand) hands.push({ p: v, side: hand[0], part: hand[1] });
    }
    const index = g.index, count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const ia = index ? index.getX(t) : t, ib = index ? index.getX(t + 1) : t + 1, ic = index ? index.getX(t + 2) : t + 2;
      if (ok[ia] && ok[ib] && ok[ic]) tris.push(...placed[ia].toArray(), ...placed[ib].toArray(), ...placed[ic].toArray());
    }
  }
  // Each triangle's bounding sphere: a vertex skips a triangle that cannot beat the distance it is after (its own, when it is signed;
  // the part's best so far otherwise, which is all the unsigned nearest needs).
  const n = tris.length / 9, centres = new Float32Array(n * 3), radii = new Float32Array(n);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), q = new Vector3(), centre = new Vector3();
  for (let t = 0; t < n; t++) {
    a.fromArray(tris, t * 9); b.fromArray(tris, t * 9 + 3); c.fromArray(tris, t * 9 + 6);
    centre.copy(a).add(b).add(c).divideScalar(3).toArray(centres, t * 3);
    radii[t] = Math.max(centre.distanceTo(a), centre.distanceTo(b), centre.distanceTo(c));
  }
  const empty = (): HandGap => Object.fromEntries(HAND_PARTS.map(p => [p, { gap: Infinity, count: 0, signed: NaN }])) as HandGap;
  const result: [HandGap, HandGap] = [empty(), empty()];
  const ray = new Ray(), hit = new Vector3(), want = new Set(options?.signed ?? []);
  for (const h of hands) {
    const r = result[h.side][h.part];
    r.count++;
    const signedPart = !!options && want.has(h.part);
    // A signed part needs this vertex's own nearest distance, not the part's best so far (the sign is per vertex: an inside vertex
    // 0.02 in must be measured even when another vertex touches at 0).
    let best = signedPart ? Infinity : r.gap;
    for (let t = 0; t < n; t++) {
      centre.fromArray(centres, t * 3);
      if (centre.distanceTo(h.p) - radii[t] >= best) continue;
      a.fromArray(tris, t * 9); b.fromArray(tris, t * 9 + 3); c.fromArray(tris, t * 9 + 6);
      best = Math.min(best, closestOnTriangle(h.p, a, b, c, q).distanceTo(h.p));
    }
    r.gap = Math.min(r.gap, best);
    if (!signedPart) continue;
    // A ray outward from the vertex crosses her surface an odd number of times when it starts inside her; the part's signed value is
    // the most negative of these (its deepest vertex).
    if (r.signed !== r.signed) r.signed = Infinity; // NaN: first signed vertex of this part
    ray.set(h.p, options.outward[h.side]);
    let crossings = 0;
    for (let t = 0; t < n; t++) {
      a.fromArray(tris, t * 9); b.fromArray(tris, t * 9 + 3); c.fromArray(tris, t * 9 + 6);
      if (ray.intersectTriangle(a, b, c, false, hit)) crossings++;
    }
    r.signed = Math.min(r.signed, crossings % 2 ? -best : best);
  }
  return result;
}

/** The closest point of triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
function closestOnTriangle(p: Vector3, a: Vector3, b: Vector3, c: Vector3, out: Vector3): Vector3 {
  const ab = b.clone().sub(a), ac = c.clone().sub(a), ap = p.clone().sub(a);
  const d1 = ab.dot(ap), d2 = ac.dot(ap);
  if (d1 <= 0 && d2 <= 0) return out.copy(a);
  const bp = p.clone().sub(b), d3 = ab.dot(bp), d4 = ac.dot(bp);
  if (d3 >= 0 && d4 <= d3) return out.copy(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return out.copy(a).addScaledVector(ab, d1 / (d1 - d3));
  const cp = p.clone().sub(c), d5 = ab.dot(cp), d6 = ac.dot(cp);
  if (d6 >= 0 && d5 <= d6) return out.copy(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return out.copy(a).addScaledVector(ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return out.copy(b).addScaledVector(c.clone().sub(b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const denom = 1 / (va + vb + vc);
  return out.copy(a).addScaledVector(ab, vb * denom).addScaledVector(ac, vc * denom);
}
