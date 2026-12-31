/**
 * The model profile's bones (split out of model-profile.ts on 2026-12-20 when finger ownership round 2 and the unclear-wrist fix took it past
 * its size pin; docs/claude/2026-12-20-finger-ownership.md): which bone of this model is each standard slot, which are its finger joints, and
 * which slots are missing, ambiguous or shared. The wrists come from the one rule every reader uses (profile-wrists.ts). Only buildModelProfile
 * calls this; everything else reads the result through model-profile.ts.
 */
import {
  FINGERS, FINGER_JOINTS, STANDARD_BONES, STANDARD_BONE_ALIASES, fingerPartOfName, normalizeProfileName, standardParents,
  type Finger, type FingerSlot, type StandardBone,
} from '../foundation/universal-skeleton';
import { profileWrists } from './profile-wrists';
import { HandOwnership, indexedBones } from '../foundation/hand-ownership';
import type { BoneSlotEntry, ModelProfile, ProfileBone } from './model-profile';

export function mapBones(bones: readonly ProfileBone[], skinBone?: ArrayLike<number>): ModelProfile['bones'] {
  const normalized = bones.map(bone => normalizeProfileName(bone.name));
  const map: Partial<Record<StandardBone, BoneSlotEntry>> = {};
  const missing: StandardBone[] = [], ambiguous: { bone: StandardBone; names: string[] }[] = [];
  // Round 2 of finger ownership (profile-wrists.ts): the wrists by the one rule every reader uses (the end of the arm chain), not by alias rank.
  const wrists = profileWrists(bones);
  for (const key of STANDARD_BONES) {
    const aliases = STANDARD_BONE_ALIASES[key].map(normalizeProfileName);
    const matches: { index: number; rank: number }[] = [];
    normalized.forEach((name, index) => { const rank = aliases.indexOf(name); if (rank >= 0) matches.push({ index, rank }); });
    const wrist = key === 'wristLeft' || key === 'wristRight' ? wrists[key] : null;
    if (!matches.length || (wrist && wrist.index === null && !wrist.unclear)) { missing.push(key); continue; }
    matches.sort((a, b) => a.rank - b.rank || a.index - b.index);
    const index = wrist ? wrist.index : matches[0].index;
    if (index !== null) map[key] = { index, name: bones[index].name };
    if (matches.length > 1) ambiguous.push({ bone: key, names: matches.slice(0, 4).map(match => bones[match.index].name) });
  }
  // A left/right pair whose "left" lies on the model's right side is flagged, not silently swapped.
  for (const key of ['eye', 'shoulder', 'arm', 'elbow', 'wrist', 'leg', 'knee', 'ankle'] as const) {
    const left = map[`${key}Left`], right = map[`${key}Right`];
    if (left && right && bones[left.index].position[0] < bones[right.index].position[0])
      ambiguous.push({ bone: `${key}Left`, names: [left.name, right.name, 'left-right-mirrored'] });
  }
  const has = (key: StandardBone) => !!map[key];
  const nameCount = new Map<string, number>();
  for (const bone of bones) nameCount.set(bone.name, (nameCount.get(bone.name) ?? 0) + 1);
  // A side whose wrist is unclear (two bones could be it) maps none, and is listed here so every page says why (version 10).
  const unclearWrist = (key: StandardBone) => (key === 'wristLeft' || key === 'wristRight') && wrists[key].unclear;
  const duplicates = STANDARD_BONES.filter(key => (map[key] && (nameCount.get(map[key]!.name) ?? 0) > 1) || unclearWrist(key));
  const slots: Partial<Record<StandardBone, number>> = {};
  for (const key of STANDARD_BONES) if (map[key]) slots[key] = map[key]!.index;
  const fingers = mapFingers(bones, slots, nameCount, skinBone);
  return {
    map, missing, ambiguous, duplicates, fingers: fingers.map, fingerIssues: fingers.issues, parents: standardParents(bones, slots),
    features: {
      ik: bones.some(bone => bone.ik === true) || has('legIkLeft') || has('legIkRight'),
      legIk: has('legIkLeft') && has('legIkRight'),
      armTwist: has('armTwistLeft') && has('armTwistRight'),
      wristTwist: has('wristTwistLeft') && has('wristTwistRight'),
      groove: has('groove'),
      eyes: has('eyeLeft') && has('eyeRight') ? 'pair' : has('eyes') ? 'both-only' : 'none',
    },
  };
}

/**
 * T-213: the finger joints, one group per hand and finger. A group is used only when it is clearly the MMD numbering: every
 * numbered joint inside the range (thumb 0–2, others 1–3) at most once, anything numbered past it only a bare tip (a leaf
 * with no skinned vertices), the joints a chain in number order, and the first under that side's wrist when the wrist is
 * known. Otherwise the whole finger is left out (never shifted or guessed) and the reason is kept.
 */
