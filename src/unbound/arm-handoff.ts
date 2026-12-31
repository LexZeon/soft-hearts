/**
 * The hold's handoff (docs/claude/2026-12-15-hold-handoff.md): you take her hand while it is still in another gesture (a V sign, a hand at
 * her cheek, a wave). The arm layer carries one gesture per hand, so the old one used to come all the way down first and the hold reached
 * back up about a second later. Now the hold takes the hand over from wherever it is drawn and blends straight to the hold pose.
 *
 * How (inertial blending, per bone, model-general): the arm layer records the hand as it drew it on the last two frames (every bone it may
 * write, local rotations). At the takeover the hold is solved as usual (the target); on the first two frames the drawn hand goes on as it was
 * moving (its own turn rate carried on), which gives the offset from the target and how fast that offset was changing. From then on the
 * drawn hand is the target with that offset laid on it, and the offset dies away on a quintic (its length from the wrist's offset, handoffSeconds): starting with the hand's own
 * velocity and no acceleration, ending at rest on the target with no velocity and no acceleration. So the hand never jumps, never stops dead
 * and never drops to her side first; at the end it is exactly the hold, frame for frame as the hold draws it.
 *
 * Let go before the hand got there (Codex T-1219), the same way down: a handoff from the drawn hand to the motion underneath (arm-reach.ts
 * comeDown). The hand comes down from where it got to, not out of a hold it never reached; likewise a request on its way down that the
 * hand never caught up with (its weight still easing in when the hold, waiting for the gesture, first wrote).
 *
 * Any body: the bones are the ones the arm layer already writes (found by name or alias, twist bones included), and every distance and budget
 * is in the body's own arm length (HANDOFF_ARM_M), so a model ten times larger or a third the size gets the same handoff. A body the arm
 * layer leaves alone (no wrist, no fingers it can read) gets no handoff either: nothing there changes.
 */
import { Quaternion, Vector3, type Bone, type Object3D } from 'three';
import type { HandPose, HandTarget } from './arm-reach-types';
import { clampDelta } from './dynamics';

/**
 * The handoff's acceleration budget (m/s², the wrist): the offset dying away and the hand's own speed being taken off together stay near it, so
 * the frame step at 30 fps (a·dt², about 2.2 mm) stays under what her hand made before when it came down and reached back up. Each part of the
 * handoff lasts HANDOFF_MIN_S..HANDOFF_MAX_S.
 * A target, not a ceiling (Codex T-1319): the spans stop at HANDOFF_MAX_S, so an offset past about accel/4 · HANDOFF_MAX_S² / 5.77 (0.22 m at
 * this arm length) or a hand faster than accel/2 · HANDOFF_MAX_S / 3.94 (0.41 m/s) peaks above it, rather than drifting into the hold for longer.
 */
export const HANDOFF_ACCEL_M = 2;
/**
 * The budgets are for an arm this long (m; the bundled bodies' arms are 0.42..0.47 m). A hand measures its offsets in its own arm's proportion
 * (arm-reach.ts: this length over the arm's own, per unit), so a body of any size or unit gets the same handoff for its proportions.
 */
export const HANDOFF_ARM_M = 0.45;
/**
 * A hand let go of on its way (arm-reach.ts comeDown) stops sooner: twice the budget, the most that keeps its frame step within what the hold's
 * own let-go always made (8.4 mm at 30 fps, 2.1 mm at 60 on the synthetic arm body). Its momentum still carries it on a little: at 0.8 m/s about
 * 10 cm (the hold let go of at 1 m/s goes 5..7 cm on), with the handoff's own budget it was 15 cm.
 */
export const LET_GO_ACCEL_M = 4;
export const HANDOFF_MIN_S = 0.35;
export const HANDOFF_MAX_S = 1.6;
/**
 * A gesture taking over another (gestureTakesOver, wrist round 3): the arm's own turn is also given time (rad/s², the most turned arm bone, the
 * wrist included, not the fingers). A cheek's palm to a V's back is about 120 degrees at the wrist; on the wrist's offset alone that turn took
 * 0.35 s (22 degrees in one frame at 30 fps); at this it takes about 0.7 s. The hold keeps its own spans (none given: unchanged).
 */
