/** Which way her face points now: yaw in her world (rad, 0 = straight at the viewer's side, her left +), as last drawn; null without a head bone. */
import type { Bone } from 'three';

export function headFacing(head: Bone | null | undefined): number | null {
  if (!head) return null;
  const m = head.matrixWorld.elements, yaw = Math.atan2(m[8], m[10]); // the bone's own +z in the world
  return Number.isFinite(yaw) ? yaw : null;
}
