/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): the hair, skirt, cape, tail and long ribbons of an MMD model that came with no
 * physics move with her, on the VRM's own solver (../vrm-spring/). The chains and how they swing are our guess (find-chains.ts, feel.ts);
 * her body's capsules, the no-jump rules, sleep and the drag push are the solver's as they are.
 *
 * To the figure it is a physics like LocalModelPhysics (restore before anything writes the pose, frame after everything has), so every
 * layer keeps its place: what the animation, a pull or her sleeping body puts on one of these bones is where the spring comes to rest,
 * and what the spring adds is taken off before they write again.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import type { ModelPhysicsSettings, ModelPhysicsSupport } from '../../../shared/stage/model-physics';
import { uiText } from '../../foundation/ui-language';
import type { SpringChain } from '../model-adapter/types';
import { VrmSpringPhysics } from '../vrm-spring/vrm-springs';
import type { RigJoint } from '../vrm-spring/spring-rig';
import { ASLEEP, FEEL, jointFeel, SPRIG_STILL, type Feel } from './feel';
import { findChains, type FoundChain, type PassedOver } from './find-chains';
import { mmdSpringsOn, setGuessedBones, setHangsItself } from './guessed';
import type { SwingKind } from './names';
import { bringsNoPhysics, measuringPieces, readMesh, type MeshReading } from './read-mesh';

interface Layer { readonly joint: RigJoint; readonly base: Quaternion; readonly shown: Quaternion; readonly rest: Quaternion | null; written: boolean }
const STILL = 1e-6;

export class MmdSprings {
  private readonly layers: Layer[];
  private disposed = false;
  /** The bones it turns and all below them: no other layer swings these as well (./guessed.ts). */
  private readonly carriedBones = new Set<Bone>();
  private constructor(readonly mesh: SkinnedMesh, private readonly springs: VrmSpringPhysics, readonly found: readonly FoundChain[], readonly passed: readonly PassedOver[], ikBones: ReadonlySet<Bone>, private readonly whole: boolean) {
    this.layers = springs.rig.chains.flatMap(chain => chain.joints.map(joint => ({ joint, base: joint.bone.quaternion.clone(), shown: joint.bone.quaternion.clone(),
      rest: ikBones.has(joint.bone) ? joint.restLocal.clone() : null, written: false })));
    for (const { joint } of this.layers) joint.bone.traverse(node => { if ((node as Bone).isBone) this.carriedBones.add(node as Bone); });
    if (whole) setHangsItself(mesh, this.carriedBones);
  }

  /** The springs of an MMD model that brings no physics, or null: it brings its own, or nothing on it is surely loose. */
  static of(mesh: SkinnedMesh): MmdSprings | null {
    return bringsNoPhysics(mesh) ? MmdSprings.build(mesh, () => true) : null;
  }
  /** Her hair alone, whatever physics the model brings: for as long as she lies (../sleep-hair.ts); it is never switched on. */
  static hairOf(mesh: SkinnedMesh): MmdSprings | null { return MmdSprings.build(mesh, chain => chain.kind === 'hair', false); }

  private static build(mesh: SkinnedMesh, wanted: (chain: FoundChain) => boolean, whole = true): MmdSprings | null {
    return inBindPose(mesh, () => {
      const reading = readMesh(mesh), { chains: all, passed } = findChains(reading.bones, reading.unit), chains = all.filter(wanted);
      if (!chains.length) return null;
      const pieces = measuringPieces(mesh, reading, new Set(chains.flatMap(chain => chain.joints)));
      try {
        const springs = VrmSpringPhysics.of({ object: mesh, meshes: pieces.meshes, bone: slot => reading.slots.get(slot),
          physics: { kind: 'vrm-spring', colliders: 0, chains: chains.map(chain => describe(chain, reading, whole ? FEEL[chain.kind] : ASLEEP)) } }, { unit: reading.unit });
        if (!springs) return null;
        springs.surfaceOwner = mesh; // the desk and the pillow hold her hair (../vrm-spring/hair-rest.ts)
        return new MmdSprings(mesh, springs, chains, passed, new Set(chains.filter(chain => chain.ik).flatMap(chain => chain.joints.map(i => reading.bones[i].bone))), whole);
      } finally { pieces.dispose(); }
    });
  }

  configure(settings: ModelPhysicsSettings): void {
    this.springs.configure(settings);
    const on = settings.hair.enabled && settings.hair.strength > 0;
    if (on !== this.told) { this.told = on; setGuessedBones(this.mesh, on ? this.carriedBones : null); }
  }
  private told = false;
  get running(): boolean { return this.springs.running; }
  get lastMs(): number { return this.springs.lastMs; }
  get rig() { return this.springs.rig; }
  bones(): readonly Bone[] { return this.springs.bones(); }
  setPush(x: number, y: number, z: number): void { this.springs.setPush(x, y, z); }
  carried(...by: Parameters<VrmSpringPhysics['carried']>): void { this.springs.carried(...by); }
  setVisible(visible: boolean): void { if (!visible) this.restore(); this.springs.setVisible(visible); }
  support(): ModelPhysicsSupport {
    const { hair, chest } = this.springs.support();
    return { hair, chest: { ...chest, reason: uiText('模型没带物理，胸部不猜') } };
  }
  /** How many strings of each kind it moves (the check-up says so). */
  counts(): Partial<Record<SwingKind, number>> { const out: Partial<Record<SwingKind, number>> = {}; for (const { kind } of this.found) out[kind] = (out[kind] ?? 0) + 1; return out; }

