/**
 * Her eyes compensate for the head she really has, not the head she is about to have (docs/claude/2026-12-15-gaze-follows-real-head.md;
 * Codex T-1262, T-1264, T-1268, T-1270, T-1299).
 *
 * A generator that turns or nods her posture keeps her look where it was by measuring the look from the head as that posture leaves it
 * (showcase-motion.ts: `eyes = look − bias − flick`, `− nod`). It subtracts the posture's *target*. The posture reaches her bones through the
 * intent layer's slow springs (the head 1.6 Hz, the neck 1.3, the upper body 0.85), so while they are on their way the eyes were already
 * turned back by all of it: a pout's turn coming back left her eyes ~5° off you for half a second, a sly smile's nod lifted them before the
 * head went down. A posture group the model has no bone for (no neck) was subtracted too and never came at all: off for good.
 *
 * The fix, in one place for every generator and both stages: a source says which posture its look was measured against
 * (`PoseTargets.eyesAgainst`, per group, targets). Here three springs follow that posture exactly as the intent layer's own springs follow
 * the whole of it (the same tempo and mood tuning, stepped in the same sub-steps); the springs are linear, so they show how much of that
 * posture her bones carry now. What is still to come (`lag`: the declared target minus what is shown, and the whole target of a group with
 * no bone in the head's chain) is handed to the eye-head coordinator as part of the head she has (figure-gaze.ts step): the eyes take
 * exactly the rest, within their own limits; the coordinator's head plan is not touched. A source that does not say keeps its eyes exactly
 * as before (its look rides on whatever its posture does, or it predicts the springs itself, as the head's rhythm does).
 *
 * Pure apart from the springs (three.js vectors inside); no bones are written here.
 */
import { RotationSpring, type SpringSpec } from './dynamics';
import type { PoseTargets, Rot } from './motion/generator';
import { EYE_HEAD_DEFAULTS, dampCritical } from '../stage';

export interface Look { yaw: number; pitch: number }
/** EyesAgainstPosture.lag: now, and `ahead`: as it will be AHEAD_S on at the springs' present rates (read only by a head plan that takes it over). */
export interface Lag extends Look { ahead?: Look }
/**
 * How far ahead (s) a head plan that takes the lag over reads it (eye-head.ts holdReach): about the delay of the coordinator's own head
 * spring (figure-gaze.ts gazeHead, MOTION_GROUPS.head eased: a critically damped ease 2/ω and the spring 2ζ/ω at 1.6 Hz, ~0.41 s), so a head
 * that cancels an idle sway the eyes cannot does not trail it by that much (docs/claude/2026-12-15-vrm-eye-reach-plan.md).
 */
export const AHEAD_S = 0.41;
type Groups = NonNullable<PoseTargets['eyesAgainst']>;
/** Which posture groups reach a bone in the head's chain (intent-layer.ts writes the upper body, the neck and the head when it has them). */
export interface PostureBones { torso: boolean; neck: boolean; head: boolean }

/** On by default; the trial switch (tests, the developer probe): false = the eyes measured against the posture targets, as before. */
export const EYES_AGAINST = { on: true };
/**
 * Codex T-1371 (the record's follow-up): the idle laid under a look (`PoseTargets.eyesUnder`) is head she has too. On (default): the eyes
 * hold the look through what of it her bones carry, as they do for a declared posture. Off: they ride it, as before. Trial switch for
 * tests and the probe; it counts only with EYES_AGAINST on (off there is the code before both).
 */
export const EYES_UNDER = { on: true };

const ZERO: Rot = Object.freeze({ pitch: 0, yaw: 0, roll: 0 });
const NONE: Groups = Object.freeze({ torso: ZERO, neck: ZERO, head: ZERO });

/** Three springs that follow one posture (per group) exactly as the intent layer's own springs follow the whole of it. */
class PostureFollower {
  private readonly torso: RotationSpring;
  private readonly neck: RotationSpring;
  private readonly head: RotationSpring;
  goal: Groups = NONE;

