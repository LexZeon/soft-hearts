/**
 * The arm reach's hand math (split out of arm-reach.ts unchanged, 2026-12-15, to make room for its per-pose ability and receipts): the hand's
 * rotation from its rest axes, the designed arm of an 'aim' as a goal, and the frame of a finger and pad direction. Pure three.js math.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ArmAim, HandShapeTable, V3 } from './arm-reach-types';

/** What these read of one side of the reach (arm-reach.ts Side). */
export interface HandSideRest {
  /** Hand-local axes at rest: toward the middle knuckle, and where the pads face. */
  fingerLocal: Vector3; palmLocal: Vector3;
  /** Upper arm and forearm lengths (model units). */
  l1: number; l2: number;
  /** The palm's centre from the wrist at rest (model units, hand-local). */
  palmRest: Vector3;
  aim: ArmAim | null; fingers: HandShapeTable | null;
}
export interface HandGoal {
  point: Vector3; finger: Vector3; normal: Vector3; pole: Vector3; curl: number; shape?: HandShapeTable;
  /** Which way the hand is pushed off her face (chest frame, unit; arm-reach-push.ts). None: this pose is never pushed. */
  away?: Vector3;
}

/**
 * The hand's rotation: its rest axes (finger, pads) onto the wanted ones. Both bases right-handed (finger, pads, finger × pads), so the
 * map is a rotation for either hand. In the frame `finger` and `normal` are given in (world for solve, the chest's for aimGoal).
 */
export function handRotation(side: HandSideRest, finger: Vector3, normal: Vector3): Quaternion {
  const restPalm = side.palmLocal.clone().addScaledVector(side.fingerLocal, -side.palmLocal.dot(side.fingerLocal)).normalize();
  const restBasis = new Matrix4().makeBasis(side.fingerLocal, restPalm, new Vector3().crossVectors(side.fingerLocal, restPalm));
  const wantBasis = new Matrix4().makeBasis(finger, normal, new Vector3().crossVectors(finger, normal));
  return new Quaternion().setFromRotationMatrix(wantBasis.multiply(restBasis.transpose()));
}

/**
 * 'aim' (I-154 batch 4): the designed arm as this side's goal, in the chest frame from the shoulder (units): the wrist at
 * upper·l1 + fore·l2, the palm's centre past it as the hand is turned, the elbow pointing along `upper`, the hand shape as handed.
 */
export function aimGoal(side: HandSideRest): HandGoal | null {
  const a = side.aim;
  if (!a) return null;
  const unit = (v: V3) => { const out = new Vector3(v.x, v.y, v.z); return Number.isFinite(out.lengthSq()) && out.lengthSq() > 1e-12 ? out.normalize() : null; };
  const upper = unit(a.upper), fore = unit(a.fore), finger = unit(a.hand), pads = unit(a.palm);
  if (!upper || !fore || !finger || !pads) return null;
  const normal = pads.addScaledVector(finger, -pads.dot(finger));
  if (normal.lengthSq() < 1e-8) return null;
  normal.normalize();
  const point = upper.clone().multiplyScalar(side.l1).addScaledVector(fore, side.l2).add(side.palmRest.clone().applyQuaternion(handRotation(side, finger, normal)));
  return { point, finger, normal, pole: upper, curl: 0, shape: side.fingers ?? undefined };
}

/** The rotation taking x to `finger` and y to `normal` (made orthogonal to it). */
export function frameOf(finger: Vector3, normal: Vector3): Quaternion {
  const f = finger.clone().normalize(), n = normal.clone().addScaledVector(f, -normal.dot(f)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(f, n, new Vector3().crossVectors(f, n)));
}
