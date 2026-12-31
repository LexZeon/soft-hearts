import { profileBoneState, type ModelProfile } from './model-profile';
import { STANDARD_PART_WORDS, type MorphSlot, type StandardBone } from '../foundation/universal-skeleton'; // direct, not via ../actions: the Unbound window loads this file, and through the page rollup moves the action modules into the chunk both windows share (docs/claude/2026-11-16-overhaul-parts-4.md)

/**
 * I-024 模型体检卡 (docs/claude/2026-11-04-i024-model-check-plan.md): what this model can do, from its profile (A1,
 * shared/stage/model-profile.ts: names matched, then checked by real vertex movement), names haiku matched for slots the
 * profile missed, and the user's own choice on the character page. The stage turns a feature on only from this card,
 * not from "is this the reviewed Gene" (the reviewed Gene keeps its own reviewed amounts). Never changes PMX bytes.
 */
export const MODEL_CAPABILITY_IDS = ['closeEyes', 'lidShape', 'blush', 'mouth', 'sleepPose', 'gesture', 'drowsyFace', 'tears'] as const;
export type ModelCapabilityId = typeof MODEL_CAPABILITY_IDS[number];

/** name: the profile matched a standard name; haiku: haiku matched one of the model's own names (then checked the same way). */
export type CapabilitySource = 'name' | 'haiku' | 'none';
/** The user's choice on the character page; null: follow what was detected. */
export type CapabilityChoice = 'on' | 'off' | null;

export interface ModelCapabilityEntry {
  id: ModelCapabilityId;
  /** The model has what this needs (a checked morph, or the bones). */
  detected: boolean;
  source: CapabilitySource;
  choice: CapabilityChoice;
  /** What the stage uses: detected, unless the user turned it off. "On" without what it needs stays off. */
  enabled: boolean;
  /**
   * T-213: what this model lacks for it, in the user's words (empty when detected): a missing part ("右手腕"), or a part a
   * motion track cannot reach because another bone shares its name ("右手腕（有重名骨骼）").
   */
  missing: readonly string[];
  /**
   * Round 3 of finger ownership (Codex T-1916): a capability one arm can carry (CAPABILITY_NEEDS eitherArm: 能做手势) when only one arm is whole:
   * which side is out and what it lacks, in the same words as `missing` (左手腕（有重名骨骼）). The entry is detected (the stage plays it
   * with the other arm, as 试一下 and her chat gestures really do); the card says which side and that the other works as usual.
   */
  sideOut?: { side: 'left' | 'right'; missing: readonly string[] };
}
export type ModelCapabilities = Readonly<Record<ModelCapabilityId, ModelCapabilityEntry>>;

/**
 * What each capability needs: any one of the morph groups (every slot in the group), and every listed bone. `tracks`: the
 * bones are moved by motion clips, which bind by bone name, so a bone whose name another bone shares does not count (the
 * same rule as the action checks and the stage's clip players, shared/stage/model-profile.ts profileBoneState). The others move
 * the bone object itself and do not care about names.
 */
export const CAPABILITY_NEEDS: Readonly<Record<ModelCapabilityId, { morphs?: readonly (readonly MorphSlot[])[]; bones?: readonly StandardBone[];
  tracks?: true; morphWords?: string; eitherArm?: true }>> = Object.freeze({
  closeEyes: { morphs: [['blink'], ['blinkLeft', 'blinkRight']], morphWords: '眨眼表情' },
  /**
   * I-281 step 2 闭眼修整: a blink that sinks far past shut has its shut shape redrawn when the model loads (src/unbound/model/lid-closing.ts);
   * the card says only that the model blinks, the stage's load says whether it was redrawn (the character page's row). Off: the author's shape,
   * only scaled to shut at 1. The stage reads the choice itself at load (src/unbound/model/lid-shape-choice.ts), never `enabled`.
   */
  lidShape: { morphs: [['blink'], ['blinkLeft', 'blinkRight']], morphWords: '眨眼表情' },
  blush: { morphs: [['shy']], morphWords: '脸红表情' },
  mouth: { morphs: [['a'], ['o']], morphWords: '口型表情（“啊”或“哦”）' },
  sleepPose: { bones: ['neck', 'head'] },
  /**
   * eitherArm (round 3 of finger ownership, Codex T-1916): one whole arm is enough, as on the stage: 试一下 waves the right arm else the left
   * (window-capability.ts waveArmFound), her chat gestures go to the hand that can (the arm layer's report says which). The bones are still all
   * listed (haiku is asked for the ones the card did not find); the side that is out is said (sideOut).
   */
  gesture: { bones: ['armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'], tracks: true, eitherArm: true },
  /** 困的脸 (drowsy-expression.ts): half-lowered lids (じと目) or troubled brows, and a head for the small droop. */
  drowsyFace: { morphs: [['jitome'], ['sad']], bones: ['head'], morphWords: '半闭眼或皱眉表情' },
  /** 流泪 (procedural-tears.ts): two eye bones and a head; the stage still needs the face surface it measures at load, else it stays off. */
  tears: { bones: ['head', 'eyeLeft', 'eyeRight'] },
});

