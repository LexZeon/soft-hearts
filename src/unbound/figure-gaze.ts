/**
 * E1 (docs/claude/2026-11-14-eye-head-fix.md): where she looks, as residuals on her chest, neck, head and eyes. Every look goes through one
 * eye-head coordinator (../stage/eye-head.ts): it splits a look over eyes, head and upper body, and springs carry each share. The figure
 * calls `step` per sub-step and `apply` among its residuals (figure.ts frame: after breath and lean, before the arms).
 * Moved out of figure.ts 2026-12-22; nothing about it changed.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { EYE_HEAD_DEFAULTS, EyeHeadCoordinator, type EyeHeadParams, type Look } from '../stage/eye-head';
export type { EyeHeadParams };
import { EyeMovement, MOTION_GROUPS, RotationSpring, expMap } from './dynamics';
import { EYE_REACH } from './eyes-against';
import { setGazeReach } from './eye-reach';
import { blinkMorph, eyeTurnGain, measureEyeRooms } from './model/eye-turn-gain';

/** E1: her look toward where she is going, per radian still to turn, and at most (rad); the coordinator splits it (eyes, head, body). */
const LOOK_TRAVEL = 1.1, LOOK_TRAVEL_MAX = 0.75;
/** E1: the coordinator's head turn, shared between the neck and the head. */
const GAZE_NECK_SHARE = 0.35;
/** A look further round than this (deg from her forward) starts to be let go (body-acts/point-goal.ts keeps a point inside it). */
export const LOOK_LETS_GO_DEG = EYE_HEAD_DEFAULTS.releaseFromDeg;
const AXIS_X = new Vector3(1, 0, 0), AXIS_Y = new Vector3(0, 1, 0);

export interface GazeBones { chest: Bone | null; neck: Bone | null; head: Bone | null; eyes: readonly Bone[] }

export class FigureGaze {
  private gaze = new EyeHeadCoordinator();
  private recenterBase = this.gaze.params.recenterShare;
  private readonly gazeHead = new RotationSpring({ ...MOTION_GROUPS.head, eased: true });
  private readonly gazeChest = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  private readonly eyeYaw = new EyeMovement();
  private readonly eyePitch = new EyeMovement();
  private readonly part = new Vector3();
  private readonly turn = new Quaternion();
  private readonly pitchTurn = new Quaternion();
  /** What layer 2 asks her to look at (null: where she is going). */
  target: Look | null = null;
  /** How much of a look her eye bones take (model/eye-turn-gain.ts): 1 for Gene, less for an iris that fills its eye opening. */
  readonly eyeTurnGain: number;

  constructor(private readonly mesh: SkinnedMesh, private readonly bones: GazeBones) {
    this.eyeTurnGain = eyeTurnGain(measureEyeRooms(mesh, bones.eyes, blinkMorph(mesh)), this.gaze.params.eyeSoft.up);
  }

  /** Showcase: her own eye-head balance (e.g. a three-quarter head that keeps more of a held look in the eyes). Starts the coordinator over. */
  setParams(params: Partial<EyeHeadParams>): void { this.gaze = new EyeHeadCoordinator(params); this.recenterBase = this.gaze.params.recenterShare; }
  /** Showcase only; undefined: the coordinator's own value, exactly as before. */
  setRecenter(share: number | undefined): void { this.gaze.params.recenterShare = share !== undefined && Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : this.recenterBase; }
  /** The look of a walk: toward where she still has to turn (rad, her left +). */
  static travel(turnLeft: number): Look { return { yaw: Math.max(-LOOK_TRAVEL_MAX, Math.min(LOOK_TRAVEL_MAX, turnLeft * LOOK_TRAVEL)), pitch: 0 }; }

  /** One sub-step of the look: the coordinator's goals (from what the springs show now), then the springs and eye movements. */
  step(h: number, travel: Look, lag: Look): void {
    // The head she has: less the posture her look was measured against not yet on her bones (eyes-against.ts).
    const head = this.gazeHead.value, headNow = { yaw: head.y + this.gazeChest.value.y - lag.yaw, pitch: head.x - lag.pitch };
    setGazeReach(this.gaze.params, this.eyeTurnGain, this.mesh); // the eyes' reach: EYE_REACH, a VRM's maps
    const out = this.gaze.step(h, { target: this.target, fallback: travel, headNow, lag });
    this.gazeHead.target(out.head.pitch, out.head.yaw, 0);
    this.gazeChest.target(0, out.chestYaw, 0);
    this.eyeYaw.look(out.eyes.yaw); this.eyePitch.look(out.eyes.pitch);
    this.gazeHead.advance(h); this.gazeChest.advance(h); this.eyeYaw.advance(h); this.eyePitch.advance(h);
  }

  /** The look as residuals: the upper body's share, the head turn split over neck and head, the eyes in the head. `rotate` post-multiplies and remembers. */
  apply(rotate: (bone: Bone | null, rotation: Quaternion) => void): void {
    const { chest, neck, head, eyes } = this.bones;
    if (!this.gazeChest.idle) rotate(chest, this.gazeChest.quaternion(this.turn));
    if (!this.gazeHead.idle) {
      const turn = this.gazeHead.value, part = this.part;
      if (neck) rotate(neck, expMap(part.copy(turn).multiplyScalar(GAZE_NECK_SHARE), this.turn));
      rotate(head, expMap(part.copy(turn).multiplyScalar(neck ? 1 - GAZE_NECK_SHARE : 1), this.turn));
    }
    if (this.eyeYaw.value !== 0 || this.eyePitch.value !== 0) {
      const gain = EYE_REACH.on ? 1 : this.eyeTurnGain; // on: planned within the eyes' reach
      const rotation = this.turn.setFromAxisAngle(AXIS_Y, this.eyeYaw.value * gain).multiply(this.pitchTurn.setFromAxisAngle(AXIS_X, this.eyePitch.value * gain));
      for (const eye of eyes) rotate(eye, rotation);
    }
  }

  /** For tests and the developer view: whether the last look target was let go (too far round: she looks where she is going). */
  get released(): boolean { return this.gaze.isReleased; }
  /** I-169, developer mode's gaze readout (read only): the head's turn (neck, head, upper body) and the eyes' turn as shown now, rad; yaw + = toward the screen's right, pitch + = up. */
  get shown(): { head: { yaw: number; pitch: number }; eyes: { yaw: number; pitch: number } } {
    const head = this.gazeHead.value, chest = this.gazeChest.value;
    return { head: { yaw: head.y + chest.y, pitch: -head.x }, eyes: { yaw: this.eyeYaw.value, pitch: -this.eyePitch.value } };
  }
}
