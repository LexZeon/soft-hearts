/**
 * She comes near by herself; the camera does not push (I-271). The user's camera is set for where she stood then (`refSize`). When she comes
 * nearer than that, one step of hers is seen whole (the camera stays, she grows). Nearer still (a peek, a kiss, your pull), the camera hands
 * the picture over to her: 1 up to that step, 0 once she is close, by how near she is and nothing else, so it is as smooth as her walk and the close moments end in the picture they were made for.
 * She only ever looks bigger the nearer she comes: what is given back is always a little less than what she gains, so the ramps of the
 * hand-over get steeper, and past what a steep one can do its end moves nearer, the more the camera had made of her.
 */

/** 0..1 over 0..1 with rounded ends `a` wide (share of the way) and even between them: the gentlest slope that still starts and ends softly. */
function even(u: number, a: number): number {
  const x = Math.min(1, Math.max(0, u)), top = 1 / (1 - a);
  return x < a ? top * x * x / (2 * a) : x > 1 - a ? 1 - top * (1 - x) * (1 - x) / (2 * a) : top * (x - a / 2);
}
/** The most of what she gains that is given back. */
const GIVEN_BACK = 0.92, ROUND = 0.36;
/** One step of hers, as a size: a little over the largest answer.ts gives (1.3). Shorter where the way to the close-up is too short for it. */
const STEP = Math.log(1.35);

/** `size`: hers by herself now; `closeSize`: where the picture is all hers again (rig.ts HANDED_AT). */
export function cameraShare(size: number, refSize: number | null, zoom: number, closeSize: number): number {
  if (refSize === null || !(refSize > 0) || !(size > refSize)) return 1;
  const made = Math.max(0, Math.log(zoom > 0 ? zoom : 1));
  const toClose = closeSize > refSize ? Math.log(closeSize / refSize) : 0, least = Math.max(Math.log(1.7), made / (GIVEN_BACK * 0.95));
  const step = Math.min(STEP, Math.max(0, toClose - least)), way = Math.max(toClose - step, least);
  return 1 - even((Math.log(size / refSize) - step) / way, Math.min(ROUND, 1 - made / way / GIVEN_BACK));
}
