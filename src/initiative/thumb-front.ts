/**
 * The front of her hip as the thumb reads it (round 7): a fan of rays round her waist's own axis, from her side (out) round to her
 * front, so a thumb lying in front of her hip reads the surface it lies on.
 *
 * Why: every other ray of the fit goes straight in from her side (waist-measure.ts, along −out). Her hip's front faces forward, so
 * those rays graze it and, a little past her front corner, find nothing; a thumb there read her side's last hit and could only lean in
 * as a straight stick (rounds 5 and 6: three tries at a C-shaped thumb stopped there). Read round her axis, her surface is a radius
 * r(θ, h) at each angle θ from out toward her front and each height h, and a point lies on her when its own radius is r + its clearance,
 * on her side and on her front alike.
 *
 * How: once per model the rays go out with the rest (waist-measure.ts casts them; THUMB_FRONT says where); each hit keeps where it is
 * on 上半身 and in her lower body's frame, as the side's hits do, so her hips' sway carries the radii with them every frame
 * (`frontNow`). Between the rays the radius is read linearly across the angles and then the heights (the nearest beyond them).
 */
import { Vector3, type Matrix4 } from 'three';
import { placed } from './surface-layout';

export const THUMB_FRONT = Object.freeze({
  /** The fan's angles from out toward her front, degrees (her front corner is 50°–80° round on the bundled bodies). */
  from: 0, to: 120, step: 10,
  /**
   * Its heights: past the thumb's points by this much above and below, a ray every `rise` (shares of the palm's length). Round 7: every
   * 0.12 missed the hem of Gene's coat between two rows (read straight across, her radius there was 0.17 too small and the thumb tip
   * slipped under the hem); every 0.06 reads it. Measuring her waist then takes about 50 ms on Gene, 37 on Mumi, 21 on One (was 35, 25, 15).
   */
  margin: 0.4, rise: 0.06,
});

/** One fan ray's hit (anchor-local; in her lower body's frame too, and its share riding there, as a side hit). */
export interface FrontHit { readonly a: number; readonly h: number; readonly p: Vector3; readonly pl: Vector3 | null; readonly w: number }
/** The fan on one side: her waist's axis (a point on it at the band's height; it runs along +y), her forward, the rays' angles and heights. */
export interface WaistFront {
  readonly axis: Vector3; readonly fwd: Vector3; readonly out: Vector3;
  readonly angles: readonly number[]; readonly heights: readonly number[];
  readonly hits: readonly FrontHit[];
}

/**
 * The fan's angles (radians) and heights (anchor-local, from the band's middle) for a hand whose thumb points lie at `rows`: `s` along
 * the hand, `u` across it (either way). The hand's line (`along`: back, up) rises by s × its up share; across it, square to it in her
 * side's plane, by u × its back share, up or down by the side (the thumb opened forward lies well below its rows along the hand: a fan
 * from its `s` alone missed it by 0.3 palm lengths and read the band above it).
 */
export function frontRays(rows: readonly { s: number; u?: number }[], along: readonly [number, number], palm: number): { angles: number[]; heights: number[] } {
  if (!rows.length || !(palm > 0)) return { angles: [], heights: [] };
  const norm = Math.hypot(along[0], along[1]) || 1, rise = along[1] / norm, cross = Math.abs(along[0] / norm);
  const ys = rows.flatMap(row => [row.s * rise - Math.abs(row.u ?? 0) * cross, row.s * rise + Math.abs(row.u ?? 0) * cross]), lo = Math.min(...ys) - THUMB_FRONT.margin * palm, hi = Math.max(...ys) + THUMB_FRONT.margin * palm;
  const count = Math.max(1, Math.ceil((hi - lo) / (THUMB_FRONT.rise * palm))) + 1;
  const angles: number[] = [];
  for (let d = THUMB_FRONT.from; d <= THUMB_FRONT.to + 1e-9; d += THUMB_FRONT.step) angles.push(d * Math.PI / 180);
  return { angles, heights: Array.from({ length: count }, (_, k) => lo + (hi - lo) * k / (count - 1)) };
}

/** Her front's radii now, by [angle][height] (NaN: no hit there), and where its axis is: what `radialAt` reads. */
export interface FrontNow { front: WaistFront; r: Float64Array; side: Vector3; fwd: Vector3 }
const grids = new WeakMap<WaistFront, Float64Array>();
const scratch = new Vector3();
/** Each fan hit where her body carries it now (`relative` as side-surface.ts takes it), as a radius along its own ray. */
export function frontNow(front: WaistFront, relative: Matrix4 | null): FrontNow {
  let r = grids.get(front);
  if (!r) grids.set(front, r = new Float64Array(front.angles.length * front.heights.length));
  r.fill(NaN);
  const { axis, out } = front, fwd = horizontalFwd(front);
  for (const hit of front.hits) {
    const q = placed(hit, relative, scratch).sub(axis), angle = front.angles[hit.a];
    r[hit.a * front.heights.length + hit.h] = q.dot(out) * Math.cos(angle) + q.dot(fwd) * Math.sin(angle);
  }
  return { front, r, side: out, fwd };
}
const fwds = new WeakMap<WaistFront, Vector3>();
/** Her forward square to her side's out and to up (the fan's plane). */
export function horizontalFwd(front: WaistFront): Vector3 {
  let fwd = fwds.get(front);
  if (!fwd) {
    fwd = front.fwd.clone().setY(0);
    fwd.addScaledVector(front.out, -fwd.dot(front.out)).normalize();
    fwds.set(front, fwd);
  }
  return fwd;
}

/** A point's place round her axis: its angle from out toward her front, its height from the axis point, its radius. */
export function aroundAxis(now: FrontNow, p: Vector3): { angle: number; h: number; r: number } {
  const dx = p.x - now.front.axis.x, dy = p.y - now.front.axis.y, dz = p.z - now.front.axis.z;
  const x = dx * now.side.x + dz * now.side.z + dy * now.side.y, z = dx * now.fwd.x + dy * now.fwd.y + dz * now.fwd.z;
  return { angle: Math.atan2(z, x), h: dy, r: Math.hypot(x, z) };
}

/** Her radius at (angle, h): across the angles at each height, then between the heights (linear; the nearest beyond). Null without hits. */
export function radialAt(now: FrontNow, angle: number, h: number): number | null {
  const { angles, heights } = now.front, A = angles.length, Hn = heights.length;
  const row = (k: number): number | null => {
    let lo = -1, hi = -1;
    for (let a = 0; a < A; a++) {
      if (!Number.isFinite(now.r[a * Hn + k])) continue;
      if (angles[a] <= angle) lo = a;
      else { hi = a; break; }
    }
    if (lo < 0 && hi < 0) return null;
    if (lo < 0) return now.r[hi * Hn + k];
    if (hi < 0) return now.r[lo * Hn + k];
    const t = (angle - angles[lo]) / (angles[hi] - angles[lo]);
    return now.r[lo * Hn + k] + (now.r[hi * Hn + k] - now.r[lo * Hn + k]) * t;
  };
  let below = -1, above = -1, yb: number | null = null, ya: number | null = null;
  for (let k = 0; k < Hn; k++) {
    const y = row(k);
    if (y === null) continue;
    if (heights[k] <= h) { below = k; yb = y; } else { above = k; ya = y; break; }
  }
  if (yb === null || ya === null) return yb ?? ya;
  const t = (h - heights[below]) / (heights[above] - heights[below]);
  return yb + (ya - yb) * t;
}