export const HANDOFF_TURN_ACCEL = 25;
/** The longest span a turn of `angle` (rad) needs at `turnAccel` (the quintic's peak acceleration is 5.77·angle/T²). */
export function turnSpan(angle: number, turnAccel: number): number {
  return Number.isFinite(turnAccel) && turnAccel > 0 && angle > 0 ? Math.min(HANDOFF_MAX_S, Math.sqrt(5.77 * angle / turnAccel)) : 0;
}

/**
 * How long each part of the offset takes to die away (s), for a wrist `offsetM` (m) from the target whose offset changes at `speedM` (m/s). The
 * quintics below peak at 3.94·v0/Tv (the speed taken off) and 5.77·x0/Tx² (the offset closed): the speed gets half the budget (as long as
 * HANDOFF_MAX_S allows), the offset what is left (at least a quarter).
 */
export function handoffSpans(offsetM: number, speedM: number, accel = HANDOFF_ACCEL_M): { offset: number; speed: number } {
  const clamp = (T: number) => (Number.isFinite(T) ? Math.min(HANDOFF_MAX_S, Math.max(HANDOFF_MIN_S, T)) : HANDOFF_MAX_S);
  const v = 3.94 * Math.max(0, speedM), x = 5.77 * Math.max(0, offsetM);
  const speed = clamp(v / (accel / 2));
  const left = Math.max(accel / 4, accel - v / speed);
  return { offset: clamp(Math.sqrt(x / left)), speed };
}

/**
 * The one change of gesture on a hand that does not wait for the hand to come down: a hold you have taken (`held`, not on its way back) on a
 * hand that carries another gesture and is up (`up`: drawn and above the arm layer's "down"), with two drawn frames to carry on from. Every
 * other change still waits (arm-reach.ts: one gesture at a time per hand).
 */
export function holdTakesOver(request: Pick<HandTarget, 'pose' | 'held' | 'leaving'>, carried: HandPose | null, up: boolean, ready: boolean): boolean {
  return request.pose === 'aim' && !!request.held && !request.leaving && carried !== null && carried !== 'aim' && up && ready;
}

/**
 * Wrist round 3 (Codex T-1769, T-1791, T-1795, T-1810): any other gesture takes a hand still up in one over from where it is drawn, as the hold
 * does, instead of waiting for it to come all the way down first (at the weight's 1 Hz that took over a second, longer than a short V sign
 * is asked for: the V after a hand at her cheek was never drawn). Not a request on its way down or one asking nothing (weight 0), not an aim (a performer's aim tracks from
 * rest; the hold has holdTakesOver), and only once two drawn frames are known (the handoff carries the hand on from them).
 */
export function gestureTakesOver(request: Pick<HandTarget, 'pose' | 'leaving' | 'weight'>, carried: HandPose | null, up: boolean, ready: boolean): boolean {
  return !request.leaving && request.weight > 0 && request.pose !== 'aim' && carried !== null && carried !== 'aim' && request.pose !== carried && up && ready;
}

/**
 * The offset at `t` (s) of one that starts at `x0` moving at `v0` (per second), with no acceleration, and is gone with no velocity and no
 * acceleration: x0·(1 − 10s³ + 15s⁴ − 6s⁵) + v0·Tv·(u − 6u³ + 8u⁴ − 3u⁵), s = t / T, u = t / Tv (the offset closed over T, the speed taken off
 * over Tv; the same T when Tv is not given).
 */
export function offsetAt(x0: number, v0: number, T: number, t: number, Tv = T): number {
  const s = Math.min(1, Math.max(0, t / T)), s3 = s * s * s, u = Math.min(1, Math.max(0, t / Tv)), u3 = u * u * u;
  return x0 * (1 - 10 * s3 + 15 * s3 * s - 6 * s3 * s * s) + v0 * Tv * (u - 6 * u3 + 8 * u3 * u - 3 * u3 * u * u);
}

/** The rotation vector (axis × angle, shortest way) of `q` into out[at..at+2]. */
export function logOf(q: Quaternion, out: Float64Array, at: number): void {
  const sign = q.w < 0 ? -1 : 1, x = q.x * sign, y = q.y * sign, z = q.z * sign, w = q.w * sign;
  const n = Math.hypot(x, y, z), k = n < 1e-9 ? 2 : 2 * Math.atan2(n, w) / n;
  out[at] = x * k; out[at + 1] = y * k; out[at + 2] = z * k;
}

