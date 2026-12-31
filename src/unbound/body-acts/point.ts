/**
 * I-128（docs/claude/2026-12-22-i128-body-words.md）: "指给你看": her eyes go there first (her head follows through the gaze's own split), her
 * hand comes up to it a beat later, she looks back at you while it still points, gives it one small push, lowers it. Pure timing and
 * targets: the arm itself is the arm layer's (point-goal.ts), its rise and fall the arm layer's springs.
 */
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import type { BodyStyle } from './character';
import type { HandTargets, V3 } from '../arm-reach-types';
import type { BodySense } from '../motion/generator';
import { toHerFrame } from '../motion/lens-align';

export const POINT_KNOBS = Object.freeze({
  /** The hand starts this long after her eyes. */
  handAfterS: 0.28,
  /** She looks back at you this long in; the hand is asked down this long in; done. */
  backS: 1.65, downS: 3.2, doneS: 4,
  tapAtS: 2.1, tapS: 0.34,
  /** The other arm: this much out from her side, its elbow this much unfolded (shares). */
  free: 0.12, freeElbow: 0.5,
  /** Her chest goes part of the way (share, cap rad). */
  chest: 0.25, chestMax: 16 * Math.PI / 180,
});

const S5 = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (10 + x * (-15 + 6 * x)); };

/** What her mood changes in a point (pointStyleFor); every part 0 (tempo 1) at her baseline. */
export interface PointStyle {
  tempo: number;
  /** The hand comes this much later (s) and rises over this long (s) instead of at once. */
  lateS: number; riseS: number;
  /** Her arm stays this much bent (share of its length). */
  bend: number;
  /** She keeps it up this much longer (−: shorter, s) and looks back at you this much sooner (s). */
  holdS: number; soonerS: number;
  /** A second little push after the first, 0..1; the chest's share, multiplied. */
  again: number; chest: number;
}
export const NEUTRAL_POINT_STYLE: Readonly<PointStyle> = Object.freeze({ tempo: 1, lateS: 0, riseS: 0, bend: 0, holdS: 0, soonerS: 0, again: 0, chest: 1 });
export function pointStyleFor(style: Readonly<BodyStyle>): PointStyle {
  const { mood, reluctant } = style, glad = Math.max(0, mood.excited) * (1 - reluctant);
  return {
    tempo: style.tempo, lateS: 0.45 * reluctant, riseS: 0.7 * reluctant, bend: 0.16 * reluctant, holdS: 0.3 * mood.ease - 0.7 * reluctant,
    soonerS: 0.45 * mood.close, again: Math.min(1, glad + 0.3 * mood.bored * (1 - reluctant)), chest: 1 + 0.5 * glad - 0.4 * reluctant,
  };
}

export interface PointPose {
  /** Where she looks (rad from her head as it is: yaw + her left, pitch + down). */
  eyes: { yaw: number; pitch: number };
  hands: HandTargets;
  chestYaw: number;
  /** Her other arm lets go of what it held in front and hangs a little freer (share of its relaxed drop). */
  free: number; freeElbow: number;
  /** Her hand is up at the spot and she looks at you: she has pointed. */
  shown: boolean;
  done: boolean;
}

export class PointAt {
  private t = 0;
  private cut = false;
  private readonly style: Readonly<PointStyle>;
  private readonly downS: number;
  private readonly backS: number;
  private at: V3 | null = null;
  /** `aim`: the point, scene units, asked as she begins it (after a turn she stands and faces otherwise than when it was asked). `camera`: your eye, world meters. */
  constructor(readonly side: 'left' | 'right', private readonly aim: () => V3, private readonly camera: V3, style: Readonly<PointStyle> | null = null) {
    const K = POINT_KNOBS, s = this.style = style ?? NEUTRAL_POINT_STYLE;
    this.backS = K.backS + s.lateS + s.riseS * 0.5 - s.soonerS;
    this.downS = K.downS + s.lateS + s.riseS * 0.5 + s.holdS;
  }

