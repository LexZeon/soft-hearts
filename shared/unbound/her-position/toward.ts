/**
 * 2026-12-25 (docs/claude/2026-12-25-behind-walk.md): with others on her screen, the place found beside them may not be the one her word named: hardly
 * that way at all (or the other way), part of the way, or there. She walks only that way; what she hears afterwards is what happened. Pure.
 * 2026-12-26: part of the way has to be a good part of it. A step where a walk was asked is 'no': she was tried moving 0.10 m of 0.5 m and it was
 * journalled as a walk and told her as a change of place. The same holds on the side she is already on: that side is not an arrival by itself.
 */
import type { LookSpot } from '../screen-terms';
import { HER_POSITION_KNOBS, type HerPositionKnobs } from './knobs';

/** 'there': the spot she named, or she crossed into its side of the screen; 'part': a good part of the way but not there; 'no': not that way, or barely. */
export type Toward = 'there' | 'part' | 'no';

/** Short of the spot, she still goes when she gets at least this share nearer (across or in size); less reads as not having moved. */
const PART_AT_LEAST = 1 / 3;

export function towardSpot(here: LookSpot, want: LookSpot, got: LookSpot, k: HerPositionKnobs = HER_POSITION_KNOBS): Toward {
  const off = (spot: LookSpot) => Math.abs(spot.across - want.across), big = (spot: LookSpot) => Math.abs(Math.log(spot.size / want.size)), sameSize = Math.log1p(k.sameSize);
  const acrossAsked = off(here) >= k.sameSpot, sizeAsked = big(here) >= sameSize;
  if (!acrossAsked && !sizeAsked) return 'there';
  /** Nearer by at least `least` of what was asked, and by enough to be seen at all. */
  const nearer = (least: number) => (acrossAsked && off(here) - off(got) >= Math.max(k.sameSpot, off(here) * least)) || (sizeAsked && big(here) - big(got) >= Math.max(sameSize, big(here) * least));
  if (!nearer(PART_AT_LEAST)) return 'no';
  const side = (across: number) => (across < k.leftUntil ? 0 : across > k.rightFrom ? 2 : 1);
  if ((!acrossAsked || off(got) < k.sameSpot || (side(here.across) !== side(want.across) && side(got.across) === side(want.across))) && (!sizeAsked || big(got) < sameSize)) return 'there';
  return 'part';
}

export type FullSide = 'left' | 'middle' | 'right';
/** The sides of the screen she is not on, with spots to try in each (the bands her go-left, go-middle and go-right pick from). */
export function otherSides(here: LookSpot, k: HerPositionKnobs = HER_POSITION_KNOBS): { side: FullSide; spots: LookSpot[] }[] {
  const mine: FullSide = here.across < k.leftUntil ? 'left' : here.across > k.rightFrom ? 'right' : 'middle';
  const bands = { left: [k.leftMin, k.leftMax], middle: [k.middleMin, k.middleMax], right: [k.rightMin, k.rightMax] } as const;
  return (['left', 'middle', 'right'] as const).filter(side => side !== mine)
    .map(side => ({ side, spots: [bands[side][0], (bands[side][0] + bands[side][1]) / 2, bands[side][1]].map(across => ({ across, size: here.size })) }));
}