/** The rotation of the rotation vector (x, y, z). */
export function expOf(x: number, y: number, z: number, out: Quaternion): Quaternion {
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-9) return out.set(x / 2, y / 2, z / 2, 1).normalize();
  const k = Math.sin(angle / 2) / angle;
  return out.set(x * k, y * k, z * k, Math.cos(angle / 2));
}

/** One hand's handoff: the bones it may write (fixed), the last two drawn frames, and the offset while a handoff runs. */
export class HandHandoff {
  private readonly last: Quaternion[];
  private readonly before: Quaternion[];
  /** Drawn frames recorded in a row (0, 1, 2) and the time between the last two (s). */
  private recorded = 0;
  private lastDt = 0;
  /** null: no handoff; 'carry', 'carry2': the first two frames (the drawn hand goes on as it moved); 'decay': the offset dies away. */
  private phase: null | 'carry' | 'carry2' | 'decay' = null;
  private clock = 0;
  /** This handoff's acceleration budget (m/s², handoffSpans). */
  private accel = HANDOFF_ACCEL_M;
  private turnAccel = Infinity;
  /** The arm's own bones (the wrist and the bones above it): the turn a gesture takeover gives time to. */
  private readonly arm: boolean[];
  /** This handoff's two lengths (s, handoffSpans): the offset closed, the hand's own speed taken off. */
  private span = HANDOFF_MIN_S; private spanV = HANDOFF_MIN_S;
  private readonly rate: Float64Array; private readonly x0: Float64Array; private readonly v0: Float64Array;
  private readonly carried: Quaternion[];
  private readonly q = new Quaternion(); private readonly r = new Quaternion();
  private readonly v = new Float64Array(3);
  /** The wrist's offset from the target (world units) on the first carried frame. */
  private readonly wristOff = new Vector3();
  private readonly a = new Vector3(); private readonly b = new Vector3();

  /** `bones`: every bone this hand may write, the arm's first (its root: updating it updates the rest); `wrist` among them; `metersPerUnit`: the budgets' meters per world unit (HANDOFF_ARM_M over the arm's length). */
  constructor(private readonly bones: readonly Bone[], private readonly wrist: Bone, private readonly metersPerUnit: number) {
    this.last = bones.map(() => new Quaternion()); this.before = bones.map(() => new Quaternion()); this.carried = bones.map(() => new Quaternion());
    this.arm = bones.map(b => { for (let x: Object3D | null = wrist; x; x = x.parent) if (x === b) return true; return false; });
    this.rate = new Float64Array(bones.length * 3); this.x0 = new Float64Array(bones.length * 3); this.v0 = new Float64Array(bones.length * 3);
  }

  /**
   * Two drawn frames in a row are known: a handoff can carry the hand on from them. Only frames that took time count (DeepSeek c600 #1: a
   * zero-length frame made this false while a handoff still ran, so the let-go after it started nothing and the old offset went on).
   */
  get ready(): boolean { return this.recorded >= 2 && this.lastDt > 0; }
  /** A handoff is laying its offset on the hand. */
  get running(): boolean { return this.phase !== null; }

  /**
   * A handoff starts now (call on the frame its target is first drawn, before `frame`); `carry`: the hand goes on as it moved over the last
   * two frames (false: it starts from rest where it was drawn).
   */
  begin(carry = true, accel = HANDOFF_ACCEL_M, turnAccel = Infinity): boolean {
    // Not ready: nothing changes, not even a running handoff's budget (dropping its offset here would be a jump of its own). The caller keeps
    // drawing the pose that offset was measured on (c600 #1: arm-reach.ts comeDown; before, it went on over the pose underneath).
    if (!this.ready) return false;
    this.accel = accel; this.turnAccel = turnAccel;
    this.phase = 'carry'; this.clock = 0;
    for (let i = 0; i < this.bones.length; i++) {
      // The turn from the frame before to the last one, per second (left-multiplied: the parent's frame).
      logOf(this.q.copy(this.last[i]).multiply(this.r.copy(this.before[i]).invert()), this.rate, 3 * i);
      for (let k = 0; k < 3; k++) this.rate[3 * i + k] = carry ? this.rate[3 * i + k] / this.lastDt : 0;
      this.carried[i].copy(this.last[i]);
    }
    return true;
  }

