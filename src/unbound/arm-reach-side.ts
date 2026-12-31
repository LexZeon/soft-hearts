/**
 * One hand of ArmReach (arm-reach.ts): what it keeps between frames (Side) and how its arm is solved and blended in from the motion's own pose
 * (solveArm). Split out of arm-reach.ts in wrist round 3 (docs/claude/2026-12-20-one-wrist-one-owner.md) to keep it under 40 KB; no change.
 */
import { Matrix4, Quaternion, Vector3, type Bone } from 'three';
import type { Spring } from './dynamics';
import { handRotation } from './arm-reach-math';
import { blendKeepingWay } from './arm-reach-blend';
import type { HandSegments } from './arm-reach-clearance';
import type { HandHandoff } from './arm-handoff';
import type { ArmAim, HandPose, HandShapeTable, V3 } from './arm-reach-types';

/** A full curl per finger joint (rad), shared out 0.6 / 1 / 0.8 from the knuckle out. */
const CURL_RAD = 75 * Math.PI / 180;
/** How far a forearm turns about itself (rad). */
const TWIST_MAX = 110 * Math.PI / 180;

export interface Side {
  s: 1 | -1;
  upper: Bone; twistUpper: Bone | null; elbow: Bone; twist: Bone | null; wrist: Bone;
  l1: number; l2: number;
  /** Rest vectors (model units): shoulder → elbow, elbow → wrist; the elbow's hinge axis (it bends the forearm forward). */
  upperRest: Vector3; foreRest: Vector3; hinge: Vector3;
  /** The axis a finger joint bends about toward the pads (hand-local, rest). */
  curlAxis: Vector3;
  /** Hand-local axes at rest: toward the middle knuckle, and across the palm (index → little). The palm's pad side is their cross. */
  fingerLocal: Vector3; acrossLocal: Vector3; palmLocal: Vector3;
  /** The finger bones found (index to little, root to tip) and each one's joint (0 root .. 2 last): a missing bone shifts the list, never a joint (Codex T-1106). */
  fingerBones: Bone[]; fingerJoints: number[]; tips: Bone[];
  /** Wrist round 3: the hand's segments its clearance is measured on (arm-reach-clearance.ts). */
  hand: HandSegments;
  weight: Spring; point: [Spring, Spring, Spring];
  /** The hand's orientation (chest frame: finger along x, pads along y), turned toward the goal on the shortest arc each sub-step (two axis springs would pass through nothing when the palm turns over). */
  frame: Quaternion; frameGoal: Quaternion;
  pose: HandPose | null; wave: number; slide: number; high: number; bend: number;
  /** 'point' aimed at a point in the world (HandTarget.at), else null. */
  at: { x: number; y: number; z: number } | null;
  started: boolean; offset: { x: number; y: number; z: number }; roll: number;
  /** The forearm twist last frame (rad, unwrapped), null when the arm is down. */
  twistAngle: number | null;
  /** How far the face goal is pushed out (m) because the fingers came too close to the surface. */
  push: number;
  /** The push as drawn: it follows `push` through a spring of its own and is added to the drawn point along the goal's `away` (arm-reach-push.ts). */
  pushSeen: Spring;
  /** Each solved bone's turn from the motion's pose last frame: the way round its blend keeps (arm-reach-blend.ts). */
  ways: Map<Bone, Quaternion>;
  /** Round 11: every finger joint (thumb 0–2, then index … little 1–3) with its curl and spread axes (hand-local rest). */
  shapeJoints: { bone: Bone; finger: number; joint: number; curl: Vector3; spread: Vector3; /** The thumb's: which way it points at rest. */ dir?: Vector3 }[];
  /** Toward the index side, along the fingers, toward the pads (hand-local rest). */ handAxes?: readonly [Vector3, Vector3, Vector3];
  /** 'aim': the designed arm and hand shape last handed, and whether the springs track the performer (AIM_TRACK) or still catch up. */
  aim: ArmAim | null; fingers: HandShapeTable | null; tracking: boolean;
  /** The palm's centre from the wrist at rest (model units, hand-local): 0.55 of the way to the middle knuckle, ~1 cm toward the pads. */
  palmRest: Vector3;
  /** No middle-finger root on this hand: the palm's direction was estimated from the index and little roots. Such a hand only waves. */
  inferred: boolean;
  /** Both arm lengths are real and the palm's axes are not degenerate. */
  sound: boolean;
  /**
   * The hold's handoff (arm-handoff.ts). While it runs (`following`) the hold is drawn whole (weight 1) under the handoff's offset, until the
   * offset is gone and the request (`asked`, the reach's eased presence) is whole too; `holding`: this frame's request is a hold you have.
   * `drawnSince`: frames drawn since this layer last switched the hand's gesture itself (at its "down": a small step of its own, not a motion).
   */
  handoff: HandHandoff; following: boolean; asked: number; holding: boolean; drawnSince: number;
}

