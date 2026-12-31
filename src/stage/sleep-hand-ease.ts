/**
 * Her hands take hold and let go over a moment (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md). What a hand lies on is read
 * anew every frame (sleep-hand-rest.ts, sleep-hand-on-lap.ts), and as it leaves her knee or comes to the floor the answer goes from "along the cloth"
 * to "nothing here" within three or four frames: her fingers flicked. Whatever those have turned, each bone goes there and comes back round, the
 * same in seconds at any frame rate. A hand that lies still is exactly where it was put.
 */
import { Quaternion, type Bone } from 'three';

/** Two of these after one another (s). */
const EASE = 0.07;
interface Kept { bone: Bone; before: Quaternion; a: Quaternion; b: Quaternion }

/** One number, the same way (its first: as it is). */
export class Eased {
  private a: number | null = null;
  private b = 0;
  constructor(private readonly seconds: number) {}
  to(value: number, dt: number): number { if (this.a === null) return this.a = this.b = value; const by = 1 - Math.exp(-Math.max(0, dt) / this.seconds); this.a += (value - this.a) * by; return this.b += (this.a - this.b) * by; }
  drop(): void { this.a = null; }
}

export class HandsEase {
  private readonly kept: Kept[];
  private known = false;
  constructor(bones: readonly Bone[]) { this.kept = bones.map(bone => ({ bone, before: new Quaternion(), a: new Quaternion(), b: new Quaternion() })); }
  /** Before anything lays her hands. */
  begin(): void { for (const k of this.kept) k.before.copy(k.bone.quaternion); }
  /** After it: what it turned, eased. The first time as it is (she is only just shown). */
  end(dt: number, touch: (bone: Bone) => void): void {
    const by = this.known ? 1 - Math.exp(-Math.max(0, dt) / EASE) : 1, to = new Quaternion(); this.known = true;
    for (const k of this.kept) {
      to.copy(k.before).invert().multiply(k.bone.quaternion); k.a.slerp(to, by); k.b.slerp(k.a, by);
      if (Math.abs(k.b.w) > 1 - 1e-12 && Math.abs(to.w) > 1 - 1e-12) continue;
      const now = k.before.clone().multiply(k.b).normalize(); k.bone.quaternion.copy(k.before); touch(k.bone); k.bone.quaternion.copy(now); k.bone.updateWorldMatrix(false, true);
    }
  }
}
