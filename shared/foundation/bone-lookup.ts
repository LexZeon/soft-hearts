/**
 * How a bone is found by its MMD names, the same way everywhere a body is posed (I-152 step 2, docs/claude/2026-11-19-vrm-motion-step2.md;
 * 2026-12-14 for the arm writers, docs/claude/2026-12-14-codex-c520-t820.md). First by the exact names the caller lists, so every model
 * that worked before gets exactly the same bones (Gene, Mumi, One's standard body, any model with MMD names); only when none of them is
 * there, by the standard part those names stand for, through the app's alias table (universal-skeleton.ts: 'RightArm', 'right_upperarm',
 * '右上臂' are all armRight; fingers by their joint), so a PMX with renamed bones is found too. Structural only (names, no three.js).
 *
 * Unbound's body (src/unbound/model/figure-bones.ts), its arm reach (src/unbound/arm-reach.ts) and every performer that hands the reach an
 * arm (the hand reach's rig, the give and rock-paper-scissors rigs) use this one lookup, so the wrist a performer raises is the wrist the
 * reach drives: a side the reach can drive is a side the performer finds, and the other way round.
 */
import { fingerSlotOfName, standardBoneOfName } from './universal-skeleton';
import { wholeArm, type ChainBone } from './bone-chain';
import { HandOwnership, fingerHandOf, wristHandOf, type OwnedBone } from './hand-ownership';

/** The standard part a name stands for (a standard bone or a finger joint), or null. */
const partOf = (name: string): string | null => standardBoneOfName(name) ?? fingerSlotOfName(name);

/**
 * The first bone with one of `names`; else the first bone that is the same standard part as one of them; else null. A finger joint that two
 * bones read as (no exact name; DeepSeek c599 #1) is not guessed: neither is taken, as the model profile leaves such a finger out ('duplicate').
 * A finger name (2026-12-20, hand-ownership.ts) stands only for a bone of its own hand, one that hangs below that side's wrist: a bone of that
 * name under her chest is never it, and two of that hand's bones with the name are neither. A wrist name (round 2, hand-ownership.ts wristPick)
 * stands only for that side's wrist on its arm chain: by its exact name first (the wrist bears it), else as the alias; a bone of that name
 * off the chain is never it, and a side whose wrist is unclear has none.
 */
export function boneByNames<B extends OwnedBone>(bones: readonly B[], names: readonly string[], onAlias?: (name: string, bone: B) => void): B | null {
  let hands: HandOwnership<B> | null = null;
  const own = () => hands ??= new HandOwnership(bones);
  for (const name of names) {
    if (fingerHandOf(name)) { const bone = own().finger(name, false).bone; if (bone) return bone; continue; }
    const wristSide = wristHandOf(name);
    if (wristSide) { const wrist = own().wrist(wristSide); if (wrist?.name === name) return wrist; continue; }
    const bone = bones.find(b => b.name === name); if (bone) return bone;
  }
  for (const name of names) {
    const part = partOf(name);
    if (!part) continue;
    if (fingerHandOf(name)) {
      const bone = own().finger(name).bone;
      if (bone) { onAlias?.(name, bone); return bone; }
      continue;
    }
    const wristSide = wristHandOf(name);
    if (wristSide) { const wrist = own().wrist(wristSide); if (wrist) { onAlias?.(name, wrist); return wrist; } continue; }
    const same = bones.filter(b => partOf(b.name) === part);
    if (same.length > 1 && fingerSlotOfName(name)) continue;
    const bone = same[0];
    if (bone) { onAlias?.(name, bone); return bone; }
  }
  return null;
}

/** True when `name` is a finger joint of its hand that two bones of that hand could be (hand-ownership.ts): boneByNames takes neither. */
export function fingerJointAmbiguous(bones: readonly OwnedBone[], name: string): boolean {
  return !!fingerSlotOfName(name) && new HandOwnership(bones).finger(name).ambiguous;
}

/**
 * The arm on `side` that a writer may use (bone-chain.ts wholeArm: one limb by these names, each joint under the one before), found by
 * boneByNames; all three null when it is not whole.
 */
export function armOn<B extends ChainBone>(bones: readonly B[], side: 'right' | 'left'): { upper: B | null; elbow: B | null; wrist: B | null } {
  const prefix = side === 'right' ? '右' : '左'; // ui-zh-ok: MMD bone names inside the model file, not interface text
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  return wholeArm(bones, { upper: boneByNames(bones, [`${prefix}腕`]), elbow: boneByNames(bones, [`${prefix}ひじ`]), wrist: boneByNames(bones, [`${prefix}手首`]) });
}
