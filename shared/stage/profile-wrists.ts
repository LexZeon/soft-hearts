/**
 * The model profile's wrists (round 2 of finger ownership, docs/claude/2026-12-20-finger-ownership.md; Codex T-1870, T-1873). The profile
 * used to rank wrist candidates by the alias table (RightWrist before RightHand), while the clip players took the first bone in the skeleton
 * that read as a wrist: on a model with no 右手首 whose chest carries a RightHand before the real RightWrist, the check-up and the retarget
 * said one wrist and the players another, and the greeting's finger track went to the helper under her chest. Now the profile takes the wrist
 * from the same rule as every reader (shared/foundation/hand-ownership.ts wristPick: the end of that side's arm chain, never by order).
 */
import { indexedBones, wristPick, type FingerHand } from '../foundation/hand-ownership';

export type WristSlot = 'wristLeft' | 'wristRight';
/** A side's wrist as an index into the profile's bones; `unclear`: two bones could be it, so the profile maps none. */
export interface ProfileWrist { index: number | null; unclear: boolean }

const SLOT: Readonly<Record<FingerHand, WristSlot>> = { left: 'wristLeft', right: 'wristRight' };

/** Both wrists of a skeleton given by parent index (the profile's bones), by the one rule. */
export function profileWrists(bones: readonly { name: string; parent: number }[]): Record<WristSlot, ProfileWrist> {
  const owned = indexedBones(bones), out = {} as Record<WristSlot, ProfileWrist>;
  for (const hand of ['left', 'right'] as const) {
    const pick = wristPick(owned, hand);
    out[SLOT[hand]] = { index: pick.bone ? owned.indexOf(pick.bone) : null, unclear: pick.unclear };
  }
  return out;
}

