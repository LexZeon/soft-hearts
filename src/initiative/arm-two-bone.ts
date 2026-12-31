/**
 * The two-bone arm both of her procedural arm layers use (moved out of hand-reach.ts, I-087, unchanged; shared with body-contact.ts,
 * docs/claude/2026-12-08-akimbo-plan.md):
 *  - `solveTwoBoneArm`: shoulder → wrist goal at distance `d` along unit `dir`, upper arm `l1`, forearm `l2`; the elbow bends toward
 *    `pole` (its part across `dir`). Gives the upper arm's and the forearm's world directions (law of cosines, analytic: the same goal
 *    gives the same arm, a goal that moves a little moves the arm a little).
 *  - `writeArm`: those directions, the hand's direction (wrist → middle knuckle) and where its pads face, written as each bone's local
 *    rotation through `write(bone, local, weight)` (the caller remembers the bone and blends by the weight): the upper arm by its rest
 *    direction and hinge, the elbow by its rest forearm, the hand split into a twist about the forearm (onto 手捩 when the rig has it)
 *    and the rest on the wrist.
 */
import { Quaternion, Vector3, type Bone, type Matrix4 } from 'three';
import { alignTwo } from './rps-performance';
import type { HandRig } from './hand-rig';

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/**
 * Writes the upper arm's (`U`) and forearm's (`F`) world directions for the wrist goal `goal` (shoulder → wrist; `d` its length, `dir` the
 * unit direction the bend plane is built on, normally goal / d); `pole` is used as scratch (left as the bend direction).
 */
export function solveTwoBoneArm(dir: Vector3, goal: Vector3, d: number, l1: number, l2: number, pole: Vector3, U: Vector3, F: Vector3, up: Vector3): void {
  const perp = pole.addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.copy(up).multiplyScalar(-1).addScaledVector(dir, dir.y);
  perp.normalize();
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  U.copy(dir).multiplyScalar(cosA).addScaledVector(perp, sinA).normalize();
  F.copy(goal).addScaledVector(U, -l1).normalize();
}

export interface ArmScratch { q1: Quaternion; q2: Quaternion; q3: Quaternion; q4: Quaternion; v: Vector3; m1: Matrix4; m2: Matrix4; align: Vector3[] }

/**
 * The arm's bones from world directions (U upper arm, K its hinge axis, F forearm, H hand, P where the pads face). `rig.upper`, `elbow` and
 * `wrist` must be set. Each bone's local is computed from its parent as it is after the previous write (the caller's blend included).
 */
export function writeArm(rig: HandRig, U: Vector3, K: Vector3, F: Vector3, H: Vector3, P: Vector3, weight: number,
  write: (bone: Bone, local: Quaternion, weight: number) => void, s: ArmScratch): void {
  const upper = rig.upper!, elbow = rig.elbow!, wrist = rig.wrist!;
  const upperParent = upper.parent ? upper.parent.getWorldQuaternion(s.q3) : s.q3.identity();
  write(upper, upperParent.invert().multiply(alignTwo(rig.restUpper, rig.restHinge, U, K, s.q4, s.m1, s.m2, s.align)), weight);
  const elbowParent = elbow.parent ? elbow.parent.getWorldQuaternion(s.q3) : s.q3.identity();
  const local = s.v.copy(F).applyQuaternion(elbowParent.invert());
  write(elbow, s.q4.setFromUnitVectors(rig.restFore, local.normalize()), weight);
  const handWorld = alignTwo(rig.restHand, rig.restPalm, H, P, s.q1, s.m1, s.m2, s.align);
  if (rig.twist) {
    const relative = elbow.getWorldQuaternion(s.q3).invert().multiply(handWorld);
    const axis = rig.restFore, dot = relative.x * axis.x + relative.y * axis.y + relative.z * axis.z;
    const twist = s.q4.set(axis.x * dot, axis.y * dot, axis.z * dot, relative.w);
    if (twist.lengthSq() < 1e-9) twist.identity(); else twist.normalize();
    write(rig.twist, twist, weight);
    write(wrist, s.q2.copy(twist).invert().multiply(relative), weight);
  } else {
    const wristParent = wrist.parent ? wrist.parent.getWorldQuaternion(s.q3) : s.q3.identity();
    write(wrist, wristParent.invert().multiply(handWorld), weight);
  }
}
