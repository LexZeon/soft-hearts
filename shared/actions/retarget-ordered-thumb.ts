/**
 * 2026-12-20 (Codex T-1682, T-1685): a thumb the profile left out for its numbering (1-2-3, a lone 3) used to get no slots, so a motion file's
 * thumb tracks fell back to the same name: 親指１ (the source's second joint) drove the rig's first, and the source's joint 0 was lost. The
 * hand shapes already pose such a thumb by its own order (src/unbound/arm-reach.ts); the retarget reads the same ordered list
 * (shared/foundation/thumb-joints.ts): the source's 0-1-2 drive the rig's first, second and third thumb joints. A chain that does not hang
 * together, or a thumb the profile mapped (every 0-1-2 rig), is left exactly as it was.
 *
 * Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947, T-1950): the joints are the hand's own,
 * by the rule every finger reader uses (hand-ownership.ts, through handThumbJoints). This used to scan every bone of the skeleton by what its
 * name says and require each name once in the whole model, so a bare 右親指３ hung on the wrist beside a whole 右親指１ → 右親指２ → RightThumb3
 * shared the last joint's number and the thumb got no slots at all (its tracks fell by name onto the wrong joints, as before T-1682); a helper of
 * a thumb's name under her chest did the same. Now a bone off the chain or outside the hand is never a joint, and never stops the real ones.
 * Moved out of motion-retarget.ts (at its size limit) with this change.
 *
 * Returns the sides whose thumb the profile left out for its numbering and that still have no ordered slots (a chain that does not hang
 * together, a name two of its own joints share): their names are shifted against the source's, so the retarget binds none of that thumb's
 * tracks by name and lists them lost (Codex T-1950, T-1953: such a thumb used to take the source's joint 1 on its first joint and 2 on its
 * second, 23° / 37° / 0° where the source says 11° / 23° / 37°, and the fit said ok with nothing lost).
 */
import type { ModelProfile } from '../stage';
import { HandOwnership, indexedBones, type OwnedBone } from '../foundation/hand-ownership';
import { handThumbJoints, thumbShapeRows } from '../foundation/thumb-joints';
import { fingerPartOfName } from '../foundation/universal-skeleton';
import type { RetargetRig, RigBone } from './motion-retarget';

export function orderedThumbSlots(bones: readonly RigBone[], profile: ModelProfile, slots: RetargetRig['slots'], fingers: NonNullable<RetargetRig['fingers']>): ('Left' | 'Right')[] {
  const unordered: ('Left' | 'Right')[] = [];
  let held: { hands: HandOwnership<OwnedBone>; index: Map<OwnedBone, number> } | null = null;
  for (const side of ['Left', 'Right'] as const) {
    if (!profile.bones.fingerIssues.some(row => row.finger === `thumb${side}` && row.reason === 'numbering')) continue;
    if (([0, 1, 2] as const).some(row => fingers[`thumb${row}${side}`] !== undefined)) continue;
    unordered.push(side); // taken back below once its joints are found in order
    const wrist = slots[`wrist${side}`];
    if (wrist === undefined || profile.bones.ambiguous.some(row => row.bone === `wrist${side}`) || profile.bones.duplicates.includes(`wrist${side}`)) continue;
    if (!held) { const owned = indexedBones(bones); held = { hands: new HandOwnership(owned), index: new Map(owned.map((bone, i) => [bone, i])) }; }
    const { hands, index: indexOf } = held, hand = side === 'Left' ? 'left' : 'right';
    const joints = handThumbJoints(hands, hand);
    const index = (bone: OwnedBone) => indexOf.get(bone) ?? -1;
    const under = (child: number, ancestor: number) => { for (let at = bones[child].parent, steps = 0; at >= 0 && steps <= bones.length; at = bones[at].parent, steps++) if (at === ancestor) return true; return false; };
    // Every numbered thumb bone of this hand must be one of them: a name two of its bones share drops a joint and the rest would take its place.
    const named = hands.fingerBones(hand).filter(bone => { const part = fingerPartOfName(bone.name); return part?.finger === 'thumb' && part.side === hand && !part.tip && part.joint !== null; });
    if (named.length !== joints.length) continue;
    if (!joints.length || !under(index(joints[0].bone), wrist) || joints.some((joint, k) => k > 0 && !under(index(joint.bone), index(joints[k - 1].bone)))) continue;
    for (const row of thumbShapeRows(joints)) fingers[`thumb${row.joint as 0 | 1 | 2}${side}`] = index(row.bone);
    unordered.pop();
  }
  return unordered;
}