  /**
   * After the arm layer wrote this hand for the frame (`dt`: since the last frame): lays the offset on it while a handoff runs, then records
   * the hand as drawn. `remember` before a bone is changed (the figure restores it).
   */
  frame(dt: number, remember: (bone: Bone) => void): void {
    // c600 #1: every dt edge the same way as the springs read it (dynamics.ts clampDelta): NaN or negative is no time, at most MAX_FRAME_DELTA.
    const step = clampDelta(dt);
    if (this.phase) this.blend(step, remember);
    // A frame that took no time is the same instant drawn again: the latest drawing replaces the last one, the history and its interval stay.
    if (step > 0) for (let i = 0; i < this.bones.length; i++) this.before[i].copy(this.last[i]);
    for (let i = 0; i < this.bones.length; i++) this.last[i].copy(this.bones[i].quaternion);
    if (step > 0) { this.recorded = Math.min(2, this.recorded + 1); this.lastDt = step; }
  }

  private blend(dt: number, remember: (bone: Bone) => void): void {
    const n = this.bones.length, root = this.bones[0];
    for (const bone of this.bones) remember(bone);
    if (this.phase === 'carry' || this.phase === 'carry2') {
      // A frame that took no time: the hand drawn where it was carried to, the carry waits for a frame that moves (c600 #1).
      if (dt <= 0) { for (let i = 0; i < n; i++) this.bones[i].quaternion.copy(this.carried[i]); root.updateMatrixWorld(true); return; }
      // The bones hold the target now: where its wrist is.
      root.updateMatrixWorld(true);
      const target = this.wrist.getWorldPosition(this.a);
      for (let i = 0; i < n; i++) {
        const bone = this.bones[i];
        // The drawn hand goes on turning as it did; the offset from the target, and (second frame) how fast it changes.
        this.carried[i].premultiply(expOf(this.rate[3 * i] * dt, this.rate[3 * i + 1] * dt, this.rate[3 * i + 2] * dt, this.q));
        logOf(this.q.copy(this.carried[i]).multiply(this.r.copy(bone.quaternion).invert()), this.v, 0);
        for (let k = 0; k < 3; k++) {
          const j = 3 * i + k;
          if (this.phase === 'carry2') this.v0[j] = dt > 0 ? (this.v[k] - this.x0[j]) / dt : 0;
          this.x0[j] = this.v[k];
        }
        bone.quaternion.copy(this.carried[i]);
      }
      root.updateMatrixWorld(true);
      const off = this.wrist.getWorldPosition(this.b).sub(target);
      if (this.phase === 'carry') this.wristOff.copy(off);
      else {
        // A rotation vector that flipped through a half turn between the two frames says nothing of a speed: that bone starts from rest.
        for (let i = 0; i < n; i++) if (Math.hypot(this.v0[3 * i] * dt, this.v0[3 * i + 1] * dt, this.v0[3 * i + 2] * dt) > 0.5) this.v0.fill(0, 3 * i, 3 * i + 3);
        const speed = dt > 0 ? off.distanceTo(this.wristOff) / dt : 0;
        const spans = handoffSpans(off.length() * this.metersPerUnit, speed * this.metersPerUnit, this.accel);
        let turn = 0;
        for (let i = 0; i < n; i++) if (this.arm[i]) turn = Math.max(turn, Math.hypot(this.x0[3 * i], this.x0[3 * i + 1], this.x0[3 * i + 2]));
        this.span = Math.max(spans.offset, turnSpan(turn, this.turnAccel)); this.spanV = spans.speed;
      }
      this.phase = this.phase === 'carry' ? 'carry2' : 'decay';
      this.clock = 0;
      return;
    }
    this.clock += dt;
    if (this.clock >= Math.max(this.span, this.spanV)) { this.phase = null; return; }
    for (let i = 0; i < n; i++) {
      const j = 3 * i, bone = this.bones[i], T = this.span, t = this.clock, V = this.spanV;
      expOf(offsetAt(this.x0[j], this.v0[j], T, t, V), offsetAt(this.x0[j + 1], this.v0[j + 1], T, t, V), offsetAt(this.x0[j + 2], this.v0[j + 2], T, t, V), this.q);
      bone.quaternion.premultiply(this.q);
    }
    root.updateMatrixWorld(true);
  }
}