  constructor(specs: { torso: SpringSpec; neck: SpringSpec; head: SpringSpec }) {
    this.torso = new RotationSpring({ ...specs.torso, eased: true });
    this.neck = new RotationSpring({ ...specs.neck, eased: true });
    this.head = new RotationSpring({ ...specs.head, eased: true });
  }
  /** Absent: none; what was declared before eases out through the springs, as the posture does. */
  set(posture: Groups | undefined): void {
    this.goal = posture ? { torso: finiteRot(posture.torso), neck: finiteRot(posture.neck), head: finiteRot(posture.head) } : NONE;
    for (const [spring, r] of [[this.torso, this.goal.torso], [this.neck, this.goal.neck], [this.head, this.goal.head]] as const) spring.target(r.pitch, r.yaw, -r.roll);
  }
  retune(specs: { torso: SpringSpec; neck: SpringSpec; head: SpringSpec }): void { this.torso.retune(specs.torso); this.neck.retune(specs.neck); this.head.retune(specs.head); }
  advance(h: number): void { this.torso.advance(h); this.neck.advance(h); this.head.advance(h); }
  /**
   * What a group shows now (null: the model has no bone in the head's chain for it, so it never reaches her head); `ahead` s on: where it
   * is going at its present rate, never past its goal (the eye-head coordinator's head plan, AHEAD_S).
   */
  shown(group: keyof Groups, bones: PostureBones, ahead = 0): { x: number; y: number } | null {
    if (!bones[group]) return null;
    const spring = group === 'torso' ? this.torso : group === 'neck' ? this.neck : this.head, value = spring.value;
    if (!ahead) return value;
    // Not past where the group is going (a spring slows before its goal; the straight line would overshoot it).
    const rate = spring.rate, goal = this.goal[group], toward = (now: number, v: number, to: number) => { const p = now + ahead * v; return (p - to) * (now - to) < 0 ? to : p; };
    return { x: toward(value.x, rate.x, goal.pitch), y: toward(value.y, rate.y, goal.yaw) };
  }
}

/**
 * DeepSeek c601 #1 (docs/claude/2026-12-19-deepseek-c601-fixes.md): how much of a look she holds, as the eye-head coordinator holds it
 * (eye-head.ts `kept`): taken up at once, let go at its release pace (EYE_HEAD_DEFAULTS.releaseHz, critically damped, in the same sub-steps,
 * one behind it). The posture laid under her (the idle, eyesUnder) is held against by this much: whole while she holds a look, easing out
 * exactly as the look is let go, nothing with no look. Before, the idle said what it laid only while a look was held, so its follower dropped
 * to nothing when the look ended (her bones still carrying the idle: the eyes went on making up a turn no longer said, 3.4°, for ~0.4 s) and
 * started from nothing when a look began (the look not held through the idle at its start). It does not follow a target let go because it
 * swung too far round (the coordinator's other reason to let go): there the eyes keep holding against the idle while the look turns away.
 */
export class LookHold {
  value = 0;
  private looking = false;
  private readonly velocity = { v: 0 };
  set(looking: boolean): void { this.looking = looking; if (looking) { this.value = 1; this.velocity.v = 0; } }
  advance(h: number): void {
    if (this.looking || this.value === 0) return;
    this.value = Math.min(1, Math.max(0, dampCritical(this.value, 0, 2 * Math.PI * EYE_HEAD_DEFAULTS.releaseHz, h, this.velocity, 'v')));
  }
}

export class EyesAgainstPosture {
  private readonly against: PostureFollower;
  /** The posture laid under her (the idle, PoseTargets.eyesUnder): always, whether or not a look is held, so it follows her bones. */
  private readonly under: PostureFollower;
  /** How much of a look she holds now: how much of `under` her eyes hold against. */
  private readonly hold = new LookHold();

  constructor(specs: { torso: SpringSpec; neck: SpringSpec; head: SpringSpec }, private readonly bones: PostureBones) {
    this.against = new PostureFollower(specs);
    this.under = new PostureFollower(specs);
  }

  /**
   * This frame's declared postures (absent: none; what was declared before eases out through the springs, as the posture does) and whether a
   * look is asked for (PoseTargets.eyes, asksForGaze).
   */
  set(against: PoseTargets['eyesAgainst'], under?: PoseTargets['eyesUnder'], looking = true): void { this.against.set(against); this.under.set(under); this.hold.set(looking); }
  retune(specs: { torso: SpringSpec; neck: SpringSpec; head: SpringSpec }): void { this.against.retune(specs); this.under.retune(specs); }
  advance(h: number): void { this.against.advance(h); this.under.advance(h); this.hold.advance(h); }