  /** Before anything writes the pose: what the springs added comes off (a bone somebody has written since keeps what they wrote). */
  restore(): void {
    for (const layer of this.layers) {
      if (layer.written && layer.joint.bone.quaternion.equals(layer.shown)) layer.joint.bone.quaternion.copy(layer.base);
      layer.written = false;
    }
  }

  /** After everything has written the pose. */
  frame(delta: number): void {
    if (this.disposed || !(delta >= 0)) return;
    this.restore();
    for (const { joint, base, shown, rest } of this.layers) {
      const now = joint.bone.quaternion, from = rest ?? now;
      if (joint.restLocal.angleTo(from) > STILL) this.springs.wake(joint.bone); // somebody holds it another way now: it comes to rest there
      base.copy(now); joint.restLocal.copy(from);
      now.copy(shown); // the solver reads where it was left
    }
    this.springs.frame(delta);
    const held = this.springs.holding; // false: switched off and eased back, or not begun
    for (const layer of this.layers) {
      if (held) { layer.shown.copy(layer.joint.bone.quaternion); layer.written = true; }
      else { layer.joint.bone.quaternion.copy(layer.base); layer.shown.copy(layer.joint.restLocal); }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    if (this.whole) { setGuessedBones(this.mesh, null); setHangsItself(this.mesh, null); } this.restore(); this.disposed = true; const bases = this.layers.map(layer => layer.joint.bone.quaternion.clone()); this.springs.dispose();
    this.layers.forEach((layer, i) => layer.joint.bone.quaternion.copy(bases[i])); this.mesh.updateMatrixWorld(true);
  }
}

/** The guessed springs for a model being put on the stage: null while the feature is off, when it brings its own physics, or when it cannot be read. */
export function guessSprings(mesh: SkinnedMesh): MmdSprings | null {
  if (!mmdSpringsOn()) return null;
  try { return MmdSprings.of(mesh); } catch { return null; } // she stands as before
}

function describe(chain: FoundChain, { bones, unit, slots }: MeshReading, asked: Feel): SpringChain {
  const root = bones[chain.joints[0]].rest, first = chain.joints.length > 1 ? bones[chain.joints[1]].rest : chain.tip, sprig = chain.kind === 'hair' && first.y - root.y > 0.3 * first.distanceTo(root);
  const feel: Feel = sprig ? { ...asked, still: Math.max(SPRIG_STILL, asked.still), manner: { ...asked.manner, sprig } } : asked;
  const joints = chain.joints.map((i, k) => {
    const next = chain.joints[k + 1], end = next === undefined ? chain.tip : bones[next].rest, to = end.clone().sub(bones[i].rest);
    return { bone: bones[i].bone, hitRadius: feel.radiusM, gravityPower: 0, gravityDir: [0, 0, 0] as const,
      ...jointFeel(feel, to.length() / unit, chain.lengthM, chain.drop > 0.3, k), tail: to.toArray() as [number, number, number] };
  });
  // Hair and capes lie on her head and back, everything that comes down past her hips meets her legs.
  const hips = slots.get('legLeft') ?? slots.get('legRight') ?? slots.get('lowerBody'), hipY = hips ? bones.find(bone => bone.bone === hips)!.rest.y : -Infinity;
  return { name: chain.name, joints, colliderGroups: [], leafTail: true, manner: feel.manner, against: { legs: chain.tip.y < hipY + 0.05 * unit, torso: chain.kind === 'hair' || chain.kind === 'cape' || chain.kind === 'ribbon' } };
}

/** `run` with her in her bind pose (what the file describes), then back exactly as she was. */
function inBindPose<T>(mesh: SkinnedMesh, run: () => T): T {
  const saved = mesh.skeleton.bones.map(bone => ({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(), scale: bone.scale.clone() }));
  const at = { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone(), parent: mesh.parent };
  try {
    mesh.parent = null; mesh.position.set(0, 0, 0); mesh.quaternion.identity(); mesh.scale.set(1, 1, 1);
    mesh.updateMatrixWorld(true); mesh.skeleton.pose(); mesh.updateMatrixWorld(true);
    return run();
  } finally {
    mesh.parent = at.parent; mesh.position.copy(at.position); mesh.quaternion.copy(at.quaternion); mesh.scale.copy(at.scale);
    for (const { bone, position, quaternion, scale } of saved) { bone.position.copy(position); bone.quaternion.copy(quaternion); bone.scale.copy(scale); }
    mesh.updateMatrixWorld(true);
  }
}
export const swingPoint = (joint: RigJoint, unit: number, out = new Vector3()): Vector3 => out.copy(joint.axis).multiplyScalar(joint.length * unit).applyMatrix4(joint.bone.matrixWorld);
