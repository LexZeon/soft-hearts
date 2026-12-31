/** A hand brought to her own face (rubbing an eye), on any body's own arm: two bones, their lengths kept. */
import { Matrix4, Quaternion, Vector3, type Bone } from 'three';
import type { SleepRig } from './sleep-postures';

export interface FaceReach {
  /** 1 her left arm, -1 her right. */
  side: 1 | -1;
  /** Where the fingertips go: out from her head joint in the head's own frame, in head radii (x toward this arm's side). */
  at: readonly [number, number, number];
  /** 0..1 */
  weight: number;
}
export const headRadius = (rig: SleepRig): number => rig.capsules.find(c => c.segment === 'head')?.radius ?? rig.height * 0.05;

/** Slerps her upper arm and forearm toward the reach; false: this body has no such arm. `touch` hears a bone just before it is written. */
export function reachFace(rig: SleepRig, ask: FaceReach, touch: (index: number, bone: Bone) => void): boolean {
  const name = ask.side === 1 ? 'Left' : 'Right', arm = rig.slot[`arm${name}`], elbow = rig.slot[`elbow${name}`], wrist = rig.slot[`wrist${name}`], head = rig.slot.head;
  if (arm < 0 || elbow < 0 || wrist < 0 || head < 0) return false;
  const armBone = rig.bones[arm].bone, elbowBone = rig.bones[elbow].bone, headBone = rig.bones[head].bone;
  armBone.parent?.updateWorldMatrix(true, false); headBone.updateWorldMatrix(true, false);
  const shoulder = armBone.getWorldPosition(new Vector3());
  const l1 = rig.bones[elbow].rest.distanceTo(rig.bones[arm].rest), l2 = rig.bones[wrist].rest.distanceTo(rig.bones[elbow].rest);
  const headQ = headBone.getWorldQuaternion(new Quaternion()), headP = headBone.getWorldPosition(new Vector3()), r = headRadius(rig);
  const spot = new Vector3(ask.at[0] * ask.side, ask.at[1], ask.at[2]).multiplyScalar(r).applyQuaternion(headQ).add(headP);
  // The wrist goes a hand-length short of it (the fingers reach it): on the way from her shoulder, or back along the fingers.
  const handLen = rig.capsules.find(c => c.segment === `hand${name}`) ? r * 0.9 : r * 0.7;
  const toSpot = spot.clone().sub(shoulder), dist = toSpot.length();
  const reach = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, dist - handLen));
  const dir = toSpot.normalize();
  // Elbow points down and out (pole), so the forearm comes up in front of the chest.
  const pole = new Vector3(ask.side * 0.6, -1, -0.2).applyQuaternion(rig.bones[rig.slot.upperBody].bone.getWorldQuaternion(new Quaternion()));
  const out = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const cos = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const elbowAt = shoulder.clone().addScaledVector(dir, l1 * cos).addScaledVector(out, l1 * sin);
  const wristAt = shoulder.clone().addScaledVector(dir, reach);
  aimArm(rig, name, elbowAt.sub(shoulder).normalize(), wristAt.sub(shoulder).addScaledVector(elbowAt, -l1).normalize(), ask.weight, touch);
  return true;
}

/** Her hand along `fingers` with its palm toward `palm` (world); what of it is a turn about the forearm is shared out along the forearm, so no wrist is wrung. */
export function layHand(rig: SleepRig, name: 'Left' | 'Right', fingers: Vector3, palm: Vector3, weight: number, touch: (index: number, bone: Bone) => void): void {
  const wrist = rig.slot[`wrist${name}`], elbow = rig.slot[`elbow${name}`], twist = rig.slot[`wristTwist${name}`], along = rig.restDir[`elbow${name}`]!, bone = rig.bones[wrist].bone;
  bone.parent!.updateWorldMatrix(true, false);
  // At rest a palm faces down and in, square to the fingers.
  const from = basis(along, new Vector3(name === 'Left' ? -0.4 : 0.4, -1, 0)), to = basis(fingers, palm);
  const local = bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(to.multiply(from.invert()));
  const dot = local.x * along.x + local.y * along.y + local.z * along.z, angle = 2 * Math.atan2(dot, local.w), half = Math.atan2(Math.sin(angle), Math.cos(angle)), t = Math.min(1, Math.max(0, (Math.abs(half) - 2.1) / (Math.PI - 2.1)));
  const turn = half * (1 - t * t * (3 - 2 * t)); // half a turn is as far one way round as the other: none of it there, or the forearm snapped over
  const fore = twist >= 0 ? twist : elbow, share = turn * (twist >= 0 ? 0.75 : 0.5), about = (a: number) => new Quaternion().setFromAxisAngle(along, a);
  touch(fore, rig.bones[fore].bone); rig.bones[fore].bone.quaternion.multiply(about(share * weight));
  local.premultiply(about(-share));
  touch(wrist, bone); bone.quaternion.slerp(local, weight);
}
/** The turn that carries +x to `a` and +y to `b` made square to it. */
export function basis(a: Vector3, b: Vector3): Quaternion {
  const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -b.dot(x)); if (y.lengthSq() < 1e-8) y.set(x.y, -x.x, 0); y.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
}

/** Her upper arm and forearm toward two world directions, by `weight` (world directions -> local rotations from the arm's own rest directions; the parents undone). */
export function aimArm(rig: SleepRig, name: 'Left' | 'Right', upperDir: Vector3, foreDir: Vector3, weight: number, touch: (index: number, bone: Bone) => void): void {
  const arm = rig.slot[`arm${name}`], elbow = rig.slot[`elbow${name}`];
  if (arm < 0 || elbow < 0) return;
  const armBone = rig.bones[arm].bone, elbowBone = rig.bones[elbow].bone;
  const parentQ = armBone.parent!.getWorldQuaternion(new Quaternion());
  const armLocal = new Quaternion().setFromUnitVectors(rig.restDir[`arm${name}`]!, upperDir.clone().applyQuaternion(parentQ.clone().invert()));
  // The bones between the arm and the elbow (the twist bone), parent to child, as they are now.
  const chain: Quaternion[] = [];
  for (let b = rig.bones[elbow].parent; b >= 0 && b !== arm; b = rig.bones[b].parent) chain.unshift(rig.bones[b].bone.quaternion);
  const mid = new Quaternion().copy(parentQ).multiply(armLocal);
  for (const link of chain) mid.multiply(link);
  const elbowLocal = new Quaternion().setFromUnitVectors(rig.restDir[`elbow${name}`]!, foreDir.clone().applyQuaternion(mid.invert()));
  for (const [i, bone, local] of [[arm, armBone, armLocal], [elbow, elbowBone, elbowLocal]] as const) { touch(i, bone); bone.quaternion.slerp(local, weight); }
}
