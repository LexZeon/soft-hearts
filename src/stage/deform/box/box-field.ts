/**
 * Tool "box" (the soft layer's 盒, docs/claude/2026-12-01-deform-box.md), where: the two soft boxes, one on her head and one on her rib
 * cage, and how much of each every vertex is. Pure numbers, no three.js. Made once per model.
 *
 * A box is a bone's frame in head widths about a pivot (the head bone; the chest bone). What it shows is a few vectors a frame:
 *  - head: a small turn about the pivot and a small move. Her face goes as one stiff piece with FACE_SHARE of the turn and all of the move
 *    (weight 1 over every feature, so nothing on it shifts against the rest); the rim (crown, back, sides, the ends of hair no physics
 *    carries) has the whole turn and the crown's own give on top;
 *  - body: a small turn about the chest bone, a move that grows from the chest bone to the shoulder line, and a push on the front of the
 *    rib cage (her breath).
 * Weights: the head part's own (0 down the neck) faded to nothing below the pivot (a tail of hair down her back ends still), the torso part's
 * own (0 at the belly, the neck and the arms). At and under her hips every number is strictly 0: her feet, her seat and her skirt stay.
 * What physics carries goes with the box as a whole and never gets the hanging hair's own lag.
 */
import { freeOfPhysics } from '../owned';
import { findFace } from '../parts/face';
import type { ModelParts, PartSource, PartWeights, Xyz } from '../parts/types';

/** Her face takes this much of the head's turn (the rim all of it). */
export const FACE_SHARE = 0.35;
/** A point farther than this from the pivot (head widths) does not go farther for it (a long tail, a wide hat). */
const ROOM = 1.3;
/** The head's box fades to nothing over this much below its pivot, and over this much above the hips (head widths). */
const BELOW = 1.2, ABOVE_HIPS = 0.5;

/** 6t^5 - 15t^4 + 10t^3 on 0..1: value, slope and curvature are 0 at 0, slope and curvature at 1 too. */
export const ease5 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** 1 up to ROOM, then so that distance times this eases into 2 * ROOM (no corner). */
const reachOf = (u: number): number => u <= 1 ? 1 : (1 + Math.tanh(u - 1)) / u;

/** A point of one box: head widths from its pivot; x her left, y up, z her front. */
export type BoxPoint = readonly [number, number, number];
export interface BoxFrame { readonly bone: number; readonly pivot: Xyz }
export interface BoxField {
  /** Per mesh, per vertex: head (with her face), head rim, body, chest front; null: none of that mesh. */
  readonly attribute: (Float32Array | null)[];
  readonly reach: PartWeights;
  /** Head width in model units: the boxes' unit. */
  readonly width: number;
  readonly head: BoxFrame;
  readonly body: BoxFrame | null;
  /** The shoulder line above the body's pivot (head widths). */
  readonly shoulder: number;
}

