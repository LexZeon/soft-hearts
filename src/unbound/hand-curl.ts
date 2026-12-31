/**
 * Her fingers as a hand of hers does something else than the motion had it do (I-312, 2026-12-27): it hangs beside her, holds her other arm, is a small fist.
 * The motion's fingers are those of two hands together; on a hand by itself they stand apart, stiff as a comb. How each joint closes is read from her own hand
 * as it was built (its knuckles in a row: which way her palm is), so any model with fingers; one without them keeps what it has.
 */
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { figureBone } from './model/figure-bones';

// 用户可能怎么说：她垂着的手指头张得硬邦邦的／拳头握得太紧
// 怎么调：每行是一根手指从根到尖三节各弯多少（弧度）；rest 是自然垂着，hold 是抓着胳膊，fist 是闷闷攥着
export const HAND_CURL = Object.freeze({ rest: [0.3, 0.4, 0.25], hold: [0.35, 0.5, 0.35], fist: [0.95, 1.2, 0.7] });
export type HandShape = keyof typeof HAND_CURL;

interface Joint { bone: Bone; /** Its turn as built, and what it closes about (its own frame). */ rest: Quaternion; axis: Vector3; at: 0 | 1 | 2 }

export class HandCurl {
  private readonly goal = new Quaternion(); private readonly q = new Quaternion(); private readonly r = new Quaternion();
  private constructor(private readonly hands: readonly (readonly Joint[])[]) {}

  static of(mesh: SkinnedMesh): HandCurl {
    const { bones, boneInverses } = mesh.skeleton, built = (bone: Bone) => { const i = bones.indexOf(bone); return !boneInverses?.[i] ? null : new Matrix4().copy(boneInverses[i]).invert(); };
    const place = (m: Matrix4) => new Vector3().setFromMatrixPosition(m), turn = (m: Matrix4) => new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m));
    return new HandCurl((['左', '右'] as const).map((side, i) => { // ui-zh-ok: MMD bone names inside the model file, not interface text
      const joints: Joint[] = [], wrist = figureBone(mesh, [`${side}手首`]) as Bone | null; // ui-zh-ok: MMD bone names inside the model file, not interface text
      const fingers = ['人', '中', '薬', '小'].map(name => (['１1', '２2', '３3'] as const).map(n => figureBone(mesh, [`${side}${name}指${n[0]}`, `${side}${name}指${n[1]}`]) as Bone | null)); // ui-zh-ok: MMD bone names inside the model file, not interface text
      const hand = wrist && built(wrist), first = fingers[0][0], last = fingers[3][0], a = first && built(first), b = last && built(last);
      if (!hand || !a || !b || first === last) return joints;
      // The back of her hand, by her knuckles from the first to the last seen from her wrist (joined-hands.ts take() reads it the same way).
      const back = place(b).sub(place(a)).cross(place(a).add(place(b)).multiplyScalar(0.5).sub(place(hand))).multiplyScalar(i ? 1 : -1); if (!(back.lengthSq() > 1e-12)) return joints;
      for (const finger of fingers) {
        if (finger.some((bone, k) => !bone || (k > 0 && bone.parent !== finger[k - 1]))) continue; // numbered another way, or something between: as the motion has it
        const at = finger.map(bone => built(bone!)); if (at.some(m => !m)) continue;
        finger.forEach((bone, k) => {
          const up = bone!.parent ? built(bone!.parent as Bone) : null, along = place(at[Math.min(k + 1, 2)]!).sub(place(at[Math.min(k, 1)]!)); if (!up) return;
          const own = turn(at[k]!), axis = back.clone().cross(along); if (!(axis.lengthSq() > 1e-12)) return;
          joints.push({ bone: bone!, rest: turn(up).invert().multiply(own), axis: axis.normalize().applyQuaternion(own.clone().invert()), at: k as 0 | 1 | 2 });
        });
      }
      return joints;
    }));
  }
  /** Joints it closes, of each hand (tests). */
  get count(): readonly number[] { return this.hands.map(h => h.length); }

  /** Hand `i` (0 her left) goes `amount` of the way to that shape, from the one its bones have now. */
  apply(i: 0 | 1, shape: HandShape, amount: number, rotate: (bone: Bone, rotation: Quaternion) => void): void {
    if (!(amount > 1e-5)) return;
    for (const { bone, rest, axis, at } of this.hands[i]) {
      this.q.copy(bone.quaternion).normalize(); this.goal.copy(rest).multiply(this.r.setFromAxisAngle(axis, HAND_CURL[shape][at]));
      rotate(bone, this.r.copy(this.q).invert().multiply(this.q.slerp(this.goal, Math.min(1, amount))));
    }
  }
}