function mapFingers(bones: readonly ProfileBone[], slots: Partial<Record<StandardBone, number>>, nameCount: ReadonlyMap<string, number>,
  skinBone?: ArrayLike<number>): { map: ModelProfile['bones']['fingers']; issues: ModelProfile['bones']['fingerIssues'] } {
  const descends = (index: number, ancestor: number) => {
    for (let at = bones[index]?.parent ?? -1, steps = 0; at >= 0 && steps <= bones.length; at = bones[at]?.parent ?? -1, steps++) if (at === ancestor) return true;
    return false;
  };
  const groups = new Map<`${Finger}${'Left' | 'Right'}`, { joint: number | null; index: number }[]>();
  // 2026-12-20 (shared/foundation/hand-ownership.ts; Codex T-1797, T-1800): a finger is a bone of its own hand. With the side's wrist known, a bone
  // of a finger's name elsewhere (a helper under her chest) is not in that finger's group: the hand's own joints are mapped, and a name such a
  // helper shares no longer leaves the finger out, since every clip binder takes the bone of that name in its hand (the action player, the
  // base mixer). A finger only such bones carry is left out for its chain, as before. Round 2: no wrist on that side (none on its arm chain,
  // or two that could be it): the players have no hand there and write none of its fingers, so the profile maps none either ('chain').
  const elsewhere = new Set<string>();
  // Round 3 (Codex T-1910): a bone hung alone on the wrist while its finger's chain runs elsewhere in the hand is none of its fingers
  // (hand-ownership.ts offChain), the same rule as every clip player and the arm reach: it is left out, never a second joint of the finger.
  let hands: { owned: ReturnType<typeof indexedBones>; rule: HandOwnership<ReturnType<typeof indexedBones>[number]> } | null = null;
  const offChain = (index: number) => { if (!hands) { const owned = indexedBones(bones); hands = { owned, rule: new HandOwnership(owned) }; } return hands.rule.offChain(hands.owned[index]); };
  bones.forEach((bone, index) => {
    const part = fingerPartOfName(bone.name);
    if (!part || part.tip || offChain(index)) return;
    const side = part.side === 'left' ? 'Left' : 'Right', key = `${part.finger}${side}` as const, wrist = slots[`wrist${side}`];
    if (wrist === undefined || !descends(index, wrist)) { elsewhere.add(key); return; }
    groups.set(key, [...groups.get(key) ?? [], { joint: part.joint, index }]);
  });
  const children = new Set(bones.map(bone => bone.parent));
  const skinned = new Set<number>();
  if (skinBone) for (let vertex = 0; vertex < skinBone.length; vertex++) skinned.add(skinBone[vertex]);
  const tipOnly = (index: number) => !!skinBone && !children.has(index) && !skinned.has(index);
  const map: ModelProfile['bones']['fingers'] = {}, issues: ModelProfile['bones']['fingerIssues'] = [];
  for (const side of ['Left', 'Right'] as const) for (const finger of FINGERS) {
    const key = `${finger}${side}` as const, entries = groups.get(key);
    if (!entries) { if (elsewhere.has(key)) issues.push({ finger: key, reason: 'chain' }); continue; }
    const range = FINGER_JOINTS[finger];
    const joints = entries.filter(entry => entry.joint !== null && range.includes(entry.joint));
    const extra = entries.filter(entry => !joints.includes(entry));
    joints.sort((a, b) => a.joint! - b.joint!);
    // Past the top only a bare tip may be numbered (Mixamo's Index4); a real joint there means the numbers are shifted (a thumb
    // 1–3 whose 1 is the metacarpal), so nothing is guessed. Below the range (人指０) a metacarpal above the chain is fine.
    const fits = (entry: { joint: number | null; index: number }) => entry.joint !== null && (entry.joint > range[range.length - 1]
      ? tipOnly(entry.index) : !!joints.length && descends(joints[0].index, entry.index));
    if (!joints.length || !extra.every(fits)) { issues.push({ finger: key, reason: 'numbering' }); continue; }
    if (joints.some((entry, k) => k > 0 && entry.joint === joints[k - 1].joint) || (slots[`wrist${side}`] === undefined && joints.some(entry => (nameCount.get(bones[entry.index].name) ?? 0) > 1))) {
      issues.push({ finger: key, reason: 'duplicate' }); continue;
    }
    const wrist = slots[`wrist${side}`];
    if ((wrist !== undefined && !descends(joints[0].index, wrist)) || joints.some((entry, k) => k > 0 && !descends(entry.index, joints[k - 1].index))) {
      issues.push({ finger: key, reason: 'chain' }); continue;
    }
    for (const entry of joints) map[`${finger}${entry.joint}${side}` as FingerSlot] = { index: entry.index, name: bones[entry.index].name };
  }
  return { map, issues };
}
