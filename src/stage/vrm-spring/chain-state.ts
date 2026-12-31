/** What the springs keep of each chain and collider from one step to the next, and what of it is reckoned once, at rest (vrm-springs.ts). */
import { Quaternion, Vector3 } from 'three';
import { sheetAt } from './hair-flat';
import { growthOf, longGives, type Growth } from './hair-rest';
import type { RigChain, RigCollider, RigJoint, SpringRig } from './spring-rig';

export interface JointState {
  readonly rig: RigJoint;
  readonly tail: Vector3;
  readonly velocity: Vector3;
  /** Last substep's head and animated rotation (for the strength's ride-along share). */
  readonly headOld: Vector3;
  readonly animOld: Quaternion;
  /** The solved local rotation (written, blended by the fade). */
  readonly solvedLocal: Quaternion;
  /** The same one step before. */
  readonly solvedOld: Quaternion;
  /** Where the tail was when this step began. */
  readonly before: Vector3;
  /** Its bone's world turn after the last step. */
  readonly turned: Quaternion;
  /** 0..1, eased: its tail lies on top of something (hair-lies.ts). */
  laid: number;
  /** 0..1, eased: it has come to rest (hair-lies.ts). */
  rested: number;
  /** How fast it turned about its own length in the last step (rad/s). */
  rolls: number;
}
export interface ChainState {
  readonly rig: RigChain;
  readonly joints: JointState[];
  readonly headPrev: Vector3;
  readonly headNow: Vector3;
  readonly parentPrev: Quaternion;
  readonly parentNow: Quaternion;
  /** The same at its last step. */
  readonly parentAt: Quaternion;
  /** What it hangs from, its speed last frame (world units/s; SpringManner.most). */
  readonly speed: Vector3;
  /** Its root parent's world turn at rest, undone (to read how far it has tipped since). */
  readonly restInverse: Quaternion;
  /** Hair that falls: which way it stands off her head (root parent's space), and per joint its width (the joint's own space) (hair-flat.ts). */
  readonly sheet: { readonly out: Vector3; readonly sides: readonly Vector3[] } | null;
  /** A guessed lock: where on her head it grows (hair-rest.ts slumpOf). */
  readonly growth: Growth | null;
  valid: boolean;
  asleep: boolean;
  still: number;
  /** A guessed string's steps are all as long (any hair's while she lies), or where it rests moves with their length and it trembles: the time of its frames not stepped yet (s), and how fast it was (`simulate`). */
  left: number;
  fastest: number;
  /** Its bones hold something other than their rest rotation. */
  written: boolean;
}
export interface ColliderState { readonly rig: RigCollider; readonly aPrev: Vector3; readonly aNow: Vector3; readonly bPrev: Vector3; readonly bNow: Vector3; moved: boolean; valid: boolean }

export const sheetOf = (chain: RigChain, unit: number): ChainState['sheet'] => {
  if (!chain.falls) return null;
  const { bone } = chain.joints[0], head = chain.rootParent.getWorldPosition(new Vector3()), at = sheetAt(bone.getWorldPosition(new Vector3()), head, 0.02 * unit * chain.rootParent.getWorldScale(new Vector3()).x, chain.rootParent.getWorldQuaternion(new Quaternion()).invert());
  const side = at?.side.clone(); return at && side ? { out: at.out, sides: chain.joints.map(joint => side.applyQuaternion(joint.restLocal.clone().invert()).clone()) } : null;
};
/** The middle of her head is its measured ball's (hair-colliders.ts), or where a file has its own there, the largest of those. */
export const growthOn = (chain: RigChain, { colliders, unit }: SpringRig): Growth | null => {
  const on = chain.falls && chain.fromHead ? chain.colliderIndices.map(i => colliders[i]) : [], at = on.find(ball => ball.head) ?? (chain.manner ? undefined : on.filter(ball => ball.bone === chain.rootParent).sort((a, b) => b.radiusM - a.radiusM)[0]);
  const gives = chain.manner ? 1 : longGives(chain.joints.reduce((sum, joint) => sum + joint.length, 0)); if (!(gives > 0)) return null;
  return at ? growthOf(chain.joints[0].bone.getWorldPosition(new Vector3()), at.offset.clone().applyMatrix4(at.bone.matrixWorld), chain.rootParent.getWorldQuaternion(new Quaternion()).invert(), gives, unit * chain.rootParent.getWorldScale(new Vector3()).x) : null;
};
