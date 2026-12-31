/**
 * The hand's roll across her side (side-surface.ts, akimbo round 7, DeepSeek AKIMBO6 F33): from her surface under the hand with the
 * hand's ordinary clearances, not with what its own thick spots add (hand-thickness.ts). The lean along the hand and the height still
 * take those in.
 *
 * Why: a glove or a cuff is thick at the heel of the hand, more on one edge than the other (One's: 0.24 palm lengths more at the
 * thumb's edge of the wrist than at the little finger's). In the least squares through her hits that lifted one edge of the hand and
 * rolled the other up with it: the little finger hung 0.33 palm lengths off her (0.525 when the palm's hits read her shirt cuff too,
 * round 6) while the index side touched. A thick heel tilts the hand along its length, wrist up and fingers down onto her; across its
 * width the hand follows her, as a bare one does, and the plane is raised onto the outermost point as before.
 */
import { slopes } from './fit-math';
import { SIDE_SURFACE } from './side-surface-config';
import type { SideSample } from './waist-measure';

/** The ordinary clearance of a wrist, palm or knuckle hit (side-surface-config.ts), null for the digits' (never thickened). */
export function ordinaryClear(part: SideSample['part']): number | null {
  const { clear } = SIDE_SURFACE;
  return part === 'wrist' ? clear.wrist : part === 'palm' ? clear.palm : part === 'knuckle' ? clear.knuckle : null;
}

/**
 * The least squares roll through her hits lifted by the ordinary clearances: `Y` (each hit's height lifted by its own clearance,
 * anchor units), less what the hand's thickness added over the ordinary (`samples[k].clear` past `ordinaryClear × palm`). `scratch`
 * holds the bare heights (at least `samples.length`). null when the hits do not fix a plane.
 */
export function bareRoll(samples: readonly Pick<SideSample, 'part' | 'clear'>[], weights: Float64Array, S: Float64Array, U: Float64Array,
  Y: Float64Array, palm: number, scratch: Float64Array): number | null {
  for (let k = 0; k < samples.length; k++) {
    const ordinary = ordinaryClear(samples[k].part);
    scratch[k] = Y[k] - (ordinary === null ? 0 : Math.max(0, samples[k].clear - ordinary * palm));
  }
  return slopes(weights, S, U, scratch.subarray(0, samples.length), palm)?.c ?? null;
}