  get clock(): number { return this.t; }
  /** Her hand is up at it, or about to be: not on its way down. */
  get handUp(): boolean { return this.t < this.downS; }
  /** Asked down before its own time. */
  get lowered(): boolean { return this.early; }
  private early = false;
  /** The same point from its start (a turn came before she had shown it). */
  again(): PointAt { return new PointAt(this.side, this.aim, this.camera, this.style); }
  /** Her hand down now (a stop, a new reply). */
  lower(): void { if (this.t < this.downS) { this.cut = this.t < this.backS; this.early = true; this.t = this.downS; } }

  step(dt: number, sense: BodySense | null): PointPose {
    const K = POINT_KNOBS, s = this.style, downS = this.downS, doneS = downS + (K.doneS - K.downS), handS = K.handAfterS + s.lateS;
    this.t = Math.min(doneS, this.t + Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0)) * s.tempo);
    const t = this.t, back = S5((t - this.backS) / 0.2);
    const at = this.at ??= this.aim(), there = { x: at.x * MMD_UNIT_M, y: at.y * MMD_UNIT_M, z: at.z * MMD_UNIT_M };
    const see = back > 0.5 ? this.camera : there;
    const head = sense?.head, heading = sense?.root.heading ?? 0;
    const d = head ? toHerFrame({ x: see.x - head.x, y: see.y - head.y, z: see.z - head.z }, heading) : { x: 0, y: 0, z: 1 };
    const eyes = { yaw: Math.atan2(d.x, d.z), pitch: Math.atan2(-d.y, Math.hypot(d.x, d.z)) };
    const up = t >= handS && t < downS, rise = s.riseS > 0 ? S5((t - handS) / s.riseS) : 1;
    const push = (from: number) => { const u = (t - from) / K.tapS; return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0; };
    const tapAtS = this.backS + (K.tapAtS - K.backS), tap = push(tapAtS) + s.again * push(tapAtS + K.tapS * 0.95);
    const hand = up || t >= downS ? { weight: up ? rise : 0, pose: 'point' as const, wave: 0, slide: Math.min(1, tap), bend: s.bend, at } : null;
    const toPoint = head ? toHerFrame({ x: there.x - head.x, y: 0, z: there.z - head.z }, heading) : { x: 0, y: 0, z: 1 };
    const turn = Math.atan2(toPoint.x, Math.max(0.05, toPoint.z)) * K.chest * s.chest;
    const chestYaw = Math.max(-K.chestMax, Math.min(K.chestMax, turn)) * S5((t - 0.2) / 0.7) * (1 - S5((t - downS + 0.3) / 0.8));
    const loose = S5((t - handS) / 0.6) * (1 - S5((t - downS) / 0.7));
    return { eyes, free: K.free * loose, freeElbow: K.freeElbow * loose, hands: { left: this.side === 'left' ? hand : null, right: this.side === 'right' ? hand : null }, chestYaw, shown: !this.cut && t >= this.backS, done: t >= doneS };
  }
}

/**
 * The point on your screen (fractions across and down, 0..1) as a point in her world (scene units) she can point at: on the camera's ray
 * through it, a little in front of where she stands (`planeZ`, scene units). Any point of that ray projects to the same screen spot, so a
 * hand aimed at it is aimed at the spot on screen.
 */
export function screenPoint(camera: PerspectiveCamera, across: number, down: number, planeZ: number): V3 | null {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  if (!Number.isFinite(across) || !Number.isFinite(down) || !Number.isFinite(planeZ)) return null;
  camera.updateMatrixWorld();
  const from = camera.getWorldPosition(new Vector3());
  const ray = new Vector3(c(across) * 2 - 1, 1 - c(down) * 2, 0.5).unproject(camera).sub(from).normalize();
  if (Math.abs(ray.z) < 1e-6) return null;
  const s = (planeZ - from.z) / ray.z;
  if (!(s > 0)) return null;
  const p = ray.multiplyScalar(s).add(from);
  return { x: p.x, y: p.y, z: p.z };
}
