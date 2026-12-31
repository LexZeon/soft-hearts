/**
 * 「测试：待机定格」 holds her whole stance (docs/claude/2026-12-08-vrm-real-shots.md 「待机定格：整个站定」; the layers:
 * ../motion/unbound-idle.ts STAND_STILL_LAYERS). The developer test command already froze her idle's sample; her head and upper body still
 * moved with what she does by herself on top of it: her default stand's own loop (the pose layer: 4 s of a slight sway on the bundled
 * stand, found by the test, not in the review's list), the gait's standing weight shift, her breath, procedural life's head, sway and look,
 * the head's rhythm, her own small things (the arbiter), the mood's own small head motions and eye lifts. While the hold is in effect
 * (IdleHold.still, developer mode only) the stand-still weight (IdleHold.frame, eased 0..1) takes those away, and nothing else: what she is
 * asked to do (a test command's action, speech, a touch or a pinch, the thinking glance, her mood's face, her blinks) plays as always.
 *
 * Where each layer is held:
 *  - procedural life's head, upper-body sway and look: `stillLife` here (its expressions, blush, soft lids, blink rhythm and the 惊喜 / 害羞
 *    show stay);
 *  - the gait's standing weight shift: the gait knob `standShift` (../gait.ts), and her breath: the figure's breath strength, both by
 *    `stillKeep` (window-liveliness.ts);
 *  - her stand (a picked pose or the default stand): the figure's `holdPose` crossfades the pose layer to a still copy of its first frame
 *    (src/stage/motion-layers.ts; window-liveliness.ts);
 *  - the head's rhythm: its lowest owner (`owner`, window-liveliness.ts): it gives way by its own rule and its springs come to rest;
 *  - the mood's own small head motions: the mood feedback's automatic-head gate (window-face.ts; a touch's head still follows the hand), and
 *    its eye lifts by `stillKeep` (window-face.ts);
 *  - her own small things: `ownLifeSuppressed` (the stage, as her sleep, a pull or a camera adjust hold them);
 *  - C-493: 「看鼠标」 and pose sensing's look (`stillLook`, window-liveliness.ts); her automatic body motions (`withStillGates`: none starts
 *    while it is in effect or eases, one showing is handed back through the R29c bridge, so the stand's weight has one owner) and her chat
 *    gestures (`stillHoldsChat`), both through the stage's motion environment (`stillEnv`, window-stage-env.ts → window-motions.ts).
 * At weight 0 every one of these is the identity (the same object, or a factor of exactly 1), so outside the developer command nothing a
 * user sees changes. Pure.
 */
import type { WindowLifeOut } from './window-proc-life';
import type { BodyStageGates } from '../../stage';

const unit = (value: number | undefined) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value!)) : 0);

/** How much of a held layer is kept at this stand-still weight (1: all of it, 0: none); exactly 1 at weight 0. */
export function stillKeep(still: number | undefined): number { return 1 - unit(still); }

/**
 * Procedural life with its head, upper-body sway and look taken away by the stand-still weight (each scaled by what is kept). Its face
 * (expressions, blush, soft lids), the cursor's pull it asks and the show it carries are left as they are. Weight 0: the same object.
 */
export function stillLife(life: WindowLifeOut, still: number | undefined): WindowLifeOut {
  const keep = stillKeep(still);
  if (keep === 1 || !life.active) return life;
  return { ...life,
    head: { pitch: life.head.pitch * keep, yaw: life.head.yaw * keep, roll: life.head.roll * keep },
    torso: { pitch: life.torso.pitch * keep, yaw: life.torso.yaw * keep, roll: life.torso.roll * keep },
    gaze: { ...life.gaze, x: life.gaze.x * keep, y: life.gaze.y * keep, toUser: life.gaze.toUser * keep } };
}

/** What the stage's motion environment says of 待机定格 (window-stage-env.ts): in effect, and its stand-still weight now. */
export function stillEnv(hold: { readonly still: boolean; readonly stillWeight: number }): { still: boolean; stillWeight: number } {
  return { still: hold.still, stillWeight: hold.stillWeight };
}

/**
 * C-493: no automatic body motion of hers starts while 待机定格 is in effect or its weight eases (in or out), and one showing is handed
 * back through the R29c bridge (window-clips.ts handOff) by the gate closing: the stand's weight then has one owner. The hold writes it
 * (motion-layers.ts holdPose); a body motion writes it too while it plays (behavior-body.ts attenuates its bases) and takes any other
 * change for a base fade, stopping in one frame (10° on Gene's elbow, DeepSeek's probe). Closed as a picked pose closes it (manualPose);
 * the same gates go to the host's scheduler as its observation. Not held: the same object.
 */
export function withStillGates(gates: BodyStageGates, env: { still?: boolean; stillWeight?: number }): BodyStageGates {
  return env.still === true || (env.stillWeight ?? 0) > 0 ? { ...gates, manualPose: true } : gates;
}

/**
 * C-493: a chat gesture is hers too (granted for a reply): none starts while 待机定格 is in effect and one showing gives way (handed back,
 * window-clips.ts yieldChat). One granted while the hold is in effect is dropped, not started at release (a blocked gesture is dropped, not
 * queued: window-motions.ts playChatGesture; C-495); the next reply's gesture plays as always. A test command's action is not hers.
 */
export function stillHoldsChat(env: { still?: boolean }): boolean { return env.still === true; }

/**
 * C-493: 「看鼠标」 and pose sensing's look at you (the cursor's pull and pose sensing's aim, both scaled by it in window-life.ts look) held
 * by the stand-still weight, so "stand still" holds her head too. A touch's head and a pat (the face's own), the thinking glance and her
 * face stay. Weight 0: the same object.
 */
export function stillLook<T extends { gaze: { pull: number } }>(face: T, still: number | undefined): T {
  const keep = stillKeep(still);
  return keep === 1 ? face : { ...face, gaze: { ...face.gaze, pull: face.gaze.pull * keep } };
}

/** Her own small things (the arbiter) are held this frame: asleep, a pull, the camera being adjusted, or 待机定格 in effect. */
export function ownLifeSuppressed(now: { asleep: boolean; pulled: boolean; adjusting: boolean; still: boolean }): boolean {
  return now.asleep || now.pulled || now.adjusting || now.still;
}
