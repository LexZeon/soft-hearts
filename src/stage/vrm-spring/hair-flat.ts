/**
 * docs/claude/2026-12-25-sleepy-way-round11.md: a whole sheet of back hair on one row of bones (VRoid) lies down flat.
 *
 * The springs only point each bone at its tail. As she lies on her side that row lay on the floor, but the sheet, 40 cm from edge to edge, still
 * stood on its edge as her head has it: half in the air over her, half in the floor. So each bone also turns about its own length until the sheet's
 * width is level, its upper edge going down away from her (the side of her head it grows on). Hair on the side of her head is level by then: it gets none.
 */
import { Quaternion, Vector3 } from 'three';

/** Rest, in the space given by `inverse`: which way this hair stands off her head, level, and the sheet's width across that. Null: it grows on top. */
export function sheetAt(root: Vector3, head: Vector3, least: number, inverse: Quaternion): { out: Vector3; side: Vector3 } | null {
  const out = root.clone().sub(head).setY(0); if (out.length() < least) return null;
  out.normalize(); return { side: new Vector3(-out.z, 0, out.x).applyQuaternion(inverse), out: out.applyQuaternion(inverse) };
}

/** `turned` (a bone's world turn, pointing along `along`) turned about its length by `share` of what makes its `side` (its own space) level. `out`: world.
 * `before`: how it was turned a step ago. `laid` (0..1): this part of it lies on something, and then it does not stand on its edge whichever way that is, but on
 * its outer face: a lock's bone runs nearer that one, so the less of it is in what it lies on. */
export function layFlat(turned: Quaternion, along: Vector3, side: Vector3, out: Vector3, share: number, laid = 0, before?: Quaternion): void {
  level.set(-along.z, 0, along.x); const flat = level.length(); if (!(share > 0) || flat < 1e-3) return; // hanging straight down: any way round is as good
  level.divideScalar(flat); let away = level.dot(out); if (away < 0) { level.negate(); away = -away; }
  edge.copy(side).applyQuaternion(turned); edge.addScaledVector(along, -edge.dot(along)); const wide = edge.length(); if (wide < 1e-3) return;
  edge.divideScalar(wide); const upper = edge.y < 0 ? -1 : 1; edge.multiplyScalar(upper);
  // Fading where the way to turn would change over, so that it never does so at once.
  const near = edge.dot(level), sure = Math.min(1, Math.max(0, (near + 0.95) / 0.5)) * Math.min(1, away * 1.5), much = share * flat * Math.min(1, wide * 2); let angle = Math.atan2(across.crossVectors(edge, level).dot(along), near) * sure;
  if (laid > 0) {
    level.set(along.z, 0, -along.x).multiplyScalar(upper / flat);
    let over = Math.atan2(across.crossVectors(edge, level).dot(along), edge.dot(level));
    if (before) { const now = twistFrom(turned, before, along), round = 2 * Math.PI; for (const other of [over - round, over + round]) if (Math.abs(other * much - now) < Math.abs(over * much - now)) over = other; } // the way round it already went
    angle += (over - angle) * laid;
  }
  turned.premultiply(twist.setFromAxisAngle(along, angle * much));
}
/**
 * `turned` (pointing along `along`) about its own length no more than `most` (rad) away from `before`, and within `LAG` of it only `share` of the way there, brought along the shortest way: which way
 * round a bone comes to point somewhere has places where it changes over at once (pointing back against its rest, a sheet over its edge). How far it went.
 */
export function turnedNoFaster(turned: Quaternion, before: Quaternion, along: Vector3, most: number, share = 1): number {
  const angle = -twistFrom(turned, before, along);
  const by = Math.sign(angle) * Math.min(most, Math.abs(angle) * share + Math.max(0, Math.abs(angle) - LAG));
  if (by !== angle) turned.premultiply(twist.setFromAxisAngle(along, by - angle));
  return Math.abs(by);
}
/** From `turned` to `before` brought to point the same way (`along`): how far about their length (rad). */
function twistFrom(turned: Quaternion, before: Quaternion, along: Vector3): number {
  carried.setFromUnitVectors(across.copy(along).applyQuaternion(twist.copy(turned).invert()).applyQuaternion(before), along).multiply(before);
  twist.copy(turned).invert().premultiply(carried); const angle = 2 * Math.atan2(twist.x * along.x + twist.y * along.y + twist.z * along.z, twist.w);
  return angle > Math.PI ? angle - 2 * Math.PI : angle < -Math.PI ? angle + 2 * Math.PI : angle;
}
const LAG = 0.2;
const carried = new Quaternion();
const level = new Vector3(), edge = new Vector3(), across = new Vector3(), twist = new Quaternion();
