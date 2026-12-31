/**
 * The hand laid on her own side (docs/claude/2026-12-08-akimbo-plan.md, 12-09 "F3", DeepSeek AKIMBO2 "F7"–"F9"): where the palm goes,
 * which way the hand leans and rolls, how far each finger bends at its knuckle and the thumb turns at its root, from her surface under
 * the whole hand, every frame.
 *
 * Why: one fixed hand direction cannot lie on every body. On a waist that widens into the hip below (One's coat) fingers pointing down
 * and back went a palm's length into her; on a straight one, turned out, they would hover. A real hand on a hip lies on her: the palm
 * follows her side's slope and its roll round her, each finger drapes along its own strip of her, the thumb rests on her front, a little
 * bent in where she curves away, a little straightened where she bulges, never into her.
 *
 * The parts (round 4, one job each; this file only runs them in order): hand-rows.ts (where the rays go), surface-layout.ts (her side as
 * they found it, read at a point), lone-hit.ts (a lone hit eased down), fit-math.ts (smooth maths, the least squares plane),
 * digit-rest.ts (each digit rested on her), side-surface-config.ts (the tuning and the result).
 *
 * How (pure maths, nothing kept between frames):
 *  - waist-measure.ts casts rays at her side along the hand's line (wrist, palm, knuckles, three points down the fingers, each across
 *    the hand's width and at each finger's own place, and the thumb's points, digit-shape.ts) and keeps each outermost hit, anchor-local
 *    (上半身), with where it is in her lower body's frame and how much of it rides there (`w`, from her skin weights);
 *  - each frame each hit is re-placed: (1 − w) × where it was on 上半身 + w × where 下半身 carries it now (her hips sway under the hand);
 *  - a lone hit standing out of its neighbours (a strap end, a bow, a buckle under one ray) is eased down to them: how far it stands
 *    above the higher of its neighbours across the hand (its own row) and above the higher of its neighbours along the hand (the rows
 *    before and after it, nearest across), the lesser of the two, the side's slope taken out; that counts less from 0.07 palm lengths and
 *    not at all from 0.14 (smoothly). A ridge along the hand (her side's crest, a strap down her side) or across it (a belt) has high
 *    neighbours one way and stays; so does a round side (no hit stands above its higher neighbour). AKIMBO2 F8: one strap ray lifted
 *    the palm 0.29 → 1.20 palm lengths and bent the fingers 33°;
 *  - the hand's plane over her side: out(s, u) = a + b·s + c·u (s along the hand, u across it). The slopes b, c by weighted least
 *    squares through the hits lifted by the hand's half thickness there (`clear`; the palm's rows count most, the fingers' least),
 *    softly bounded; a, raised by a soft maximum of what of the wrist, palm and knuckle rows is above the plane (on her, not into her,
 *    not by a fixed gap); each digit, as this model's really is (digit-shape.ts: its joints and tip in the on-body shape, its own turn
 *    axis): the turn at its root that rests it on her, every point of it outside her surface under where the turn carries it (a finger
 *    curls in at most 35° and straightens 12°; the thumb turns toward her 20°, away 50°; all softly); where even that would touch her,
 *    the whole hand comes up by what is left.
 * Every step is smooth in the hits, so a sway moves the hand smoothly; nothing here can jump. A side flaring out steeply under the
 * fingers leaves the palm a little off her (AKIMBO2 F9: 0.53 palm lengths at a 45° kink, 0.24 more than on a straight side): a rigid
 * palm whose fingers straighten at most 12° cannot lie closer; the lean that keeps the wrist on her is already the best one.
 */
import type { Matrix4, Vector3 } from 'three';
import type { WaistSide } from './waist-measure';
import type { DigitShape } from './digit-shape';
import { SIDE_SURFACE, type HandFit } from './side-surface-config';
import { slopes, softClamp, softMax, softPlus } from './fit-math';
import { layoutOf, placed } from './surface-layout';
import { easeLoneHits } from './lone-hit';
import { restStraight, settleDigit, straightFinger, turnDigit, type DigitTurn, type Plane } from './digit-rest';
import { keepTogether } from './finger-group';
import { frontNow } from './thumb-front';
import { bareRoll } from './rest-roll';

export { SIDE_SURFACE, type HandFit } from './side-surface-config';
export { softClamp } from './fit-math';
export { fingerDrop, handRows, middleCurls, THUMB_GRID } from './hand-rows';

/**
 * The hand on her side now. `relative`: her lower body's frame in 上半身's (anchor⁻¹ × lower, this frame), or null to keep the hits where
 * they were measured. `palm`: the palm's length; `knuckle`: where the knuckles are along the hand (both anchor-local units); `digits`:
 * the fingers and the thumb as this model has them (digit-shape.ts), or for a finger only its place across the hand (anchor-local units
 * along `side.across`: a straight finger on from the knuckle, bent by the resting curl the finger rows' `clear` counts). Null when the
 * hits do not fix a plane.
 */
