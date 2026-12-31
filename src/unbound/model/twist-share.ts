/**
 * The forearm's share of the hand's twist, on a model without a forearm twist bone (docs/claude/2026-12-09-akimbo-round8.md).
 *
 * The standard skeleton has 手捩 (wristTwist) between the elbow and the wrist, as Gene does; a motion's 手捩 and her own arm layers
 * (arm-two-bone.ts puts the hand's turn about the forearm there) turn it. A model without that bone (a VRM: upper arm, lower arm, hand)
 * used to show the whole turn at the wrist: the transfer gave its lower arm the elbow's turn and its hand everything below. But the hand
 * turns about the forearm's line in the forearm (the radius rolls round the ulna along its whole length), and the skin round the wrist,
 * blended between the lower arm and the hand, wrings thin when the wrist alone carries it. On her hands-on-hips that turn is 100–120
 * degrees; on the fourth model the hand's skin came out through her fitted cuff (35 of 60 hand-skin vertices under her left cuff, up to
 * 0.49 palm lengths out, round 8).
 *
 * So the model's lower arm takes `TWIST_SHARE.wrist` of the 手捩 turn about the forearm's own line, and the hand the rest (its world turn
 * is unchanged, so the hand is where it was): the split a humanoid retargeter gives a forearm without twist bones (half by default).
 * The turn is read the short way round (within ±180 degrees), so the forearm never winds the long way.
 *
 * Near half a turn the share eases to none (AKIMBO8 F45). At exactly 180 degrees the short way has two answers, +180 and -180, and
 * half of each is a different turn of the forearm (+90, -90). With a fixed half, a twist going from 178 to 182 degrees threw the
 * forearm from +89 to -89 degrees in one frame, while the hand stayed put. A continuous share has to be whole or none at 180 degrees.
 * So past `full` it eases to none, where the wrist carries the whole turn, as it did before the share.
 *
 * Why this rather than remembering the last frame's side (unwrapping):
 * - the share stays a function of the pose alone, the same whichever frame it is read on (measure-ahead, previews, replays);
 * - unwrapping would give the same pose a forearm turned +90 or -90 by the side the twist came from; it would only do better where a
 *   twist rests at 180, past what a forearm can turn (AKIMBO9 F52). Past `full` a quick custom twist rolls the forearm back by up to
 *   about 2.8 times the hand's step (11 degrees a frame at 4), spread over the 40 degrees of the band;
 * - across the band the wrist carries `angle - share` against the `angle` it would carry alone, and the elbow `share` against
 *   none: the share moves twist from the wrist to the elbow, and the wrist (the larger, or equal, of the two) is never worse than
 *   without it. The elbow takes at most 70.5 degrees, at a 141.96 degree twist — 6.5 past the 64 that the bundled motions' 128
 *   already give it — and eases back to none at 180.
 *
 * The bundled motions turn 手捩 at most 128 degrees (hide-laugh on One, AKIMBO8), inside `full`, so they show the plain half.
 */
import { type Quaternion, type Vector3 } from 'three';

export const TWIST_SHARE = Object.freeze({
  /** The share of 手捩's turn a model without it shows on its lower arm (the rest stays at the wrist). */
  wrist: 0.5,
  /** Up to this twist (radians) the lower arm takes its whole share; past it the share eases to none at half a turn (F45). */
  full: 140 * Math.PI / 180,
});

/**
 * `out` = the turn about unit `axis` by `share` of `local`'s own turn about that axis (its twist, read the short way round), the
 * share eased to none between `TWIST_SHARE.full` and half a turn so the result is continuous through 180 degrees. Returns `out`.
 */
export function twistShare(local: Quaternion, axis: Vector3, share: number, out: Quaternion): Quaternion {
  let dot = local.x * axis.x + local.y * axis.y + local.z * axis.z, w = local.w;
  if (w < 0) { dot = -dot; w = -w; }
  const angle = dot === 0 && w === 0 ? 0 : 2 * Math.atan2(dot, w);
  const past = (Math.abs(angle) - TWIST_SHARE.full) / (Math.PI - TWIST_SHARE.full);
  const ease = past <= 0 ? 1 : past >= 1 ? 0 : 1 - past * past * (3 - 2 * past);
  return out.setFromAxisAngle(axis, share * ease * angle);
}
