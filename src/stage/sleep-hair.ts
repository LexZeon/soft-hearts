/**
 * How the hair of an MMD model hangs while she sleeps (docs/claude/2026-12-29-springs-for-mmd.md, 「自带物理的模型也不再甩头发」).
 *
 * Her hair's swing is off as shipped, and a head lying on a desk had its hair standing out behind it as if in the wind (I-308, round 6). It was
 * hung by a sum over how her head lies this frame alone; but a pillow has an edge and a lock has two ways round her skull, so the sum has steps in
 * it, and a lock went over them in one frame, 84 to 112 degrees. So it hangs from the springs that hang a VRM's hair as she lies (vrm-spring/),
 * the way they hang it on a model that came without physics (mmd-spring/): once she goes down it comes loose within a second, is held by her
 * head, her arms, the desk and the pillow, and is one piece with her head again after she is up.
 *
 * Only her hair, and only while she lies. A model whose guessed springs are on has them do it. The file's own hair physics, switched on, swings on
 * top of this: it runs later in the frame and starts from the pose it finds.
 */
import type { Bone, SkinnedMesh } from 'three';
import { softModelOf } from './deform/models';
import { hangsItself, MmdSprings } from './mmd-spring';
import type { SleepRig } from './sleep-postures';
import { hairSurfaces } from './vrm-spring/hair-rest';

export class SleepersHair {
  /** Undefined until her first sleepy frame, still standing: it takes some 20 ms, and her cloth's reading took the frame before. */
  private springs: MmdSprings | null | undefined;
  private readonly mesh: SkinnedMesh;
  constructor(rig: SleepRig) { this.mesh = rig.mesh; }
  /** Some of it still hangs: it is on its way back to one piece with her head. */
  get hangs(): boolean { return !!this.springs?.running; }
  /** After her body is posed; `remember` hears each bone first. */
  frame(dt: number, remember: (bone: Bone) => void): void {
    if (hangsItself(this.mesh).size) return;
    const springs = this.springs === undefined ? this.springs = this.read() : this.springs;
    if (!springs || (!springs.running && !hairSurfaces(this.mesh).length)) return;
    for (const chain of springs.rig.chains) for (const joint of chain.joints) remember(joint.bone);
    springs.frame(dt);
  }
  private read(): MmdSprings | null {
    if (softModelOf(this.mesh)) return null; // a VRM's own springs do it
    try { return MmdSprings.hairOf(this.mesh); } catch { return null; } // a model that cannot be read keeps its hair as it is
  }
  dispose(): void { this.springs?.dispose(); this.springs = null; }
}