export function boxField(source: PartSource, parts: ModelParts, owned: PartWeights): BoxField | null {
  const head = parts.head.part, torso = parts.torso.part;
  if (!head || !(head.frame.size > 0)) return null;
  const width = head.frame.size, pivot = head.frame.origin, marks = findFace(source).marks;
  const hipsBone = source.bone('lowerBody'), hips = hipsBone >= 0 ? source.bones[hipsBone].rest[1] : -Infinity;
  // Where her face ends, in the head's box: above the brows, behind the eyeballs, out past the cheeks. No feature is on the rim.
  let brow = 0.62, eyeball = 0.12, top = 1.1, back = -0.45, chin = 0;
  if (marks) {
    brow = (marks.eyeMid[1] + 0.35 * marks.spacing - pivot[1]) / width;
    for (let i = 1; i < marks.brows.length; i += 3) brow = Math.max(brow, (marks.brows[i] - pivot[1]) / width);
    chin = Math.min(0, (marks.chinY - pivot[1]) / width - 0.05); // the whole face is above the fade
    eyeball = (marks.ballZ - pivot[2]) / width;
    for (const points of [marks.lips, marks.features]) for (let i = 2; i < points.length; i += 3) eyeball = Math.min(eyeball, (points[i] - pivot[2]) / width);
  }
  top = Math.max(brow + 0.3, top); back = Math.min(eyeball - 0.35, back);
  const bodyPivot = torso?.frame.origin ?? null, armL = source.bone('armLeft'), armR = source.bone('armRight');
  const half = torso ? torso.frame.size / 2 / width : 1;
  const shoulder = torso && armL >= 0 && armR >= 0 ? Math.max(0.25, ((source.bones[armL].rest[1] + source.bones[armR].rest[1]) / 2 - torso.frame.origin[1]) / width) : 1;
  const attribute: (Float32Array | null)[] = [], reach: (Float32Array | null)[] = [];
  let peak = 0;
  source.meshes.forEach((mesh, m) => {
    const count = mesh.rest.length / 3, h = head.weights[m], t = torso?.weights[m] ?? null, hang = head.hang[m];
    let out: Float32Array | null = null;
    for (let v = 0; v < count; v++) {
      const hv = h?.[v] ?? 0, tv = t?.[v] ?? 0;
      if (!(hv > 0) && !(tv > 0)) continue;
      const x = mesh.rest[v * 3], y = mesh.rest[v * 3 + 1], z = mesh.rest[v * 3 + 2], feet = ease5((y - hips) / (ABOVE_HIPS * width));
      if (!(feet > 0)) continue; // at and under the hips: strictly nothing
      let a = 0, rim = 0, body = 0, front = 0;
      if (hv > 0) {
        const qx = (x - pivot[0]) / width, qy = (y - pivot[1]) / width, qz = (z - pivot[2]) / width;
        a = hv * feet * ease5((qy - chin + BELOW) / BELOW) * reachOf(Math.hypot(qx, qy, qz) / ROOM);
        const crown = ease5((qy - brow - 0.04) / (top - brow - 0.04)), behind = ease5((eyeball - 0.04 - qz) / (eyeball - 0.04 - back)), aside = ease5((Math.abs(qx) - 0.52) / 0.3);
        const place = 1 - (1 - crown) * (1 - behind) * (1 - aside), ends = (hang?.[v] ?? 0) * freeOfPhysics(owned[m]?.[v] ?? 0);
        rim = a * (1 - (1 - place) * (1 - ends));
      }
      if (tv > 0 && bodyPivot) {
        const qx = (x - bodyPivot[0]) / width, qy = (y - bodyPivot[1]) / width, qz = (z - bodyPivot[2]) / width;
        body = tv * feet;
        front = body * ease5(1 - Math.abs(qx) / (1.15 * half)) * ease5(1 - Math.abs(qy - 0.42 * shoulder) / (1.15 * Math.max(shoulder, 0.6))) * ease5((qz + 0.08) / 0.4);
        if (front > peak) peak = front;
      }
      if (a <= 0 && body <= 0) continue;
      out ??= new Float32Array(count * 4);
      out[v * 4] = a; out[v * 4 + 1] = rim; out[v * 4 + 2] = body; out[v * 4 + 3] = front;
    }
    attribute.push(out); reach.push(out && new Float32Array(count));
    if (out) for (let v = 0; v < count; v++) reach[m]![v] = Math.min(1, out[v * 4] + out[v * 4 + 2]);
  });
  // The fullest place of her chest goes all the way, whatever the model's proportions (at most three times: never a speck blown up).
  if (peak > 0) { const k = Math.min(3, 1 / peak); for (const values of attribute) if (values) for (let i = 3; i < values.length; i += 4) values[i] *= k; }
  if (!reach.some(Boolean)) return null;
  return { attribute, reach, width, head: { bone: head.frame.bone, pivot }, body: torso ? { bone: torso.frame.bone, pivot: torso.frame.origin } : null, shoulder };
}

/** What the boxes show this frame (head widths; turns in radians): the shader's uniforms as plain numbers. */
export interface BoxShown {
  readonly turn: number[]; readonly move: number[]; readonly crown: number[];
  readonly twist: number[]; readonly shoulder: number[]; readonly chest: number[];
}
export const boxStill = (): BoxShown => ({ turn: [0, 0, 0], move: [0, 0, 0], crown: [0, 0, 0], twist: [0, 0, 0], shoulder: [0, 0, 0], chest: [0, 0, 0] });

/** The shader's body in numbers (tests and measures; box-tool.ts BODY is the same line for line): the head's share and the body's, each in its own box (head widths). */
export function boxMove(weights: readonly number[], head: BoxPoint, body: BoxPoint, shoulderLine: number, shown: BoxShown): { head: number[]; body: number[] } {
  const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const turn = cross(shown.turn, head), twist = cross(shown.twist, body), u = Math.min(1, Math.max(0, body[1] / shoulderLine)), s = u * u * (3 - 2 * u);
  const [a, rim, b, front] = weights;
  return { head: [0, 1, 2].map(i => a * (FACE_SHARE * turn[i] + shown.move[i]) + rim * ((1 - FACE_SHARE) * turn[i] + shown.crown[i])),
    body: [0, 1, 2].map(i => b * (twist[i] + s * shown.shoulder[i]) + front * shown.chest[i]) };
}
