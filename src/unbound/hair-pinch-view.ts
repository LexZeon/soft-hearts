import type { Bone, SkinnedMesh } from 'three';
import type { HairPinch } from '../stage';

/** Shared by the two views. Any model with hair and a head: whether its hair has physics bones or not. `enabled`: she can be touched, and the hair switch is on. */
export function attachHairPinch(target: Pick<HairPinch, 'attach'>, figure: { mesh: SkinnedMesh }, head: Bone | null, enabled: () => boolean): boolean {
  if (!head) return false;
  target.attach(figure.mesh, head, enabled);
  return true;
}
