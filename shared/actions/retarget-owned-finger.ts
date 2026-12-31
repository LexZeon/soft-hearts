/**
 * Finger tracks bind by name only inside their own hand (2026-12-20, docs/claude/2026-12-20-finger-ownership.md; shared/foundation/hand-ownership.ts;
 * Codex T-1799, T-1802): the retarget's by-name route and its lost report (motion-retarget.ts) read the same rule as the clip binders.
 * Round 2 (Codex T-1870): the hand is the one HandOwnership finds on the rig's bones (the wrist at the end of the arm chain), the very rule the
 * clip binders use, so the retarget can never count a finger as bound in a hand the players do not see.
 */
import { HandOwnership, indexedBones, type OwnedBone } from '../foundation/hand-ownership';
import { fingerPartOfName } from '../foundation/universal-skeleton';
import type { RetargetRig } from './motion-retarget';

type Rig = Pick<RetargetRig, 'bones' | 'slots'>;

const handsOf = new WeakMap<readonly unknown[], { hands: HandOwnership<OwnedBone>; index: Map<OwnedBone, number> }>();

/**
 * The one bone of `rig` that a track named `name` drives in its own hand (HandOwnership.finger with the exact name only): what the clip binders
 * take for a track of that name (the action player, the base mixer). undefined: none (a bone of that name only elsewhere, under her chest; no
 * wrist on that side), or two in the hand that could be it.
 */
export function ownedFingerIndex(rig: Rig, name: string): number | undefined {
  if (!fingerPartOfName(name)) return undefined;
  let held = handsOf.get(rig.bones);
  if (!held) {
    const bones = indexedBones(rig.bones);
    held = { hands: new HandOwnership(bones), index: new Map(bones.map((bone, i) => [bone, i])) };
    handsOf.set(rig.bones, held);
  }
  const bone = held.hands.finger(name, false).bone;
  return bone ? held.index.get(bone) : undefined;
}

/** A track of `name` binds on `rig` by name: a finger name to the bone of its own hand (ownedFingerIndex), any other to a name no other bone shares. */
export function bindsByName(rig: Rig, name: string, count: number | undefined): boolean {
  return fingerPartOfName(name) ? ownedFingerIndex(rig, name) !== undefined : count === 1;
}
