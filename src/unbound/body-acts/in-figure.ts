/**
 * I-128: the body words her figure plays by itself (docs/claude/2026-12-22-i128-body-words.md): one turn where she stands (turn.ts) and a
 * point at a place on your screen (point.ts). The figure asks each frame what of her these own, so it stays one owner per part:
 *  - a turn owns her feet, heading and hips (the gait waits) and adds her neck, head, chest and arms on top of the springs;
 *  - a point owns her eyes' target and one hand's request (the arm layer draws it), and turns her chest a little.
 * A point asked while she turns waits for the turn to end; one asked down is over for good, whatever follows.
 * Each arm has one owner: an arm one of her actions holds (a wave, a hand over her mouth, 叉腰) is not let go by a point or a turn (`pose`,
 * `held`), a hand the arm layer draws covers what is under it, and a game or a held hand takes its hand from a point (`handsWithPoint`).
 */
import { Quaternion, type Bone } from 'three';
import type { BodyAct } from '../../../shared/unbound/body-acts';
import type { HandTargets } from '../arm-reach-types';
import type { Gait, GaitBody } from '../gait';
import type { BodySense } from '../motion/generator';
import type { PointAt, PointPose } from './point';
import { TurnInPlace, type TurnPose, type TurnSpec } from './turn';

export interface ActBones { chest: Bone | null; neck: Bone | null; head: Bone | null; arms: readonly { bone: Bone; elbow: Bone | null; roll: number; side: number }[] }
/** A cut point (a second one, a stop, a turn) hands her chest and free arms over in this long, from where they are. */
const HANDOVER_S = 0.5;
/** What a point adds to her chest and to each arm it does not use. */
interface Loose { chestYaw: number; free: number[]; elbow: number[] }
const NONE: Loose = { chestYaw: 0, free: [0, 0], elbow: [0, 0] };
const still = (l: Loose): boolean => !l.chestYaw && l.free.every(v => !v) && l.elbow.every(v => !v);
/** [left, right], as the point asks them now; nothing once she is lowering it early. */
const looseOf = (point: PointPose | null, lowered: boolean): Loose => !point || lowered ? NONE : {
  chestYaw: point.chestYaw,
  free: [point.hands.left ? 0 : point.free, point.hands.right ? 0 : point.free], elbow: [point.hands.left ? 0 : point.freeElbow, point.hands.right ? 0 : point.freeElbow],
};
/** Whose request each hand follows while she points: a game's, an offer's or a held hand's (their performer's arm) first, then the point's, then the rest. */
export function handsWithPoint(asked: HandTargets | undefined, point: HandTargets): HandTargets {
  const hand = (side: 'left' | 'right') => (asked?.[side]?.pose === 'aim' ? asked[side] : point[side] ?? asked?.[side] ?? null);
  return { left: hand('left'), right: hand('right') };
}
/** A straight elbow, as at rest. */
const STRAIGHT = new Quaternion();
type Rotate = (bone: Bone | null, x: number, y: number, z: number) => void;

export class BodyActs {
  private spin: TurnInPlace | null = null;
  private point: PointAt | null = null;
  private waiting: PointAt | null = null;
  private told: PointAt | null = null;
  private shown: Loose = NONE;
  private from: Loose | null = null;
  private since = 0;
  private cut(): void { if (!still(this.shown)) { this.from = this.shown; this.since = 0; } }
  /** She did it: a turn has ended, or her hand is up at the spot and she looks at you. Set by whoever asks for the acts (port.ts). */
  onDone: ((act: BodyAct) => void) | null = null;

  /** True while she is turning (she counts as moving then). */
  get turning(): boolean { return !!this.spin; }
  get pointing(): boolean { return !!this.point || !!this.waiting; }
  /** The hand a point has or is about to take; null once it goes down. */
  get pointingHand(): 'left' | 'right' | null { const point = this.waiting ?? this.point; return point?.handUp ? point.side : null; }