/** Her thumb's joints turned to point as asked, each from where it points at rest (its parent's turn taken off); a thumb of two joints ends as one of three does. A hand without the axes, or a thumb it has not: none. */
export function thumbTurns(side: Pick<Side, 'shapeJoints' | 'handAxes'>, to: readonly [V3, V3, V3]): Map<Bone, Quaternion> {
  const out = new Map<Bone, Quaternion>(), axes = side.handAxes, before = new Quaternion(); if (!axes) return out;
  const thumb = side.shapeJoints.filter(j => j.finger === 0 && j.dir);
  for (const [i, j] of thumb.entries()) {
    if (!j.dir) continue;
    const from = Math.min(j.joint, 2), short = thumb.length === 2, v = short ? i ? to[2] : { x: to[0].x + to[2].x, y: to[0].y + to[2].y, z: to[0].z + to[2].z } : to[from], aim = new Vector3().addScaledVector(axes[0], v.x).addScaledVector(axes[1], v.y).addScaledVector(axes[2], v.z); if (!(aim.lengthSq() > 1e-6)) continue;
    const whole = new Quaternion().setFromUnitVectors(j.dir, aim.normalize()); out.set(j.bone, before.clone().invert().multiply(whole)); before.copy(whole);
  }
  return out;
}

/** Solves this side's arm for the palm at `palmTarget` (world), the hand turned to `finger` / `normal`, and blends it in from the motion's own pose by `w`. */
export function solveArm(side: Side, palmTarget: Vector3, finger: Vector3, normal: Vector3, pole: Vector3, w: number, curl: number, remember: (bone: Bone) => void, handShape?: HandShapeTable): void {
  // Round 11: a hand shape also writes the thumb (its joints are only in shapeJoints).
  const thumb = handShape ? side.shapeJoints.filter(j => j.finger === 0).map(j => j.bone) : [];
  const bones = [side.upper, side.twistUpper, side.elbow, side.twist, side.wrist, ...side.fingerBones, ...thumb].filter((b): b is Bone => !!b);
  for (const bone of bones) remember(bone);
  const original = bones.map(b => b.quaternion.clone());
  // The hand's wanted world rotation: its rest axes (finger, across) onto the wanted ones (finger, across = palm × finger with the pad side toward `normal`).
  // Both bases right-handed (finger, pads, finger × pads), so the map is a rotation for either hand: rest pads → `normal`.
  const handWorld = handRotation(side, finger, normal);
  // Palm centre in hand-local (0.55 of the way to the knuckles, ~1 cm toward the pads): the wrist goes where that lands.
  const palmOffset = side.palmRest.clone().applyQuaternion(handWorld);
  const wristTarget = palmTarget.clone().sub(palmOffset);

  // Two bones as a real arm: the elbow is a hinge (it only bends, forward), so its bend comes from the distance alone; then the
  // whole bent arm is turned at the shoulder so the wrist lands on the target and the elbow points along the pole. No
  // shortest-arc guesses, so the upper arm's roll is defined everywhere and moves continuously.
  if (side.twistUpper) side.twistUpper.quaternion.identity();
  if (side.twist) side.twist.quaternion.identity();
  const S = side.upper.getWorldPosition(new Vector3());
  const d0 = wristTarget.clone().sub(S), dist = Math.min((side.l1 + side.l2) * 0.995, Math.max(Math.abs(side.l1 - side.l2) + 1e-3, d0.length()));
  const dir = d0.lengthSq() > 1e-12 ? d0.normalize() : new Vector3(0, -1, 0);
  const cosInner = (side.l1 * side.l1 + side.l2 * side.l2 - dist * dist) / (2 * side.l1 * side.l2);
  const bend = Math.PI - Math.acos(Math.min(1, Math.max(-1, cosInner)));
  const hinge = new Quaternion().setFromAxisAngle(side.hinge, bend);
  side.elbow.quaternion.copy(hinge);
  // The bent arm in the upper arm's own frame (rest axes): shoulder → elbow, shoulder → wrist.
  const elbowLocal = side.upperRest.clone(), wristLocal = side.upperRest.clone().add(side.foreRest.clone().applyQuaternion(hinge));
  const a1 = wristLocal.clone().normalize(), a2 = elbowLocal.clone().addScaledVector(a1, -elbowLocal.dot(a1)).normalize();
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0).addScaledVector(dir, -dir.y);
  p.normalize();
  const have = new Matrix4().makeBasis(a1, a2, new Vector3().crossVectors(a1, a2));
  const want = new Matrix4().makeBasis(dir, p, new Vector3().crossVectors(dir, p));
  const upperWorld = new Quaternion().setFromRotationMatrix(want.multiply(have.transpose()));
  const parentUpper = side.upper.parent ? side.upper.parent.getWorldQuaternion(new Quaternion()) : new Quaternion();
  side.upper.quaternion.copy(parentUpper.invert().multiply(upperWorld));
  side.upper.updateMatrixWorld(true);
  // The hand: its wanted world rotation, the forearm twist bone taking half of the twist about the forearm.
  const parentQ = side.wrist.parent!.getWorldQuaternion(new Quaternion());
  let local = parentQ.clone().invert().multiply(handWorld);
  if (side.twist) {
    // The whole twist about the forearm goes to the forearm twist bone (made for it); the wrist keeps only its bend, so blending
    // the wrist from the motion's pose never swings through a half turn.
    const axis = side.wrist.position.clone().normalize();
    // The twist: how far the palm has to turn about the forearm, measured between the palm's normal with no twist and the
    // wanted one, both seen along the forearm (well defined unless the palm faces along the forearm, which no pose asks for;
    // a swing-twist split of the wrist's rotation is not, near a half-turn swing).
    const forearm = side.wrist.getWorldPosition(new Vector3()).sub(side.elbow.getWorldPosition(new Vector3())).normalize();
    const palmNow = side.palmLocal.clone().applyQuaternion(parentQ);
    const p0 = palmNow.addScaledVector(forearm, -palmNow.dot(forearm)), p1 = normal.clone().addScaledVector(forearm, -normal.dot(forearm));
    let angle = Math.atan2(forearm.dot(new Vector3().crossVectors(p0, p1)), p0.dot(p1));
    // Unwrapped against last frame's (passing a half turn never flips it to the other side) and held within what a forearm can
    // turn (±110°); past that the wrist takes the rest.
    if (side.twistAngle !== null) while (angle - side.twistAngle > Math.PI) angle -= 2 * Math.PI;
    if (side.twistAngle !== null) while (angle - side.twistAngle < -Math.PI) angle += 2 * Math.PI;
    side.twistAngle = angle;
    const held = Math.max(-TWIST_MAX, Math.min(TWIST_MAX, angle));
    side.twist.quaternion.multiply(new Quaternion().setFromAxisAngle(axis, held));
    side.twist.updateMatrixWorld(true);
    local = side.wrist.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(handWorld);
  }
  side.wrist.quaternion.copy(local);
  // Fingers: straighter for an open palm (their rest is straight).
  const solved = bones.map(b => b.quaternion.clone());
  const shaped = handShape ?? null, thumbTo = shaped?.thumbTo ? thumbTurns(side, shaped.thumbTo.to) : null;
  bones.forEach((bone, i) => {
    const f = side.fingerBones.indexOf(bone);
    const joint = shaped ? side.shapeJoints.find(j => j.bone === bone) : undefined;
    if (shaped && joint) {
      // Round 11: this joint's place in the hand shape (spread, then curl about its own axes), from the motion's own by w.
      const [c, sp] = (joint.finger === 0 ? shaped.thumb : shaped.fingers[joint.finger - 1])[Math.min(joint.joint, 2)];
      const goal = new Quaternion().setFromAxisAngle(joint.spread, sp * Math.PI / 180).multiply(new Quaternion().setFromAxisAngle(joint.curl, c * Math.PI / 180));
      const pointed = thumbTo?.get(bone); if (pointed) goal.slerp(pointed, shaped.thumbTo!.by);
      bone.quaternion.copy(original[i]).slerp(goal, w);
    } else if (f >= 0) {
      // Fingers: straighter (their rest is straight) or curled toward the pads, each joint by its share; from the motion's own by w.
      bone.quaternion.copy(original[i]).slerp(curl < 0 ? new Quaternion() : new Quaternion().setFromAxisAngle(side.curlAxis, curl * CURL_RAD * [0.6, 1, 0.8][side.fingerJoints[f]]), Math.abs(curl) * w); // the bone's own joint (T-1106)
    } else blendKeepingWay(original[i], solved[i], w, side.ways, bone, bone.quaternion); // never the other way round from one frame to the next (arm-reach-blend.ts)
  });
  side.upper.updateMatrixWorld(true);
}