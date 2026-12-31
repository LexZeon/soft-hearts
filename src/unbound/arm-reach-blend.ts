/**
 * How an arm bone is blended from the motion's own pose toward the solved one by the gesture's weight, without a half-turn jump (wrist round
 * 3, docs/claude/2026-12-20-one-wrist-one-owner.md; the back of the hand at the cheek of a turned head, Codex T-1864).
 *
 * A plain slerp takes the shorter way from the motion's rotation to the solved one. When the turn between them passes half a turn while the
 * weight is partway (a hand coming down from her cheek), the shorter way switches sides from one frame to the next and the wrist swings
 * through most of a turn in a frame (134 degrees at 60 fps, measured). Here the way is kept from frame to frame: the turn between the two is
 * taken on the same side as last frame (a quaternion and its negative are the same rotation, its sign says which way round), so passing half a
 * turn goes on smoothly the long way round, and the weight shrinks that turn toward the motion's own. The way is chosen afresh when the hand
 * starts (`ways` cleared), where a plain slerp would choose it too. On the shorter way this is three.js's slerp exactly.
 */
import { Quaternion } from 'three';

const rel = new Quaternion();

/**
 * `out` = `from` turned toward `to` by `w` (0..1), the way round kept in `ways` under `key` (the last frame's turn from→to; none yet: the
 * shorter way, then kept). Clear `ways` when the hand starts afresh.
 */
export function blendKeepingWay<K>(from: Quaternion, to: Quaternion, w: number, ways: Map<K, Quaternion>, key: K, out: Quaternion): Quaternion {
  rel.copy(from).invert().multiply(to).normalize();
  const way = ways.get(key);
  if (way ? rel.x * way.x + rel.y * way.y + rel.z * way.z + rel.w * way.w < 0 : rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  if (way) way.copy(rel); else ways.set(key, rel.clone());
  // The shorter way: three's own slerp (bit for bit what was drawn before wrist round 3).
  if (rel.w >= 0) return out.copy(from).slerp(to, w);
  const s = Math.sqrt(Math.max(0, 1 - rel.w * rel.w));
  if (s < 1e-9) return out.copy(from);
  // The long way round: the turn's angle is past half a turn; the weight takes its share of it about the same axis.
  const angle = 2 * Math.acos(Math.max(-1, Math.min(1, rel.w))) * w, k = Math.sin(angle / 2) / s;
  return out.copy(from).multiply(rel.set(rel.x * k, rel.y * k, rel.z * k, Math.cos(angle / 2)));
}