/** Slots and bones haiku matched for this model (names only; each candidate passed the same vertex check). */
export interface HaikuMatches { morphs?: Partial<Record<MorphSlot, number>>; bones?: Partial<Record<StandardBone, number>> }

/**
 * What the card reads of a profile: its slots' indices and its mapped bones. An MMD model's profile (ModelProfile); I-164
 * (docs/claude/2026-11-20-vrm-gaps.md): a VRM's own expressions and humanoid bones (src/unbound/model/standard-face.ts).
 */
export interface CapabilityProfile {
  morphs: Partial<Record<MorphSlot, { index: number } | undefined>>;
  bones: { map: Partial<Record<StandardBone, unknown>>; duplicates?: readonly StandardBone[] };
}

/** The side of each arm bone (eitherArm). */
const ARM_SIDE: Readonly<Partial<Record<StandardBone, 'left' | 'right'>>> = Object.freeze({ armLeft: 'left', elbowLeft: 'left', wristLeft: 'left', armRight: 'right', elbowRight: 'right', wristRight: 'right' });

export function deriveModelCapabilities(profile: CapabilityProfile | ModelProfile | null, choices: Partial<Record<ModelCapabilityId, CapabilityChoice>> = {},
  haiku: HaikuMatches = {}): ModelCapabilities {
  const morphFound = (slot: MorphSlot): CapabilitySource => (profile?.morphs[slot]?.index ?? -1) >= 0 ? 'name'
    : Number.isInteger(haiku.morphs?.[slot]) && (haiku.morphs![slot]! >= 0) ? 'haiku' : 'none';
  const boneFound = (bone: StandardBone, tracks: boolean): CapabilitySource | 'duplicate' => {
    const state = profileBoneState(profile, bone);
    if (state === true || (state === 'duplicate' && !tracks)) return 'name';
    if (state === 'duplicate') return 'duplicate';
    return Number.isInteger(haiku.bones?.[bone]) && (haiku.bones![bone]! >= 0) ? 'haiku' : 'none';
  };
  const part = (bone: StandardBone) => STANDARD_PART_WORDS[bone] ?? bone;
  const entries = {} as Record<ModelCapabilityId, ModelCapabilityEntry>;
  for (const id of MODEL_CAPABILITY_IDS) {
    const needs = CAPABILITY_NEEDS[id];
    const sources: CapabilitySource[] = [], missing: string[] = [];
    if (needs.morphs) {
      const group = needs.morphs.find(slots => slots.every(slot => morphFound(slot) !== 'none'));
      if (group) sources.push(...group.map(morphFound)); else missing.push(needs.morphWords ?? needs.morphs.flat().join('/'));
    }
    // Each bone once, by the one rule (profileBoneState): its words when a track cannot move it, else how it was found.
    const bones = (needs.bones ?? []).map(bone => {
      const found = boneFound(bone, needs.tracks === true);
      return { bone, found, words: found === 'none' ? part(bone) : found === 'duplicate' ? `${part(bone)}（有重名骨骼）` : null };
    });
    // One whole arm is enough (eitherArm): the side that is out is said, not refused, when the other side has all of its bones.
    const outOn = (side: 'left' | 'right') => bones.filter(b => ARM_SIDE[b.bone] === side && b.words);
    const sideOut = needs.eitherArm ? (['left', 'right'] as const).find(side => outOn(side).length && !outOn(side === 'left' ? 'right' : 'left').length) : undefined;
    for (const b of bones) {
      if (sideOut && ARM_SIDE[b.bone] === sideOut) continue;
      if (b.words) missing.push(b.words); else sources.push(b.found as CapabilitySource);
    }
    const ok = missing.length === 0;
    const source: CapabilitySource = !ok ? 'none' : sources.includes('haiku') ? 'haiku' : 'name';
    const raw = choices[id];
    const choice: CapabilityChoice = raw === 'on' || raw === 'off' ? raw : null;
    const out = sideOut && ok ? { sideOut: Object.freeze({ side: sideOut, missing: Object.freeze(outOn(sideOut).map(b => b.words!)) }) } : {};
    entries[id] = Object.freeze({ id, detected: ok, source, choice, enabled: ok && choice !== 'off', missing: Object.freeze(missing), ...out });
  }
  return Object.freeze(entries);
}

/**
 * I-281 step 2 闭眼修整 on the model a window loaded (the stage's onModelLids, for the character page's row): the record key the choice was read
 * for (null: none read), the choice used, whether the model blinks, whether its shut shape was redrawn, and where its lids were read to meet
 * (step 1's point; null: left as it is, `shutsAtOne` when that is because a full blink already just closes, else it could not be read).
 */
export interface ModelLidsView { modelKey: string | null; on: boolean; blinks: boolean; winkOnly?: true; reshaped: boolean; point: number | null; shutsAtOne: boolean }

export const capabilityEnabled = (capabilities: ModelCapabilities | null | undefined, id: ModelCapabilityId): boolean =>
  capabilities?.[id]?.enabled === true;
