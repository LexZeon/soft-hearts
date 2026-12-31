/**
 * A finger curled on past its knuckle where her side still falls away under its tip (round 4: DeepSeek AKIMBO3's "joints 2 and 3 bend
 * to the surface", and the coordinator's web notes §4: each finger's middle and end joints each about their own curl axis, not a chain
 * solved as a whole).
 *
 * Why: lying back along her side, the fingers cross from her side round to the back of her waist, which curves away from them. A finger
 * turned as one (its curl shared out along its joints by fixed shares, digit-shape.ts CURL_SHARES) stops when its middle joint touches
 * her, and its tip is left in the air (Gene's middle fingertip 0.30 palm lengths off her at the back of her waist); a bigger turn as one
 * presses the middle joint into her and lifts the whole hand. A real finger wraps: the knuckle stays, the joints past it curl on.
 *
 * How: after the finger's turn (digit-rest.ts restDigit), a second turn t2 past the knuckle only (each joint past it by its `distal`
 * share, about its own curl axis as posed), solved the same way (fit-math.ts solveTurn) for the points it moves (the joint past the
 * middle one and the tip): the least that keeps them SIDE_SURFACE.distalMargin palm lengths off her, softly bounded (SIDE_SURFACE.distal:
 * curled on at most 20°, never straightened). The knuckle's segment does not move, so what the first turn made touch stays as it was.
 * Smooth in her hits, like every step of the fit.
 *
 * Measured (round 4, the hold at 60 fps): Gene's fingertips 0.12–0.30 → 0.05–0.19 palm lengths off her, the palm unchanged (0.20–0.23);
 * Mumi and One unchanged (their sides leave the fingers room). Curled on up to 35° (or straightening as well), the passes read her where
 * the rays only graze the back of her waist, a tip went 0.01 into her and the hand lifted 0.19 palm lengths to keep it out; the margin
 * keeps the curl from settling on a surface its last pass read ahead of where it is.
 */
import type { DigitShape } from './digit-shape';
import type { DigitAt } from './digit-rest';
import { SIDE_SURFACE } from './side-surface-config';
import { solveTurn } from './fit-math';

/**
 * The further curl past the knuckle, in the digit's lifting terms (as restDigit's t), given its turn `t`; 0 for a finger with fewer than
 * two joints. `floor`: the least rate a point is given (restDigit's).
 */
export function restDistal(digit: DigitShape, t: number, at: DigitAt, floor: (i: number) => number, palm: number): number {
  const chain = digit.chain;
  if (!chain || chain.length < 2) return 0;
  // Point i lies past joints 0 … i: the points past the knuckle's own segment (i ≥ 1) move with the curl past it.
  const asks = (i: number) => i >= 1 && floor(i) > 0;
  const margin = SIDE_SURFACE.distalMargin * palm;
  const read = (i: number, t2: number) => { const here = at(i, t, t2, true); return { short: here.short + margin, rate: here.rate }; };
  return solveTurn(digit.points.length, asks, read, floor, -SIDE_SURFACE.distal[1], -SIDE_SURFACE.distal[0], SIDE_SURFACE.bendSoft);
}