  /** Only from a still stand on both feet. False: not now. */
  turnAround(spec: TurnSpec, gait: Gait, body: GaitBody): boolean {
    if (this.spin || gait.walking || gait.hopPhase !== null || gait.stance !== 'both' || gait.footStates.some(f => f.phase !== 'planted')) return false;
    this.spin = new TurnInPlace(spec, { ...gait.rootState, feet: [{ ...gait.footStates[0] }, { ...gait.footStates[1] }], pelvis: { ...gait.pelvis } }, body.toes ?? [body.toe, body.toe]);
    // A point under way gives way: not yet shown, it starts after the turn; shown or asked down, it is over (never a half-done or a stopped point taken up again).
    if (this.point) { this.cut(); if (this.told !== this.point && !this.point.lowered) this.waiting = this.point.again(); this.point = null; }
    return true;
  }
  pointAt(act: PointAt): void { if (this.spin) { this.waiting = act; return; } this.cut(); this.point = act; }
  /** A stop or a new reply: her hand comes down, what waits is dropped. A turn finishes (cutting it would jump). */
  lower(): void { this.waiting = null; if (this.point && !this.point.lowered) { this.cut(); this.point.lower(); } }
  /** Another screen: nothing carries over. */
  reset(): void { this.spin = null; this.point = null; this.waiting = null; this.shown = NONE; this.from = null; }

  /** One frame. `turn`: who has her feet; `point`: what her eyes and a hand are asked (with `done` on its last frame). */
  step(dt: number, sense: BodySense | null): { turn: TurnPose | null; point: PointPose | null } {
    this.since += Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const turn = this.spin?.step(dt) ?? null;
    if (turn?.done) { this.spin = null; this.onDone?.('spin'); }
    if (!this.spin && this.waiting) { this.point = this.waiting; this.waiting = null; }
    const point = this.spin ? null : this.point?.step(dt, sense) ?? null;
    if (point?.shown && this.told !== this.point) { this.told = this.point; this.onDone?.('point'); }
    let loose = looseOf(point, this.point?.lowered === true);
    if (this.from) {
      const u = Math.min(1, this.since / HANDOVER_S), w = u * u * u * (10 + u * (-15 + 6 * u)), a = this.from, b = loose, mix = (x: number, y: number) => x + (y - x) * w;
      loose = { chestYaw: mix(a.chestYaw, b.chestYaw), free: a.free.map((x, i) => mix(x, b.free[i])), elbow: a.elbow.map((x, i) => mix(x, b.elbow[i])) };
      if (u >= 1) this.from = null;
    }
    this.shown = loose;
    if (point?.done) this.point = null;
    return { turn, point };
  }

  /** After the springs: the turn's own neck, head, chest and arms, and the chest's share of a point. `held` 0..1: how much of her arms her actions hold (eased by them). */
  pose(rotate: Rotate, bones: ActBones, turn: TurnPose | null, held = 0): void {
    const ours = 1 - Math.min(1, Math.max(0, held));
    // An arm let go: a little out from her side, its elbow partly unfolded from what the motion holds it in.
    const loosen = (arm: ActBones['arms'][number], out: number, unfold: number) => { if (!ours) return; rotate(arm.bone, 0, 0, -arm.roll * out * ours); rotate(arm.elbow, 0, 0, 0); arm.elbow?.quaternion.slerp(STRAIGHT, unfold * ours); };
    const point = this.shown;
    if (!still(point)) {
      rotate(bones.chest, 0, point.chestYaw, 0);
      for (const arm of bones.arms) { const i = arm.side > 0 ? 0 : 1; if (point.free[i] || point.elbow[i]) loosen(arm, point.free[i], point.elbow[i]); }
    }
    if (!turn) return;
    rotate(bones.chest, 0, turn.chestYaw, 0);
    rotate(bones.neck, turn.headPitch * 0.4, turn.headYaw * 0.38, turn.headRoll * 0.4);
    rotate(bones.head, turn.headPitch * 0.6, turn.headYaw * 0.62, turn.headRoll * 0.6);
    for (const arm of bones.arms) loosen(arm, turn.arms[arm.side > 0 ? 0 : 1], turn.elbows);
  }
}
