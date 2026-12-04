/**
 * Tool "grab": how much of the skin around the held spot comes along (I-256). 1 at the spot, ever less the farther along the face, and at the edge its value, its slope and its second derivative are all 0, so
 * no ring can be seen where it ends. Distances go along the surface (around the mouth's corner, not across its gap), as straight lines where
 * the two agree. Multiplied by the cheek's own mask, scaled so the spot itself is 1 and nothing around it more (at most MAX_BOOST: a spot by the
 * eye gives less, all of it together), then smoothed along the surface, kept 0 where the mask is 0.
 */
import { prepOf, type Prep } from '../parts/prep';
import type { PartSource, PartWeights } from '../parts/types';
import type { Vec3 } from './grab-spring';

const MAX_BOOST = 3;
/** Along the surface this much longer than straight: still the straight distance; from the second on, the surface's. */
const STRAIGHT = 1.35, AROUND = 2.2;
/** A place this soft (the cheek's own mask) goes with the hand. */
const GIVES = 0.75;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** 0 → 1 with the first and second derivatives 0 at both ends. */
export const quintic = (x: number): number => { const t = clamp01(x); return t * t * t * (t * (6 * t - 15) + 10); };

/** The share at \`distance\` from the spot: 1 at it, 0 at \`reach\`, never rising in between. */
export function grabFalloff(distance: number, reach: number): number { return reach > 0 ? quintic(1 - distance / reach) : 0; }

/** The mask scaled by the spot's: the spot and what is softer 1 (less for a spot that hardly gives), easing to 0 where the mask ends; level at the top, so no edge shows there. */
export function scaledMask(mask: number, atSpot: number): number {
  const r = atSpot > 0 ? clamp01(mask / atSpot) : 0;
  return Math.min(1, MAX_BOOST * atSpot) * r * (1.5 - 0.5 * r * r);
}
/** Passes of smoothing along the surface over the finished field; a place whose mask is below this stays still. */
const SMOOTH = 14, STILL = 0.01;
/**
 * The steepest the field may be (per head width). A spot close to something still (an eye, the nose) has little room to fade in: there all of
 * it gives less rather than showing an edge. (The falloff alone is 1.875 / 0.52 = 3.6.)
 */
export const STEEPEST = 15;

/** Distances along the surface from a point (groups of one place, parts/prep.ts), up to \`reach\`: group → distance. */
export function surfaceDistances(prep: Prep, anchor: Vec3, reach: number, seedWithin: number, on: (group: number) => boolean = () => true): Map<number, number> { // on: only through these groups
  const at: [number, number, number] = [0, 0, 0], done = new Map<number, number>(), best = new Map<number, number>();
  const heap: [number, number][] = [];
  const push = (d: number, g: number) => {
    heap.push([d, g]);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) { let k = i; const l = 2 * i + 1, r = l + 1; if (l < heap.length && heap[l][0] < heap[k][0]) k = l; if (r < heap.length && heap[r][0] < heap[k][0]) k = r; if (k === i) break; [heap[k], heap[i]] = [heap[i], heap[k]]; i = k; }
    }
    return top;
  };
  const straight = (g: number) => { prep.groupPos(g, at); return Math.hypot(at[0] - anchor[0], at[1] - anchor[1], at[2] - anchor[2]); };
  let nearest = -1, near = Infinity;
  for (let g = 0; g < prep.groups; g++) {
    if (prep.adjStart[g] === prep.adjStart[g + 1] || !on(g)) continue;
    const d = straight(g);
    if (d < near) { near = d; nearest = g; }
    if (d <= seedWithin) { best.set(g, d); push(d, g); }
  }
  if (nearest >= 0 && !best.has(nearest)) { best.set(nearest, near); push(near, nearest); }
  const here: [number, number, number] = [0, 0, 0];
  while (heap.length) {
    const [d, g] = pop();
    if (done.has(g)) continue;
    done.set(g, d);
    prep.groupPos(g, here);
    for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
      const n = prep.adjList[i];
      if (done.has(n) || !on(n)) continue;
      prep.groupPos(n, at);
      const next = d + Math.hypot(at[0] - here[0], at[1] - here[1], at[2] - here[2]);
      if (next <= reach * AROUND && next < (best.get(n) ?? Infinity)) { best.set(n, next); push(next, n); }
    }
  }
  return done;
}

/**
 * Where the skin gives when it is pressed at `anchor`: there, or (a press right under the eye, where a cheek is usually pressed on a face with
 * large eyes) the nearest place that gives: the flesh below comes along, the lid stays. `aside`: at most this far (model units).
 */
