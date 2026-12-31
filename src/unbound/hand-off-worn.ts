/**
 * A hand her mood lets hang beside her lies on what she wears, not in it (I-314): over a wide skirt the shut hand was gone in it. The whole arm swings out from the
 * shoulder by what is missing, from where her hips are as drawn (a hip put out, a lean of her chest), before the arm's own springs. Any model with two legs.
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { besideAt, wornBeside, type Beside } from '../stage';
import { restPosition } from './arm-reach-head';
import type { HandGoal } from './arm-reach-math';
import { figureBone } from './model/figure-bones';

export const OFF_WORN = Object.freeze({
  // 用户可能怎么说：她垂着的手陷进裙子里了 / 手离裙子太远，像端着
  // 怎么调：hand 是手自己的厚度（占大腿长），soft 是多早开始慢慢让开，most 是胳膊最多往外张多少（弧度）
  hand: 0.1, soft: 0.06, most: 0.75, /** Past the palm, an open hand's fingers reach down this far, a shut one's not (thigh lengths). */ fingers: 0.2, /** This far past her middle (of her side) it is left alone, from this far out it is all hers. */ across: 0.1, aside: 0.45,
});
const outward = (x: number, k: number) => x <= -k ? 0 : x < k ? (x + k) ** 2 / (4 * k) : x;

export class OffWorn {
  private readonly m = new Matrix4(); private readonly chestAt = new Matrix4(); private readonly v = Array.from({ length: 5 }, () => new Vector3());
  private constructor(private readonly beside: Beside, private readonly hips: Bone, private readonly legs: readonly [Bone, Bone], private readonly thigh: number) {}
  static of(mesh: SkinnedMesh): OffWorn | null {
    const beside = wornBeside(mesh), [hips, l, r, knee] = ['下半身', '左足', '右足', '左ひざ'].map(name => figureBone(mesh, [name])); // ui-zh-ok: MMD bone names inside the model file, not interface text
    const thigh = l && knee ? restPosition(mesh, l).distanceTo(restPosition(mesh, knee)) : 0; return beside && hips && l && r && thigh > 1e-6 ? new OffWorn(beside, hips, [l, r], thigh) : null;
  }
  /** `goal` (the chest's frame, from the shoulder) with the arm swung out by what is missing, `share` of it. `s`: 1 her left. */
  swing(goal: HandGoal, s: number, chest: Bone, shoulder: Vector3, share: number): void {
    const K = OFF_WORN, [mid, other, hand, tip, z] = this.v; this.m.copy(this.hips.matrixWorld).invert(); this.chestAt.extractRotation(chest.matrixWorld);
    mid.setFromMatrixPosition(this.legs[0].matrixWorld).applyMatrix4(this.m).add(other.setFromMatrixPosition(this.legs[1].matrixWorld).applyMatrix4(this.m)).multiplyScalar(0.5);
    const long = goal.point.length(), curled = goal.shape ? Math.min(1, goal.shape.fingers[1].reduce((sum, [c]) => sum + c, 0) / 180) : 0; if (!(long > 1e-6)) return;
    z.set(0, 0, 1); let angle = 0;
    const about = (p: Vector3) => p.applyMatrix4(this.chestAt).add(shoulder).applyMatrix4(this.m).sub(mid).divideScalar(this.thigh);
    // One lying across her is another's business: swung out from there it would go through her.
    about(hand.copy(goal.point)); const aside = Math.min(1, Math.max(0, (s * hand.x / (besideAt(this.beside.half, this.beside, hand.y) + K.hand) + K.across) / (K.across + K.aside))), its = share * aside * aside * (3 - 2 * aside); if (its <= 0) return;
    const missing = (p: Vector3) => { about(p); const front = besideAt(this.beside.front, this.beside, p.y) + K.hand, u = Math.min(1, Math.max(0, p.z) / front); return Math.min((besideAt(this.beside.half, this.beside, p.y) + K.hand) * Math.sqrt(1 - u * u) - s * p.x, 2 * (front - p.z)); }; // before her it is out as well
    for (let i = 0; i < 3; i++) { // as the arm goes out the hand comes up, where a skirt is narrower
      hand.copy(goal.point).applyAxisAngle(z, s * angle); tip.copy(goal.finger).applyAxisAngle(z, s * angle).multiplyScalar(K.fingers * (1 - curled) * this.thigh).add(hand);
      angle = Math.min(K.most, Math.max(-0.2, angle + Math.max(missing(hand), missing(tip)) * this.thigh / long));
    }
    angle = outward(angle, K.soft) * its; if (angle > 1e-5) for (const v of [goal.point, goal.finger, goal.normal, goal.pole]) v.applyAxisAngle(z, s * angle);
  }
}
