/**
 * Tool "press" (贴), where: which of her may be pressed flat on the glass, and the points the glass is measured from. Pure numbers, made once per
 * model from the face the parts found (parts/landmarks.ts).
 *  - Her face's own skin only: mostly on the head bone, no physics (hair that hangs, a ribbon), no hair or eye material; smoothed along the
 *    surface so neighbours agree (the same mask the cheeks start from).
 *  - Her cheeks, forehead, nose tip, lips and chin: in front of the eyeballs' centre, not out at the ears and temples, not below the chin.
 *  - Never her eyes: 0 on the lids and the eyes' own drawings (iris, white, lashes, brows) and rising over a third of an eye spacing away, so an eye
 *    keeps its shape and its lids are not squeezed against it.
 * Every factor is a smooth function of the rest position times the smoothed mask, then put through a quintic: value, slope and curvature are 0
 * where it ends (no crease).
 * The glass is measured from a sample of all of her face's skin and her eyes' own drawings, each with its weight (`points`, `pointWeights`): the
 * frontmost of them is where the glass is put, and how far one that is pressed only in part (or not at all: her eyes) lies behind the front
 * says how much closer she may come before it would come nearer than her face was (press-shape.ts allowedDepth).
 */
import { freeOfPhysics } from '../owned';
import { findFace } from '../parts/face';
import { groupMean, prepOf, smoothGroups, smoothstep } from '../parts/prep';
import { nearest } from '../parts/face';
import type { PartSource, PartWeights } from '../parts/types';

/** The glass is measured from at most this many points of her face's skin (evenly) and of her eyes' drawings, and the most forward of them always. */
export const POINTS = 900, EYE_POINTS = 900, FRONT_POINTS = 48;

const quintic = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
const softstep = (lo: number, hi: number, x: number): number => quintic((x - lo) / (hi - lo));

export interface PressField {
  /** Per mesh, per vertex: how much of it may be pressed (0..1); null: none of that mesh. */
  readonly weights: (Float32Array | null)[];
  /** Rest positions (model space, xyz) the glass is measured from, and how much of each may be pressed (0: never, her eyes). */
  readonly points: Float32Array;
  readonly pointWeights: Float32Array;
  /** Her head's width (model units). */
  readonly width: number;
}

export function pressField(source: PartSource, owned: PartWeights): PressField | null {
  const face = findFace(source), marks = face.marks, head = face.head.part;
  if (!marks || !head) return null;
  const prep = prepOf(source), d = marks.spacing, half = marks.headWidth / 2, p3: [number, number, number] = [0, 0, 0];
  // The face skin mask (as cheeksOf): head-bone share, no physics, smoothed over the surface.
  const headShare = groupMean(prep, p => prep.weightOn(p, marks.skinBones)), phys = groupMean(prep, p => prep.physics[p]);
  const jagged = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) if (marks.skin[g]) jagged[g] = smoothstep(0.45, 0.95, headShare[g]) * (1 - smoothstep(0.05, 0.3, phys[g]));
  const mask = smoothGroups(prep, jagged, 3);
  const lidsKnown = marks.lids.length >= 18, back = marks.ballZ - 0.15 * d, front = marks.ballZ + 0.35 * d;
  const raw = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    if (!(mask[g] > 0.001)) continue;
    prep.groupPos(g, p3);
    const [x, y, z] = p3;
    const eye = Math.min(lidsKnown ? nearest(marks.lids, x, y, z) : Infinity, nearest(marks.features, x, y, z)) / d;
    raw[g] = mask[g]
      * softstep(0.06, 0.38, eye)                                  // never the eyes or their lids
      * softstep(back, front, z)                                   // the front of her head
      * (1 - softstep(0.72 * half, 1.0 * half, Math.abs(x - marks.midX))) // not the ears and temples
      * softstep(marks.chinY - 0.25 * d, marks.chinY + 0.1 * d, y);   // not under the chin
  }
  const smooth = smoothGroups(prep, raw, 1);
  for (let g = 0; g < prep.groups; g++) smooth[g] = raw[g] > 0 ? quintic(Math.min(1, smooth[g] * 1.25)) : 0;
  const spread = prep.spread(smooth);
  const weights: (Float32Array | null)[] = spread.map((values, m) => {
    if (!values) return null;
    let any = false;
    const out = new Float32Array(values.length), mine = owned[m];
    for (let v = 0; v < values.length; v++) { out[v] = values[v] * freeOfPhysics(mine?.[v] ?? 0); any ||= out[v] > 0; }
    return any ? out : null;
  });
  if (!weights.some(Boolean)) return null;
  // The points the glass is measured from: her face's skin (pressed or not), evenly thinned, the most forward always; and her eyes' drawings.
  let full = 0;
  const skin: number[] = [];
  for (let g = 0; g < prep.groups; g++) { if (mask[g] > 0.02) skin.push(g); if (smooth[g] >= 0.5) full++; }
  if (full < 12) return null;
  const stride = Math.max(1, Math.ceil(skin.length / POINTS)), chosen = new Set(skin.filter((_, i) => i % stride === 0));
  for (const g of [...skin].sort((a, b) => prep.groupPos(b, p3)[2] - prep.groupPos(a, p3)[2]).slice(0, FRONT_POINTS)) chosen.add(g);
  const eyeCount = Math.floor(marks.features.length / 3), eyeStride = Math.max(1, Math.ceil(eyeCount / EYE_POINTS)), eyes = Math.ceil(eyeCount / eyeStride);
  const points = new Float32Array((chosen.size + eyes) * 3), pointWeights = new Float32Array(chosen.size + eyes);
  let i = 0;
  for (const g of chosen) { prep.groupPos(g, p3); pointWeights[i] = smooth[g]; points[i * 3] = p3[0]; points[i * 3 + 1] = p3[1]; points[i * 3 + 2] = p3[2]; i++; }
  for (let e = 0; e < eyeCount; e += eyeStride) { points[i * 3] = marks.features[e * 3]; points[i * 3 + 1] = marks.features[e * 3 + 1]; points[i * 3 + 2] = marks.features[e * 3 + 2]; i++; }
  return { weights, points: points.subarray(0, i * 3), pointWeights: pointWeights.subarray(0, i), width: head.frame.size };
}
