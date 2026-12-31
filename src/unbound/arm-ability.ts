/**
 * Her arm layer's honest answers (docs/claude/2026-12-15-arm-gesture-capability.md; Codex T-1055, T-1080, T-1083, T-1086).
 *
 *  - Before: what each hand can carry on this model, per gesture pose (`armAbilityOf`, from ArmReach.can: the same rule advance applies). The
 *    page reports it with the model's URL (shared/unbound/arm-ability.ts) so her turn's line and the check-up page can say what she cannot do.
 *  - After: what each hand did with its latest request (`HandReceipts`), by the first-write rule of her actions' receipts
 *    (window-mode/window-first-write.ts, T-971): "wrote" only once the arm layer wrote that pose's bones on a frame; a request it does not take is
 *    "refused" from its first frame; one still waiting (the other hand's gesture coming down first) is "pending". A beat the player accepted
 *    (speech-beat-player.ts `played`) says the word was taken, never that a hand moved: read these for that. "wrote" needs that pose's own
 *    target above zero on the frame (a previous pose's residual tail does not count, Codex T-1169). A receipt follows one side's continuous
 *    requests, not a reply: the same hand asked for the same pose again keeps its serial across replies (T-1171), so receipts are no count of
 *    what each sentence did.
 * Pure: no three.js objects.
 */
import { ARM_GESTURE_POSES, type ArmAbility, type ArmAbilityReport, type ArmGesturePose, type ArmSide, type HandMissingReason } from '../../shared/unbound/arm-ability';
export type { HandMissingReason };
import type { HandPose } from './arm-reach-types';

export type HandSide = ArmSide;
// Every pose the shared list names is one the arm layer knows (a renamed pose fails to compile here).
const POSES: readonly (ArmGesturePose & HandPose)[] = ARM_GESTURE_POSES;

/** Per side, the gesture poses the arm layer would carry on this model (ArmReach.can, or anything with the same question). */
export function armAbilityOf(reach: { can(side: HandSide, pose: HandPose): boolean }): ArmAbility {
  const side = (s: HandSide) => Object.freeze(POSES.filter(pose => reach.can(s, pose)));
  return Object.freeze({ left: side('left'), right: side('right') });
}
/** The page's report for the host: the ability with the model's URL (null without a URL: nothing to key it by). */
export function armAbilityReport(reach: { can(side: HandSide, pose: HandPose): boolean; noHand?(side: HandSide): HandMissingReason | undefined } | null | undefined, modelUrl: string | null | undefined): ArmAbilityReport | null {
  if (!reach || !modelUrl) return null;
  const left = reach.noHand?.('left'), right = reach.noHand?.('right'); // why the layer built no side, for the check-up page to say
  return Object.freeze({ modelUrl, ...armAbilityOf(reach), ...(left || right ? { missing: Object.freeze({ ...(left ? { left } : {}), ...(right ? { right } : {}) }) } : {}) });
}

/** 'missing': the arm layer built no side for this hand (the reason says why: see HandMissingReason); 'refused': the side exists but would not take this pose. */
export type HandWrite = 'pending' | 'wrote' | 'refused' | 'missing';
export interface HandReceipt { readonly pose: HandPose; readonly state: HandWrite; readonly serial: number; readonly reason?: HandMissingReason }
interface Open { pose: HandPose; state: HandWrite; serial: number; open: boolean; reason?: HandMissingReason }

/**
 * One receipt per side: a request starts one (a new pose, or the same pose after the hand was asked for nothing); each frame says whether the arm
 * layer takes it (`request`) and whether it wrote that pose (`wrote`). The receipt stays readable after the request ends, until the next one.
 */
export class HandReceipts {
  private readonly now: Record<HandSide, Open | null> = { left: null, right: null };
  private serial = 0;

  /** Each frame, before the springs: the pose this side is asked for (null: none) and whether the arm layer takes it (ArmReach.mayDrive). */
  request(side: HandSide, pose: HandPose | null, taken: boolean, missing?: HandMissingReason): void {
    const open = this.now[side], state: HandWrite = missing ? 'missing' : taken ? 'pending' : 'refused';
    if (!pose) { if (open) open.open = false; return; }
    if (!open || !open.open || open.pose !== pose) { this.now[side] = { pose, state, serial: ++this.serial, open: true, ...(missing ? { reason: missing } : {}) }; return; }
    if (open.state !== 'wrote') open.state = state; // an aim's mark can change while it is asked; a written one stays written
  }

  /** The arm layer wrote this side's bones for `pose` this frame. Only the receipt of that pose turns "wrote" (a hand easing down from another does not). */
  wrote(side: HandSide, pose: HandPose): void {
    const open = this.now[side];
    if (open && open.pose === pose && open.state === 'pending') open.state = 'wrote';
  }

  get(side: HandSide): HandReceipt | null {
    const open = this.now[side];
    return open ? Object.freeze({ pose: open.pose, state: open.state, serial: open.serial, ...(open.state === 'missing' && open.reason ? { reason: open.reason } : {}) }) : null;
  }
}
