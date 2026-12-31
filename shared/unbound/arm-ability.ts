/**
 * What her arms can do on the model shown, per side and gesture pose (docs/claude/2026-12-15-arm-gesture-capability.md; Codex T-1080, T-1086).
 *
 * The engine's arm layer (src/unbound/arm-reach.ts ArmReach.can) knows this the moment a model is built: a body whose own skeleton has no head
 * surface (a VRM on the standard skeleton) can wave but cannot put a hand to its face or hold a V there. The bone table of the capability check
 * ("能做手势") cannot see that, so her reply's marker words were offered and the hand stayed down.
 *
 * The page that built her figure reports it with the model's URL (`ArmAbilityReport`); the host keeps the last few (`ArmAbilityNotes`) and uses a
 * report only while the current model is that URL. No report for the model shown is "unknown": nothing is left out for it, as before. A hint,
 * never a lock: the words she cannot do now are named in her turn's one short line (availability.ts), and the check-up page says so.
 * Pure: no clock, no file, no model.
 */
import type { SpeechBeatWord } from '../brain';

/** The gesture poses the arm layer is asked for by name ('aim', a designed arm of a game, is answered per mark elsewhere: aim-marks.ts). */
export const ARM_GESTURE_POSES = Object.freeze(['cheek', 'cheek-back', 'chin', 'mouth', 'tuck', 'vsign', 'heart', 'point', 'hush', 'pinky', 'wave-big', 'wave-small'] as const);
export type ArmGesturePose = typeof ARM_GESTURE_POSES[number];
export type ArmSide = 'left' | 'right';
const isPose = (value: unknown): value is ArmGesturePose => typeof value === 'string' && (ARM_GESTURE_POSES as readonly string[]).includes(value);

/** Per side, the poses that hand can carry on this model. */
export interface ArmAbility { readonly left: readonly ArmGesturePose[]; readonly right: readonly ArmGesturePose[] }
/**
 * Why the arm layer built no side for a hand (set only on a 'missing' receipt; ArmReach's constructor decides, one reason per skipped hand; DeepSeek c605 4.1):
 * 'no-arm-chain' (the shoulder, elbow or wrist bone is not there), 'no-finger-roots' (neither the index nor the little finger has a root bone),
 * 'finger-roots-incomplete' (one of the two does), 'finger-names-unclear' (a finger or wrist name that two bones could be, or the middle finger numbered 中指1 beside 中指１),
 * 'finger-numbering-unreadable' (a finger whose joints cannot be numbered from the wrist), 'nonstandard-chain' (the arm or the knuckles do not hang under one another,
 * including a wrist that hangs off her chest instead of the elbow).
 * The hand itself may exist in all of these but the first: "missing" says the layer has no side, not that the model has no hand.
 */
export type HandMissingReason = 'no-arm-chain' | 'no-finger-roots' | 'finger-roots-incomplete' | 'finger-names-unclear' | 'finger-numbering-unreadable' | 'nonstandard-chain';
/**
 * What a page reports: the model it was measured on (its URL, as the scene and the settings name it) and the ability. `missing` is read only by the
 * check-up page of the window that built the model (src/stage/hand-missing-words.ts); parseArmAbilityReport leaves it behind, the host has no use for it.
 */
export interface ArmAbilityReport extends ArmAbility { readonly modelUrl: string; readonly missing?: Readonly<Partial<Record<ArmSide, HandMissingReason>>> }

/** A page's report, checked: a URL and the two closed lists; anything else is null (not taken). */
export function parseArmAbilityReport(value: unknown): ArmAbilityReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.modelUrl !== 'string' || !v.modelUrl || v.modelUrl.length > 2048) return null;
  const side = (list: unknown): ArmGesturePose[] | null => Array.isArray(list) && list.length <= ARM_GESTURE_POSES.length && list.every(isPose) ? ARM_GESTURE_POSES.filter(p => list.includes(p)) : null;
  const left = side(v.left), right = side(v.right);
  return left && right ? Object.freeze({ modelUrl: v.modelUrl, left: Object.freeze(left), right: Object.freeze(right) }) : null;
}

/**
 * Her reply's arm words and the hand each raises, as the full-screen and the window performer play them (src/unbound/showcase/performer.ts:
 * 'hand-cheek' is a hand-face at the cheek with the palm, 'v' a V sign; both with her right hand, as the words carry no side). A test plays
 * each word through the performer and checks this table against the hand target it makes. 'hug' is not here: its arms are the close moment's.
 * Finger ownership round 4 (T-1921's full-screen half, Codex T-1948, T-1951): `side` is the hand tried first. Both stages give a word to the
 * right hand when the arm layer can draw it there, else to the left (src/unbound/window-mode/beat-hand-side.ts beatOnAHand), so a word is one
 * she can play when either hand can.
 */
export const SPEECH_BEAT_ARM_POSES: Readonly<Partial<Record<SpeechBeatWord, { side: ArmSide; pose: ArmGesturePose }>>> = Object.freeze({
  'hand-cheek': Object.freeze({ side: 'right', pose: 'cheek' }),
  v: Object.freeze({ side: 'right', pose: 'vsign' }),
});

export type ArmCan = 'can' | 'cannot' | 'unknown';
/** The hand that plays this word as the stages choose it (the right, else the left; beat-hand-side.ts), or null when neither can or nothing is known. */
export function armWordHand(word: SpeechBeatWord, ability: ArmAbility | null | undefined): ArmSide | null {
  const hand = SPEECH_BEAT_ARM_POSES[word];
  if (!hand || !ability) return null;
  const other: ArmSide = hand.side === 'right' ? 'left' : 'right';
  return ability[hand.side].includes(hand.pose) ? hand.side : ability[other].includes(hand.pose) ? other : null;
}
/** Whether the arm layer can play this word's hand (either hand: round 4): 'unknown' without a report, or for a word that raises no hand by name. */
export function armWordCan(word: SpeechBeatWord, ability: ArmAbility | null | undefined): ArmCan {
  if (!SPEECH_BEAT_ARM_POSES[word] || !ability) return 'unknown';
  return armWordHand(word, ability) ? 'can' : 'cannot';
}
/** The arm words the report says this model's arms cannot play (none without a report). */
export function armWordsCannot(ability: ArmAbility | null | undefined): SpeechBeatWord[] {
  return (Object.keys(SPEECH_BEAT_ARM_POSES) as SpeechBeatWord[]).filter(word => armWordCan(word, ability) === 'cannot');
}

/**
 * The host's memory of the pages' reports, by model URL (the last few: both windows and the full-screen page may build the same model). `forModel`
 * answers only for the URL asked (the model shown now): a report of another model, or none yet, is null (unknown).
 */
export class ArmAbilityNotes {
  private readonly byUrl = new Map<string, ArmAbilityReport>();
  constructor(private readonly keep = 6) {}
  /** A page's report; false when it is not one (nothing changes). */
  take(value: unknown): boolean {
    const report = parseArmAbilityReport(value);
    if (!report) return false;
    this.byUrl.delete(report.modelUrl);
    this.byUrl.set(report.modelUrl, report);
    while (this.byUrl.size > this.keep) this.byUrl.delete(this.byUrl.keys().next().value!);
    return true;
  }
  forModel(modelUrl: string | null | undefined): ArmAbilityReport | null { return modelUrl ? this.byUrl.get(modelUrl) ?? null : null; }
}
