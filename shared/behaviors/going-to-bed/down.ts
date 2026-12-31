/**
 * How long she stands there and sits before she lies down, on a night with its own pose. Pure. Her mood is already in the times that come in
 * (sleep-body/schedule.ts settleTimes: N holds her up longer, E less; falling-asleep/temper.ts dwellS); here they only get shorter: she has walked
 * to bed asleep on her feet, and standing on for half a minute read as frozen, not as sleepy. A dwell under 0: she begins to go down before she has quite
 * come to rest on her heels; a full stop there, both ends of it slow, read as a still picture (round 11).
 */
import { GOING_TO_BED_KNOBS, type GoingToBedKnobs } from './knobs';

export function bedTimes(times: { sitDelay: number; sitDwell: number }, k: GoingToBedKnobs['down'] = GOING_TO_BED_KNOBS.down): { sitDelay: number; sitDwell: number } {
  return { sitDelay: times.sitDelay * k.wait, sitDwell: Math.min(k.satMaxS, Math.max(k.satMinS, k.satMinS + times.sitDwell * k.sat)) };
}
