/**
 * The four fingers kept together on her (round 5, the coordinator's review of r9: "四指应该并拢，不要张开").
 *
 * Why: each finger rests on her on its own (digit-rest.ts), so where her side rises under the index and falls away under the little
 * finger they turn tens of degrees apart (One: the index straightened 12°, the little finger curled 35°; a private VRM −6° … 21°). Seen
 * from the side the hand opens into a fan and, with the thumb in front, reads as a claw, not a hand laid flat on a hip.
 *
 * How: in lifting terms (a larger lift curls a finger less), no finger curls more than SIDE_SURFACE.together past the least curled one
 * (a soft maximum of the group; 26°, side-surface-config.ts): its lift is raised to at least that, eased in (softplus) so the fit stays smooth in her hits. Only ever
 * less curl, so nothing goes into her; a finger lifted this way may hover a little over a side falling away, and its joints past the
 * knuckle still curl on to her (distal-curl.ts runs after this).
 */
import { softMax, softPlus } from './fit-math';

/**
 * Raises, in place, the lifts of the digits `which` marks to at least the group's softly largest less `spread` (radians, lifting terms;
 * `soft`: how softly). Fewer than two marked: left as they are.
 */
export function keepTogether(lifts: number[], which: readonly boolean[], spread: number, soft: number, scratch: number[] = []): void {
  scratch.length = 0;
  for (let j = 0; j < lifts.length; j++) if (which[j]) scratch.push(lifts[j]);
  if (scratch.length < 2) return;
  const least = softMax(scratch, scratch.length, soft) - spread;
  for (let j = 0; j < lifts.length; j++) if (which[j]) lifts[j] = least + softPlus(lifts[j] - least, soft);
}