export function fitHand(side: WaistSide, relative: Matrix4 | null, palm: number, knuckle: number, digits: readonly (number | DigitShape)[],
  into: HandFit, scratch: Vector3): HandFit | null {
  const { samples, centre, along, across, out } = side;
  const n = samples.length;
  if (n < 3 || !(palm > 0)) return null;
  const layout = layoutOf(side, palm);
  const { S, U, Y, H, R } = layout;
  for (let k = 0; k < n; k++) {
    const q = placed(samples[k], relative, scratch);
    const dx = q.x - centre.x, dy = q.y - centre.y, dz = q.z - centre.z;
    S[k] = dx * along.x + dy * along.y + dz * along.z; U[k] = dx * across.x + dy * across.y + dz * across.z;
    H[k] = q.x * out.x + q.y * out.y + q.z * out.z;
  }
  // A lone hit standing out of its neighbours (her side's slope taken out) is eased down to them (lone-hit.ts).
  if (!easeLoneHits(layout, samples, palm)) return null;
  const fit = slopes(layout.weights, S, U, Y, palm);
  if (!fit) return null;
  const tau = SIDE_SURFACE.soft * palm, b = softClamp(fit.b, SIDE_SURFACE.lean[0], SIDE_SURFACE.lean[1]);
  // Rolled as her surface is across the hand, not as the hand's own thick spots lean (rest-roll.ts, AKIMBO6 F33).
  const c = softClamp(bareRoll(samples, layout.weights, S, U, Y, palm, layout.B) ?? fit.c, -SIDE_SURFACE.roll, SIDE_SURFACE.roll);
  let a = fit.my - b * fit.ms - c * fit.mu;
  // On (not into) her outermost wrist, palm and knuckle points: a soft maximum of what is above the plane.
  let m = 0;
  for (let k = 0; k < n; k++) if (samples[k].part !== 'finger' && samples[k].part !== 'thumb') R[m++] = Y[k] - (a + b * S[k] + c * U[k]);
  if (!m) return null;
  a += softMax(R, m, tau);
  // Each digit: the turn at its root that rests it on her, every point of it outside her surface under it.
  const bends = into.bends, distal = into.distal ??= [];
  bends.length = distal.length = digits.length;
  // A digit's point is in the hand's own frame: along the hand (along + b·out, of which 1/√(1 + b²) is along her side, b/√(1 + b²) out)
  // and off it along its normal (out − b·along − c·across, of which 1/√(1 + b² + c²) is out). A finger given by its place is already
  // in her side's frame.
  const lb = 1 / Math.sqrt(1 + b * b), ln = 1 / Math.sqrt(1 + b * b + c * c);
  let left = -Infinity;
  // The thumb reads the front of her hip round her axis (thumb-front.ts), its hits re-placed by her sway as the side's are.
  const plane: Plane = { a, b, c, lb, ln, palm, layout, S, U, H, side, front: side.front ? frontNow(side.front, relative) : null };
  // Each digit's turn onto her, then the four fingers kept together (finger-group.ts: none curls far past the least curled), then each
  // settled: its curl past the knuckle and what is left of it.
  const turns: (DigitTurn | null)[] = [], lifts: number[] = [], fingers: boolean[] = [];
  for (const digit of digits) {
    const turn = typeof digit === 'number' ? null : turnDigit(digit, plane);
    turns.push(turn); lifts.push(turn?.t ?? 0); fingers.push(!!turn && typeof digit !== 'number' && digit.finger !== 'thumb');
  }
  keepTogether(lifts, fingers, SIDE_SURFACE.together, SIDE_SURFACE.bendSoft);
  for (let j = 0; j < digits.length; j++) {
    const digit = digits[j], turn = turns[j];
    if (turn) turn.t = lifts[j];
    const rested = typeof digit === 'number' || !turn ? restStraight(straightFinger(digit as number, layout, samples, S, U, H, knuckle), plane) : settleDigit(digit, plane, turn);
    bends[j] = rested.turn; distal[j] = rested.distal;
    left = Math.max(left, rested.left);
  }
  // Where even a digit's farthest turn would touch her: the whole hand comes up by what is left (the largest, eased in from below; a
  // lone hit under a finger or the thumb was eased down to its neighbours above).
  if (Number.isFinite(left)) a += softPlus(left, tau);
  if (![a, b, c, ...bends, ...distal].every(Number.isFinite)) return null;
  into.a = a; into.b = b; into.c = c;
  return into;
}
