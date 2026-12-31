/**
 * A hand that hangs beside her keeps off her thighs (I-312, 2026-12-27): as she leaned over to you it sank into the leg she stands on, and its sleeve ended in
 * nothing. Where her thighs are is read from her bones as last drawn (her legs are solved after her arms), in the frame both her arms hang from; how thick they
 * are from her own shape (src/stage/worn.ts), a person's when nothing was measured. Any model with two legs; none, and nothing is asked.
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { figureBone } from './model/figure-bones';

export const OFF_LEG = Object.freeze({
  // 用户可能怎么说：她垂着的那只手陷进腿里了 / 那只手离身子太远
  // 怎么调：usual 是没量到时大腿有多粗（占大腿长），hand 是手自己的厚度，over 是越靠外越不用让的那一段，soft 是多早开始慢慢让
  usual: 0.2, least: 0.14, most: 0.34, hand: 0.11, over: 1.5, soft: 0.06,
});
/** x where it is positive, starting with no kink over `k`. */
const outward = (x: number, k: number) => x <= -k ? 0 : x < k ? (x + k) ** 2 / (4 * k) : x;

export class OffLegs {
  private readonly m = new Matrix4();
  private readonly v = Array.from({ length: 7 }, () => new Vector3());
  private constructor(private readonly root: Bone, private readonly legs: readonly (readonly [Bone, Bone])[]) {}
  static of(mesh: SkinnedMesh, root: Bone): OffLegs | null {
    const legs: [Bone, Bone][] = [];
    for (const side of ['左', '右']) { const hip = figureBone(mesh, [`${side}足`]), knee = figureBone(mesh, [`${side}ひざ`]); if (hip && knee && hip !== knee) legs.push([hip, knee]); } // ui-zh-ok: MMD bone names inside the model file, not interface text
    return legs.length ? new OffLegs(root, legs) : null;
  }
  /** How far these points (her wrist, knuckles, finger tips; the arms' frame) have to go along `away` (level, out from her) to lie on her thighs, not in them. `thick`: her thigh about its bone, over its length; 0: not measured. */
  push(points: readonly Vector3[], away: Vector3, thick: number): number {
    const K = OFF_LEG, [hip, line, front, aside, off] = this.v; let sum = 0;
    this.m.copy(this.root.matrixWorld).invert();
    for (const [a, b] of this.legs) {
      hip.setFromMatrixPosition(a.matrixWorld).applyMatrix4(this.m); line.setFromMatrixPosition(b.matrixWorld).applyMatrix4(this.m).sub(hip); const long = line.length(); if (!(long > 1e-6)) continue;
      line.divideScalar(long); front.copy(away).addScaledVector(line, -away.dot(line)); if (!(front.lengthSq() > 0.04)) continue; front.normalize(); aside.crossVectors(line, front);
      const r = (Math.min(K.most, Math.max(K.least, thick > 0 ? thick : K.usual)) + K.hand) * long;
      for (const point of points) {
        off.subVectors(point, hip); const t = off.dot(line) / long; if (t < -0.2 || t > 1.3) continue;
        const u = off.dot(aside) / (r * K.over), need = u * u < 1 ? r * (1 - u * u) * Math.min(1, (t + 0.2) / 0.2, (1.3 - t) / 0.3) - off.dot(front) : -r;
        sum += outward(need, K.soft * long) ** 8;
      }
    }
    return sum ** (1 / 8);
  }
}