export function softCenter(source: PartSource, mask: PartWeights, anchor: Vec3, headWidth: number, aside = 0.3 * headWidth): Vec3 {
  let best: Vec3 = anchor, least = Infinity;
  source.meshes.forEach((mesh, m) => {
    const weights = mask[m];
    if (!weights) return;
    for (let v = 0; v < weights.length; v++) {
      if (!(weights[v] > 0.05)) continue;
      const at: Vec3 = [mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2]];
      const d = Math.hypot(at[0] - anchor[0], at[1] - anchor[1], at[2] - anchor[2]);
      if (d > aside) continue;
      const stiff = 1 - Math.min(1, weights[v] / GIVES), cost = d / headWidth + 0.6 * stiff;
      if (cost < least) { least = cost; best = stiff === 0 && d < 0.05 * headWidth ? anchor : at; }
    }
  });
  return best;
}

/**
 * The held field per mesh (null: none of that mesh). `mask`: the cheek's own weights (a spot's: the piece of surface it is on), physics already
 * out of it. `within`: distances only through the mask (another layer lying close is no way around). `passes`: how much smoothing at the end.
 */
export function grabField(source: PartSource, mask: PartWeights, anchor: Vec3, reach: number, headWidth: number, { within = false, passes = SMOOTH }: { within?: boolean; passes?: number } = {}): (Float32Array | null)[] {
  const prep = prepOf(source), at: [number, number, number] = [0, 0, 0];
  const maskAt = (point: number): number => mask[prep.meshOf[point]]?.[point - prep.offset[prep.meshOf[point]]] ?? 0;
  const far = surfaceDistances(prep, anchor, reach, 0.04 * headWidth, within ? g => maskAt(prep.memberList[prep.memberStart[g]]) > 0 : undefined);
  const share = new Map<number, number>();
  for (const [g, along] of far) {
    prep.groupPos(g, at);
    const line = Math.hypot(at[0] - anchor[0], at[1] - anchor[1], at[2] - anchor[2]);
    const around = line > 1e-9 ? quintic((along / line - STRAIGHT) / (AROUND - STRAIGHT)) : 0;
    const w = grabFalloff(line + (along - line) * around, reach);
    if (w > 0) share.set(g, w);
  }
  // The spot's own mask: the nearest few places around it (not one vertex, so a press a pixel further is nearly the same press).
  let sum = 0, count = 0;
  source.meshes.forEach((mesh, m) => {
    const weights = mask[m];
    if (!weights) return;
    for (let v = 0; v < weights.length; v++) {
      const d = Math.hypot(mesh.rest[v * 3] - anchor[0], mesh.rest[v * 3 + 1] - anchor[1], mesh.rest[v * 3 + 2] - anchor[2]) / (0.06 * headWidth);
      if (d < 1) { const k = (1 - d) ** 2; sum += k * weights[v]; count += k; }
    }
  });
  const spot = count > 0 ? sum / count : 1;
  // One value per place: the seams and the painted layers of one place get one weight.
  const maskOf = (g: number): number => { let sum = 0; for (let i = prep.memberStart[g]; i < prep.memberStart[g + 1]; i++) { const p = prep.memberList[i]; sum += maskAt(p); } return sum / (prep.memberStart[g + 1] - prep.memberStart[g]); };
  const masks = new Map<number, number>();
  let field = new Map<number, number>();
  for (const [g, w] of share) { const own = maskOf(g); masks.set(g, own); field.set(g, w * scaledMask(own, spot)); }
  for (let pass = 0; pass < passes; pass++) {
    const next = new Map<number, number>();
    for (const [g, w] of field) {
      let around = 0;
      const from = prep.adjStart[g], to = prep.adjStart[g + 1];
      for (let i = from; i < to; i++) around += field.get(prep.adjList[i]) ?? 0;
      next.set(g, masks.get(g)! < STILL ? 0 : to > from ? 0.5 * w + 0.5 * around / (to - from) : w);
    }
    field = next;
  }
  let most = 0, steep = 0;
  for (const w of field.values()) most = Math.max(most, w);
  const here: [number, number, number] = [0, 0, 0];
  for (const [g, w] of field) {
    prep.groupPos(g, here);
    for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
      const n = prep.adjList[i];
      prep.groupPos(n, at);
      const length = Math.hypot(at[0] - here[0], at[1] - here[1], at[2] - here[2]) / headWidth;
      if (length > 6e-3) steep = Math.max(steep, Math.abs(w - (field.get(n) ?? 0)) / length);
    }
  }
  // Smoothing lowers the top a little: the spot is as full as it was, unless that would be too steep somewhere.
  const up = most > 0 ? Math.min(Math.min(1, MAX_BOOST * spot) / most, STEEPEST / Math.max(1e-9, steep)) : 1;
  return source.meshes.map((mesh, m) => {
    const weights = mask[m];
    if (!weights) return null;
    const out = new Float32Array(weights.length);
    for (let v = 0; v < weights.length; v++) if (weights[v] > 0) out[v] = (field.get(prep.groupOf[prep.offset[m] + v]) ?? 0) * up;
    return out;
  });
}
