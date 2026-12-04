/**
 * Tool "puff", where and which way (docs/claude/2026-12-01-deform-puff.md). Pure numbers, no three.js. Made once per model.
 *
 * Each vertex on a cheek gets one four-number attribute: the way it swells (a unit vector, model space) times how much of the cheek it is,
 * and what share of it belongs to the left cheek. The tool then only moves two numbers per frame (left, right amount), so the cheeks can
 * differ (chewing takes turns) and nothing is solved per vertex on the CPU.
 *  - Weight: the cheek part's own weight (0 at the eyes, brows, nose ridge, mouth midline and past the chin, smoothed along the skin) put
 *    through a quintic, times a quintic bump about the cheek's centre. A quintic with 0 value, slope and curvature at its end composed with a
 *    C1 weight that reaches 0 is still 0 in all three at the edge, so there is no ring where the swelling stops and the eye stays where it is.
 *  - Way: from inside the head outward (from the head's axis at the cheek's height, a little behind the cheek), up and down only a little.
 *  - Never what physics owns (hair that hangs over the cheek).
 */
import { freeOfPhysics } from '../owned';
import type { CheekPart, PartFrame, PartSource, PartWeights } from '../parts/types';

/**
 * Where the swelling is and how it goes (2026-12-01, docs/claude/2026-12-01-pout-talk.md last section: a pout's cheek is seen from the front by how far the face's outline
 * moves, and the first shape moved it 1 to 2 pixels on the user's window: the fullest place sat above the cheek's middle and the way pointed forward):
 *  - the bump reaches RADII cheek radii, its middle shifted OUT toward the face's outline by OUT radii; FLAT > 1 makes the top of it flat (the weight is
 *    quintic(FLAT * t): still 0 in value, slope and curvature at the edge, so no ring shows where it stops; 1 = the first shape);
 *  - the swelling starts INSIDE head widths behind the cheek (small: the way points more sideways than forward, the outline is what moves) and keeps VERTICAL of
 *    the up-down part of the way;
 *  - LIFT: the fullest place is this many cheek radii above the cheek part's centre (the finder's centre sits low on some faces, the jaw), and at least up to the
 *    corner of the mouth when that is higher (CheekPart.corner; on Gene, Mumi and One the centre is already above it, so this only guards other faces).
 * Measured by scripts/dev/pout-cheek.ts at the pout's own share, a face 200 px wide: the outline moves 4 to 5 px on all three bundled models.
 */
const RADII = 1.8, OUT = 0.4, FLAT = 1.6, INSIDE = 0.1, VERTICAL = 0.1, LIFT = 0.3;

/** 6x^5 - 15x^4 + 10x^3 on 0..1: value, slope and curvature are 0 at 0 and the slope and curvature at 1 too. */
export const quintic = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };

export interface PuffField {
  /** Per mesh, per vertex: (way x, way y, way z) times the weight, and the left cheek's share (0..1); null: none of that mesh. */
  readonly attribute: (Float32Array | null)[];
  /** Per mesh, per vertex: the weight alone (0..1): what the tool can move at all. */
  readonly reach: PartWeights;
}

export function puffField(source: PartSource, cheeks: readonly CheekPart[], frame: PartFrame, owned: PartWeights, width: number): PuffField {
  const attribute: (Float32Array | null)[] = [], reach: (Float32Array | null)[] = [];
  const inners = new Map<1 | -1, [number, number, number]>(cheeks.map(cheek => [cheek.side, innerPoint(cheek, frame, width)]));
  source.meshes.forEach((mesh, m) => {
    const count = mesh.rest.length / 3, rest = mesh.rest;
    let values: Float32Array | null = null, weights: Float32Array | null = null;
    const left = new Float32Array(count), right = new Float32Array(count);
    for (const cheek of cheeks) {
      const given = cheek.weights[m];
      if (!given || given.length < count) continue;
      // Up the head's axis by LIFT radii, or all the way to the mouth's corner when that is higher (the corner's place is what a pout's cheek swells by).
      const toCorner = cheek.corner ? (cheek.corner[0] - cheek.center[0]) * frame.y[0] + (cheek.corner[1] - cheek.center[1]) * frame.y[1] + (cheek.corner[2] - cheek.center[2]) * frame.y[2] : 0;
      const up = Math.max(LIFT * cheek.radius, toCorner);
      const outward = OUT * cheek.radius * cheek.side;
      const lifted = [cheek.center[0] + frame.y[0] * up + frame.x[0] * outward, cheek.center[1] + frame.y[1] * up + frame.x[1] * outward, cheek.center[2] + frame.y[2] * up + frame.x[2] * outward];
      const into = cheek.side > 0 ? left : right, radius = Math.max(cheek.radius * RADII, 1e-6);
      for (let v = 0; v < count; v++) {
        if (!(given[v] > 0)) continue;
        const bump = quintic(FLAT * (1 - Math.hypot(rest[v * 3] - lifted[0], rest[v * 3 + 1] - lifted[1], rest[v * 3 + 2] - lifted[2]) / radius));
        const weight = quintic(Math.min(1, given[v])) * bump * freeOfPhysics(owned[m]?.[v] ?? 0);
        if (weight > into[v]) into[v] = weight;
      }
    }
    for (let v = 0; v < count; v++) {
      const l = left[v], r = right[v], weight = Math.max(l, r);
      if (!(weight > 0)) continue;
      values ??= new Float32Array(count * 4); weights ??= new Float32Array(count);
      const [x, y, z] = wayOf(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2], inners.get(l >= r ? 1 : -1) ?? frame.origin, frame);
      values[v * 4] = x * weight; values[v * 4 + 1] = y * weight; values[v * 4 + 2] = z * weight; values[v * 4 + 3] = l / (l + r);
      weights[v] = weight;
    }
    attribute.push(values); reach.push(weights);
  });
  return { attribute, reach };
}

/** The point the swelling starts from for a cheek: on the head's axis at the cheek's height, behind the cheek. */
function innerPoint(cheek: CheekPart, frame: PartFrame, width: number): [number, number, number] {
  const c = cheek.center, o = frame.origin, d = [c[0] - o[0], c[1] - o[1], c[2] - o[2]];
  const up = d[0] * frame.y[0] + d[1] * frame.y[1] + d[2] * frame.y[2], front = d[0] * frame.z[0] + d[1] * frame.z[1] + d[2] * frame.z[2];
  const back = front - INSIDE * width;
  return [o[0] + frame.y[0] * up + frame.z[0] * back, o[1] + frame.y[1] * up + frame.z[1] * back, o[2] + frame.y[2] * up + frame.z[2] * back];
}

/** The way one vertex swells: away from its cheek's inner point, with the up-down part of it reduced; unit length. */
function wayOf(x: number, y: number, z: number, i: readonly [number, number, number], frame: PartFrame): [number, number, number] {
  let dx = x - i[0], dy = y - i[1], dz = z - i[2];
  const up = dx * frame.y[0] + dy * frame.y[1] + dz * frame.y[2], keep = VERTICAL - 1;
  dx += frame.y[0] * up * keep; dy += frame.y[1] * up * keep; dz += frame.y[2] * up * keep;
  const back = dx * frame.z[0] + dy * frame.z[1] + dz * frame.z[2]; // never backward: a cheek at the face's side swells straight out, which is what the outline shows
  if (back < 0) { dx -= frame.z[0] * back; dy -= frame.z[1] * back; dz -= frame.z[2] * back; }
  const length = Math.hypot(dx, dy, dz);
  return length > 1e-12 ? [dx / length, dy / length, dz / length] : [frame.z[0], frame.z[1], frame.z[2]];
}