  /**
   * The head the coordinator does not know about (rad; yaw + = her left, pitch + = down), to take off the head it planned: the declared
   * posture's turn still to come (what the look was measured against minus what her bones carry of it now), less what her bones carry
   * now of the posture laid under the look (it turned her head after the look was chosen), by how much of a look she holds (LookHold), and with what her eyes are told to
   * keep taking back (`held`, PoseTargets.eyesHold). 0 when the switch is off.
   */
  lag(held?: PoseTargets['eyesHold']): Lag {
    if (!EYES_AGAINST.on) return { yaw: 0, pitch: 0 };
    const hold = this.hold.value;
    const sum = (ahead: number): Look => {
      let yaw = held ? fin(held.yaw) : 0, pitch = held ? fin(held.pitch) : 0;
      for (const group of ['torso', 'neck', 'head'] as const) {
        const goal = this.against.goal[group], shown = this.against.shown(group, this.bones, ahead);
        yaw += goal.yaw - (shown ? shown.y : 0);
        pitch += goal.pitch - (shown ? shown.x : 0);
        const under = EYES_UNDER.on && hold > 0 ? this.under.shown(group, this.bones, ahead) : null;
        if (under) { yaw -= under.y * hold; pitch -= under.x * hold; }
      }
      return { yaw, pitch };
    };
    return { ...sum(0), ahead: sum(AHEAD_S) };
  }
}

/**
 * The idle's share of a frame's posture as laid under a look (PoseTargets.eyesUnder): the layer adds the idle's torso by `weight` and its
 * neck and head by `headWeight` (learned-idle.ts layerIdle), on top of whatever was already laid under (`owner`). Pure.
 */
export function underIdle(owner: PoseTargets['eyesUnder'], idle: Pick<PoseTargets, 'torso' | 'neck' | 'head'>, weight: number, headWeight: number): Groups {
  const base = owner ?? NONE, add = (a: Rot, b: Rot, w: number): Rot => ({ pitch: fin(a.pitch) + fin(b.pitch) * w, yaw: fin(a.yaw) + fin(b.yaw) * w, roll: fin(a.roll) + fin(b.roll) * w });
  return { torso: add(base.torso, idle.torso, fin(weight)), neck: add(base.neck, idle.neck, fin(headWeight)), head: add(base.head, idle.head, fin(headWeight)) };
}

const fin = (v: number) => Number.isFinite(v) ? v : 0;
const finiteRot = (r: Rot | undefined): Rot => r ? { pitch: fin(r.pitch), yaw: fin(r.yaw), roll: fin(r.roll) } : ZERO;

/** Which groups the intent layer can show on the head: a bone it writes that the head hangs from (the head itself when it is there). */
export function postureBones(bones: { head: { parent: unknown } | null; upper: object | null; upper2: object | null; neck: object | null }): PostureBones {
  const above = (bone: object | null) => {
    if (!bone || !bones.head) return false;
    for (let node = bones.head.parent as { parent?: unknown } | null | undefined; node; node = node.parent as typeof node) if (node === bone) return true;
    return false;
  };
  return { torso: above(bones.upper) || above(bones.upper2), neck: above(bones.neck), head: !!bones.head };
}

/**
 * The other half of the same fix: a model whose eyes turn only part of a look (eye-turn-gain.ts: a deep eye under a low lid). Before, the
 * coordinator planned every look with Gene's eye limits and the eye bones then took only that share of it, so even a small look the eyes
 * could hold was shown short, and the head, planned for eyes that would get there, did not make it up. On (default), the coordinator plans
 * with the eyes' real reach (its limits times the share; the head takes the rest) and the bones take the look whole: at the limit they turn
 * no further than before, within it the look is shown as asked. Measured per eye on every rig with `lag` above: either half alone left
 * some eye worse somewhere (the record); together none. Off: as before (trial switch for tests and the probe).
 */
export const EYE_REACH = { on: true };
