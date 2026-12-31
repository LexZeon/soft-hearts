/**
 * How far a hand, as drawn, is off her face (wrist round 3, docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1821, T-1828, T-1829,
 * T-1830, T-1855, T-1858, T-1861): every segment of the hand (the wrist to each finger's first joint, joint to joint, the last joint to the
 * tip) against her head's own triangles, not a few fingertip points against surface samples. A segment whose two ends are outside but which
 * passes through her reads 0 (T-1830); 25.9 mm reads 25.9 whatever order the model lists its vertices in (T-1828: 20.102 from samples).
 *
 * Inside or outside is read at the joints (a joint is inside when the surface faces away from it there, and it is near: face-region.ts),
 * a segment gives its shortest distance (0 through a triangle). The hand's margin is the least of them, less half a finger's thickness.
 * A finger with no tip bone (先) ends where its last segment would go on by its own length (Gene's tips are 0.94..1.22 of the joint before,
 * median 1.0): such a hand used to be measured at its last joint, its last phalanx unmeasured (T-1301).
 *
 * Far from her face nothing is measured that could not change the push (T-1858): a reading past `beyondM` is reported as `beyondM`, and the
 * surface's tree answers such a query from its root box.
 *
 * A head measured without triangles (a geometry with no index) keeps the samples, measured at the fingertips as before.
 */
import { Matrix4, Vector3, type Bone } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { FaceSurface, type SurfaceHit } from './face-surface';
import { signedSurfaceDistanceM } from './face-region';
import type { HeadShape } from './arm-reach-head';

/** Half a finger's thickness (m): a finger bone runs this far inside the skin. */
export const FINGER_HALF_M = 0.006;
/** A finger with no tip bone: its tip goes on past the last joint by this share of the segment before it. */
export const TIP_SHARE = 1.0;

/** One hand's measuring frame: its segments (bone to bone) and the fingers whose tips are carried on from their last two joints. */
export interface HandSegments {
  joints: Bone[];
  segments: [Bone, Bone][];
  /** Fingers with no tip bone: [the joint before the last, the last]. */
  carried: [Bone, Bone][];
  /** Without triangles: the points the samples are measured at (the fingertips, as before). */
  tips: Bone[];
}

/** The hand's segments from its fingers' joints (each root first) and each finger's tip bone (null: none). */
export function handSegments(wrist: Bone, fingers: readonly (readonly Bone[])[], tipBones: readonly (Bone | null)[], tips: Bone[]): HandSegments {
  const joints = new Set<Bone>([wrist]), segments: [Bone, Bone][] = [], carried: [Bone, Bone][] = [];
  fingers.forEach((chain, k) => {
    const tip = tipBones[k] ?? null, all = [wrist, ...chain, ...(tip ? [tip] : [])];
    for (let i = 1; i < all.length; i++) { joints.add(all[i]); segments.push([all[i - 1], all[i]]); }
    if (!tip && chain.length >= 2) carried.push([chain[chain.length - 2], chain[chain.length - 1]]);
  });
  return { joints: [...joints], segments, carried, tips };
}

export class HeadClearance {
  private readonly surface: FaceSurface | null;
  private readonly inverse = new Matrix4();
  private readonly at = new Map<Bone, Vector3>();
  private readonly a = new Vector3(); private readonly b = new Vector3();
  private readonly hit: SurfaceHit = { distance: Infinity, along: 0 };

  constructor(private readonly shape: HeadShape) {
    const t = shape.triangles;
    this.surface = t && t.corners.length >= 9 ? new FaceSurface(t.corners, t.normals) : null;
  }

  /** The measuring surface (tests and probes count its work). */
  get triangles(): FaceSurface | null { return this.surface; }

  /**
   * The hand's least margin to her surface (m, negative: inside), measured on the bones as drawn now (world matrices current). A reading past
   * `beyondM` comes back as `beyondM` (nothing past it is looked at). null: nothing to measure.
   */
  measure(head: Bone, hand: HandSegments, beyondM = Infinity): number | null {
    this.inverse.copy(head.matrixWorld).invert();
    if (!this.surface) return this.samples(hand);
    const units = (beyondM + FINGER_HALF_M) / MMD_UNIT_M, local = (bone: Bone) => {
      let v = this.at.get(bone);
      if (!v) this.at.set(bone, v = new Vector3());
      return bone.getWorldPosition(v).applyMatrix4(this.inverse);
    };
    let best = Infinity;
    for (const j of hand.joints) {
      const p = local(j), hit = this.surface.point(p.x, p.y, p.z, units, this.hit);
      if (hit.distance < Infinity) best = Math.min(best, signedSurfaceDistanceM(hit.distance, hit.along, MMD_UNIT_M));
    }
    for (const [from, to] of hand.segments) best = Math.min(best, this.segment(this.at.get(from)!, this.at.get(to)!, units));
    for (const [before, last] of hand.carried) {
      const p = this.at.get(last)!, tip = this.b.copy(p).sub(this.at.get(before)!).multiplyScalar(TIP_SHARE).add(p);
      const hit = this.surface.point(tip.x, tip.y, tip.z, units, this.hit);
      if (hit.distance < Infinity) best = Math.min(best, signedSurfaceDistanceM(hit.distance, hit.along, MMD_UNIT_M));
      best = Math.min(best, this.segment(p, tip, units));
    }
    return best < Infinity ? Math.min(best - FINGER_HALF_M, beyondM) : beyondM < Infinity ? beyondM : null;
  }

  private segment(p: Vector3, q: Vector3, units: number): number {
    const d = this.surface!.segment(p.x, p.y, p.z, q.x, q.y, q.z, units);
    return d < Infinity ? d * MMD_UNIT_M : Infinity;
  }

  /** No triangles: the fingertips against the surface samples, as before wrist round 3. */
  private samples(hand: HandSegments): number | null {
    const { points, normals } = this.shape.surface;
    let best: number | null = null;
    for (const tip of hand.tips) {
      const p = tip.getWorldPosition(this.a).applyMatrix4(this.inverse);
      let nearest = -1, d2 = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        const dx = p.x - points[i], dy = p.y - points[i + 1], dz = p.z - points[i + 2], d = dx * dx + dy * dy + dz * dz;
        if (d < d2) { d2 = d; nearest = i; }
      }
      if (nearest < 0) continue;
      const along = (p.x - points[nearest]) * normals[nearest] + (p.y - points[nearest + 1]) * normals[nearest + 1] + (p.z - points[nearest + 2]) * normals[nearest + 2];
      // Round 16: only a tip close to her surface can be inside it (a far hand whose nearest point faces away from it read -17 to -28 cm).
      const margin = signedSurfaceDistanceM(Math.sqrt(d2), along, MMD_UNIT_M) - FINGER_HALF_M;
      if (best === null || margin < best) best = margin;
    }
    return best;
  }
}
