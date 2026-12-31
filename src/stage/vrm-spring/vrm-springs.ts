/**
 * I-152 step 3 (docs/claude/2026-11-21-vrm-physics.md): a natively loaded VRM's hair and clothes move with her, from the model's own
 * spring-bone data. Our own solver: the VRM spec and other implementations were read for ideas only (ACKNOWLEDGEMENTS.md), no code
 * copied, no dependency.
 *
 * The spec's step, per joint: the tail keeps what is left of its last motion after drag, is pushed along the bone's animated direction
 * by stiffness and along gravityDir by gravityPower, is kept at the bone's length, kept out of colliders, and the bone turns to point at
 * it. Its numbers mean what they do at 60 steps a second (how authors tune them in UniVRM). Here they become a drag rate and two
 * accelerations, so any step size gives the same motion (exactly the spec's at 1/60 s), and every rendered frame runs fixed substeps
 * (quality: 1/60, 1/120, 1/240 s at most). Within a frame each substep sees her body (each chain's root and the colliders) part of the
 * way from last frame's pose to this one's, so 30 fps swings like 60.
 *
 * R29 rules (never jump, never freeze):
 *  - she is placed somewhere else (a jump of more than TELEPORT_M or a turn of more than 60° in one frame), or a frame comes after a gap
 *    (hidden, a stall): the chain is carried rigidly with its root, keeping its shape, so nothing whips across the screen; a gap also
 *    drops the motion it had;
 *  - a tail never spins round its head faster than MAX_SPIN (a safety bound: no explosion, whatever the input);
 *  - switched off, the chain eases back to its rest pose over FADE_SECONDS (and eases in when switched on), never a snap;
 *  - a chain that has been still for SLEEP_AFTER sleeps (no work) and wakes as soon as its root or a collider moves, from the pose shown.
 *
 * Switches (the companion's physics settings, shared/stage/model-physics.ts): hair (every chain that is not the bust: hair, coat,
 * skirt, ribbons) and chest (chains named for the bust), each with its strength, and the quality. Strength is how much she swings: the
 * share of her own motion the tails lag behind (1: the file's physics exactly; 0: they ride along rigidly); gravity, stiffness and
 * colliders always hold, so a weaker swing never puts the coat inside her legs.
 *
 * Order: after the pose transfer has written her bones (StandardBody.present); `frame(dt)` writes only the spring joints' own local
 * rotations and refreshes their world matrices.
 */
import { Quaternion, Vector3, type Bone, type Object3D } from 'three';
import { normalizeModelPhysicsSettings, type ModelPhysicsSettings, type ModelPhysicsSupport, type PhysicsQuality } from '../../../shared/stage/model-physics';
import type { LoadedModel } from '../model-adapter/types';
import { uiText } from '../../foundation/ui-language';
import { growthOn, sheetOf, type ChainState, type ColliderState, type JointState } from './chain-state';
import { layFlat, turnedNoFaster } from './hair-flat';
import { lies, REST_SPIN, LIE_SPIN, LIE_TWIST, LIE_TWIST_S } from './hair-lies';
import { clothLaid, bendOver, fallShare, hairBows, HairLying, hairSurfaces, hairSwung, liftOnto, GUESSED_LYING_SWING, LYING_SWING, LYING_THICK_M, SKULL_ROOM_M, SKULL_ROOM_SWUNG_M, SKULL_SINK_M, SLUMP, slumpOf, standsOver, tipShare, type HairSurface } from './hair-rest';
import { buildSpringRig, nearestOnSegment, type RigChain, type RigJoint, type SpringPart, type SpringRig, type SpringRigOptions } from './spring-rig';

/** The spec's numbers mean what they do at this step. */
export const REFERENCE_STEP = 1 / 60;
export const MAX_SUBSTEP: Readonly<Record<PhysicsQuality, number>> = Object.freeze({ low: 1 / 60, standard: 1 / 120, high: 1 / 240 });
/** A frame longer than this is a gap: the chain is carried with her and its motion dropped. Frames up to it are simulated in full. */
export const GAP_SECONDS = 0.25;
/** A root moving further than this in one frame (file metres), or turning more than TELEPORT_TURN: she was placed, not moved. */
export const TELEPORT_M = 0.6;
export const TELEPORT_TURN = Math.PI / 3;
/** A tail's spin round its head, at most (rad/s): a bound, far above what her motion asks (a fast turn is about 6). */
export const MAX_SPIN = 25;
export const FADE_SECONDS = 0.4;
/** A starting chain settles this long (in steps, unseen) before it is shown. */
export const WARM_SECONDS = 1.5;
/** The soft layer outside her runtime body colliders (file metres): an incoming hem is braked to her leg's speed within it. */
export const CUSHION_M = 0.04;
/** Her small window dragged: a push of one gravity against each joint's own hold, so a stiff file and a soft one bend alike. */
export const PUSH_SHARE = 0.32;
/** What a push set swinging comes to rest: at least this damping ratio while it lasts and for a while after (s), or a file's loose hem flaps on for seconds. */
export const PUSH_ZETA = 0.34, PUSH_CALM_S = 1.6;
const COLLIDE_PASSES = 4;
/** A guessed chain bent to its `bend` holds 1 + STIFFENS times as hard, at most 1 + STIFFEST (SpringManner). */
const STIFFENS = 3, STIFFEST = 12, MOST_BENT = 1.3, MOST_FOLD = 1.75;
/** The tail turned back to at most `most` (rad) from `from` (a unit direction) round its head. */
function within(tail: Vector3, head: Vector3, from: Vector3, most: number, length: number): void {
  const { v, w } = scratch;
  if (from.angleTo(v.copy(tail).sub(head)) <= most) return;
  w.copy(from).cross(v.normalize());
  if (w.lengthSq() > 1e-12) tail.copy(from).applyAxisAngle(w.normalize(), most).multiplyScalar(length).add(head);
}
/** A tail this far under a top it came down through is put back on it (file metres). */
const SURFACE_DEPTH_M = 0.12;
const DOWN = new Vector3(0, -1, 0);
/** A guessed chain found below what it comes to rest on turns up onto it no faster than this (rad/s). */
const LIFT_SPIN = 5;
/** The same for a guessed lock her own body pushes out as she lies (rad/s); slower, and it stays in her head for a while. */
const SLIP_SPIN = 9;
/** A guessed lock takes the edge of what it lies on as rounded this far in (./hair-rest.ts). */
const ROUND_M = 0.03;
/** Still means: every tail slower than this relative to its head (file metres/s), and nothing that drives it moved. */
const SLEEP_SPEED = 0.003;
const SLEEP_AFTER = 0.6;
const STILL_M = 1e-5;
const STILL_TURN = 1e-5;

const PARTS: readonly SpringPart[] = ['hair', 'chest'];
/** The drag (1/s) a joint lacks for `PUSH_ZETA`: it hangs like a pendulum under its own stiffness and gravity. */
const calming = (rig: RigJoint): number => Math.max(0, 2 * PUSH_ZETA * Math.sqrt((rig.stiffness + rig.gravityPower) / REFERENCE_STEP / Math.max(1e-3, rig.length)) + Math.log(Math.max(1e-6, 1 - rig.drag)) / REFERENCE_STEP);
const scratch = { began: new Vector3(), ridden: new Vector3(), with: new Quaternion(), aim: new Vector3(), hung: new Quaternion(), v: new Vector3(), w: new Vector3(), n: new Vector3(), dir: new Vector3(), rest: new Vector3(), head: new Vector3(), q: new Quaternion(),
  p: new Quaternion(), anim: new Quaternion(), turn: new Quaternion(), solved: new Quaternion(), a: new Vector3(), b: new Vector3(),
  toward: new Vector3(), legSpeed: new Vector3(), out: new Vector3() };

export class VrmSpringPhysics {
  readonly rig: SpringRig;
  private readonly chains: ChainState[];
  private readonly colliders: ColliderState[];
  private settings: ModelPhysicsSettings = normalizeModelPhysicsSettings(undefined);
  private readonly blend: Record<SpringPart, number> = { hair: 0, chest: 0 };
  /** 0..1 (eased): she lies on something, and the hair from her head hangs though the switch for it is off (hair-rest.ts HairLying). */
  private readonly lying = new HairLying();
  private visible = true;
  private resume = false;
  private disposed = false;
  /** Time spent in the last frame (ms) and the substeps it ran (for the numbers). */
  lastMs = 0;
  lastSubsteps = 0;
  /** What her hair may come to rest on this frame (hair-rest.ts), and whether that changed (chains asleep wake). */
  private surfaces: readonly HairSurface[] = [];
  private surfacesMoved = false;
  /** The mesh whose surfaces these are (StandardBody's own). */
  surfaceOwner: object | null = null;

  /** `root`: the model's own object; its world scale times the rig's unit is world units per metre. */
  constructor(private readonly root: Object3D, rig: SpringRig) {
    this.rig = rig;
    this.colliders = rig.colliders.map(collider => ({ rig: collider, aPrev: new Vector3(), aNow: new Vector3(), bPrev: new Vector3(), bNow: new Vector3(), moved: false, valid: false }));
    this.chains = rig.chains.map(chain => ({ rig: chain, valid: false, asleep: false, still: 0, left: 0, fastest: 0, written: false,
      headPrev: new Vector3(), headNow: new Vector3(), parentPrev: new Quaternion(), parentNow: new Quaternion(), parentAt: new Quaternion(), speed: new Vector3(),
      restInverse: chain.rootParent.getWorldQuaternion(new Quaternion()).invert(), sheet: sheetOf(chain, rig.unit), growth: growthOn(chain, rig),
      joints: chain.joints.map(joint => ({ rig: joint, tail: new Vector3(), velocity: new Vector3(), headOld: new Vector3(), animOld: new Quaternion(), solvedLocal: joint.restLocal.clone(), solvedOld: joint.restLocal.clone(), before: new Vector3(), turned: new Quaternion(), laid: 0, rested: 0, rolls: 0 })) }));
  }

  /** The springs of a loaded VRM (null when it has none). Build at rest: the body colliders' reach is measured from the rest pose. */
  static of(model: Pick<LoadedModel, 'physics' | 'bone' | 'object' | 'meshes'>, options: SpringRigOptions = {}): VrmSpringPhysics | null {
    const rig = buildSpringRig(model, options);
    return rig.chains.length ? new VrmSpringPhysics(model.object, rig) : null;
  }

  /** A push on all she carries, in gravities on world axes (shared/behaviors/window-inertia/); zero: every step is as before. */
  setPush(x: number, y: number, z: number): void { if ([x, y, z].every(Number.isFinite)) this.push.set(x, y, z).clampLength(0, 2); }
  private readonly push = new Vector3();
  /** 1 while pushed, fading to 0 after: how much of `PUSH_ZETA` is asked. */
  private calm = 0;
  /**
   * Her body carried along since the last frame by the same drag (world units; `low` at her hips' height, `high` at her head's): what she
   * swings by is only the push then, not the way her root was moved, or her hair would fly the wrong way (ahead of a yank instead of behind it).
   */
  carried(low: Readonly<Vector3>, lowY: number, high: Readonly<Vector3>, highY: number): void {
    if ([...low.toArray(), ...high.toArray(), lowY, highY].every(Number.isFinite)) this.taken = { low: low.clone(), lowY, high: high.clone(), highY };
  }
  private taken: { low: Vector3; lowY: number; high: Vector3; highY: number } | null = null;
  private takeAlong(chain: ChainState): void {
    const t = this.taken; if (!t || !chain.valid) return;
    const by = new Vector3().lerpVectors(t.low, t.high, Math.min(1, Math.max(0, (chain.headNow.y - t.lowY) / Math.max(1e-6, t.highY - t.lowY))));
    chain.headPrev.add(by); for (const joint of chain.joints) { joint.tail.add(by); joint.headOld.add(by); }
  }

  configure(settings: ModelPhysicsSettings): void { if (!this.disposed) this.settings = normalizeModelPhysicsSettings(settings, this.settings); }
  get currentSettings(): ModelPhysicsSettings { return structuredClone(this.settings); }

  /** What the control window's physics form shows for this model. */
  support(): ModelPhysicsSupport {
    const part = (name: SpringPart) => {
      const chains = this.rig.chains.filter(chain => chain.part === name), bones = chains.reduce((sum, chain) => sum + chain.joints.length, 0);
      const bodies = new Set(chains.flatMap(chain => chain.colliderIndices)).size;
      return { supported: bones > 0, bones, bodies, reason: bones > 0 ? null : name === 'hair' ? uiText('这个 VRM 没有头发或衣服的弹簧骨') : uiText('这个 VRM 没有胸部的弹簧骨') };
    };
    return { hair: part('hair'), chest: part('chest') };
  }

  private requested(part: SpringPart): boolean { const s = this.settings[part]; return s.enabled && s.strength > 0; }
  /** Some chain is switched on or still easing back. */
  get running(): boolean {
    return !this.disposed && (this.lying.share > 0 || PARTS.some(part => (this.blend[part] > 0 || this.requested(part)) && this.rig.chains.some(chain => chain.part === part)));
  }
  /** Every chain asleep (nothing to compute) or nothing running. */
  get sleeping(): boolean { return !this.running || this.chains.every(chain => chain.asleep || this.shown(chain) <= 0); }
  /** How much of a chain's own swing is shown: its part's switch, or, her hair, that she lies on something; a guessed skirt no more than it is not laid. */
  private shown(chain: ChainState): number { const on = this.blend[chain.rig.part]; return chain.rig.fromHead ? Math.max(on, this.lying.share) : chain.rig.manner ? on * (1 - clothLaid(this.surfaceOwner)) : on; }

  /** How freely a part swings: as set; switched off, what hair keeps while she lies (LYING_SWING), reached with the fade and not at once. */
  private swing({ part, manner }: RigChain): number { const { strength } = this.settings[part], least = manner ? GUESSED_LYING_SWING : LYING_SWING; return this.requested(part) ? strength : least + (strength - least) * this.blend[part]; }

  /** The bones it moves now (switched-on parts), for the frame pace (hair still swinging keeps the full pace). */
  bones(): readonly Bone[] {
    const key = `${this.requested('hair')}|${this.requested('chest')}`;
    if (this.bonesOf?.key !== key) this.bonesOf = { key, bones: this.chains.filter(chain => this.requested(chain.rig.part)).flatMap(chain => chain.joints.map(joint => joint.rig.bone)) };
    return this.bonesOf.bones;
  }
  private bonesOf: { key: string; bones: readonly Bone[] } | null = null;

  /** This bone comes to rest elsewhere now (its rest was written: ../mmd-spring/): its chain, if asleep, goes on from the pose shown. */
  wake(bone: Bone): void { for (const chain of this.chains) if (chain.asleep && chain.rig.joints.some(joint => joint.bone === bone)) { chain.asleep = false; this.woken.add(chain); } }
  private readonly rootSpeed = new Vector3();
  private readonly woken = new Set<ChainState>();
  /** Some bone holds something of the springs' (false: all switched off and eased back). */
  get holding(): boolean { return this.chains.some(chain => chain.written); }

  /** Nothing is drawn: no work; the next frame after showing again is a gap (carried, motion dropped). */
  setVisible(visible: boolean): void {
    if (this.disposed || visible === this.visible) return;
    this.visible = visible;
    if (!visible) this.resume = true;
  }

  /** One frame, after her pose is final. `dt` in seconds (0: no time passes, the shown pose is kept). */
  frame(dt: number): void {
    if (this.disposed || !this.visible || !(dt >= 0)) return;
    const started = performance.now();
    this.lastSubsteps = 0;
    for (const part of PARTS) this.blend[part] = this.requested(part) ? Math.min(1, this.blend[part] + dt / FADE_SECONDS) : Math.max(0, this.blend[part] - dt / FADE_SECONDS);
    this.lying.step(dt, hairSurfaces(this.surfaceOwner).length > 0); this.swung.step(dt, hairSwung(this.surfaceOwner));
    if (!this.chains.some(chain => chain.written || this.shown(chain) > 0)) { this.lastMs = 0; return; }
    this.root.updateWorldMatrix(true, true);
    const scale = (this.root.matrixWorld.getMaxScaleOnAxis() || 1) * this.rig.unit;
    const gap = this.resume || dt > GAP_SECONDS;
    this.resume = false;
    const step = Math.min(dt, GAP_SECONDS), h = MAX_SUBSTEP[this.settings.quality] ?? MAX_SUBSTEP.standard;
    this.readColliders(scale, gap);
    this.calm = this.push.lengthSq() > 0 ? 1 : Math.max(0, this.calm - step / PUSH_CALM_S);
    const surfaces = hairSurfaces(this.surfaceOwner);
    this.surfacesMoved = surfaces !== this.surfaces;
    this.surfaces = surfaces;
    for (const chain of this.chains) {
      const part = chain.rig.part, blend = this.shown(chain);
      if (blend <= 0) { if (chain.written) this.writeRest(chain); continue; }
      this.readRoot(chain); this.takeAlong(chain);
      if (!chain.valid) this.warm(chain, h, scale);
      else if (gap || this.placed(chain, scale)) this.carry(chain, gap);
      const moved = chain.headNow.distanceTo(chain.headPrev) > STILL_M * scale || chain.parentNow.angleTo(chain.parentPrev) > STILL_TURN
        || chain.rig.colliderIndices.some(index => this.colliders[index].moved) || (this.surfacesMoved && chain.rig.fromHead) || this.push.lengthSq() > 0;
      if (chain.asleep && !moved && blend >= 1) { this.endFrame(chain); continue; }
      if (chain.asleep || this.woken.delete(chain)) { chain.asleep = false; this.seed(chain, true, scale); } // woken from the pose shown (the hierarchy carried it)
      if (step > 0 && !gap) {
        const { manner } = chain.rig, even = this.even(chain), count = even ? Math.floor((chain.left + step) / h + 1e-6) : Math.max(1, Math.ceil(step / h - 1e-9));
        if (count > 0) chain.fastest = this.simulate(chain, step, count, this.swing(chain.rig) * (manner?.swing ?? 1), scale, h);
        chain.left = even ? Math.max(0, chain.left + step - count * h) : 0;
        this.lastSubsteps = Math.max(this.lastSubsteps, count);
      } else chain.fastest = 0;
      this.write(chain, blend, chain.left / h);
      chain.still = !moved && chain.fastest < SLEEP_SPEED * scale && blend >= 1 && step > 0 ? chain.still + step : 0;
      if (chain.still >= SLEEP_AFTER) chain.asleep = true;
      this.endFrame(chain);
    }
    this.taken = null;
    this.lastMs = performance.now() - started;
  }

  /** Back to the rest pose at once (a model leaving); the springs do nothing more. */
  dispose(): void {
    if (this.disposed) return;
    for (const chain of this.chains) if (chain.written) this.writeRest(chain);
    this.disposed = true;
  }

  // ---- the frame's inputs -----------------------------------------------------------------------------------------------------
  private readColliders(scale: number, gap: boolean): void {
    for (const collider of this.colliders) {
      const { bone, offset, tail } = collider.rig;
      collider.aPrev.copy(collider.aNow); collider.bPrev.copy(collider.bNow);
      collider.aNow.copy(offset).applyMatrix4(bone.matrixWorld);
      if (tail) collider.bNow.copy(tail).applyMatrix4(bone.matrixWorld);
      const jump = Math.max(collider.aNow.distanceTo(collider.aPrev), tail ? collider.bNow.distanceTo(collider.bPrev) : 0);
      if (!collider.valid || gap || jump > TELEPORT_M * scale) { collider.aPrev.copy(collider.aNow); collider.bPrev.copy(collider.bNow); collider.moved = collider.valid; collider.valid = true; }
      else collider.moved = jump > STILL_M * scale;
    }
  }
  private readRoot(chain: ChainState): void {
    const parent = chain.rig.rootParent;
    parent.matrixWorld.decompose(scratch.a, chain.parentNow, scratch.b); // matrices are current (refreshed at the frame's start, and by each chain written above)
    chain.headNow.copy(chain.rig.joints[0].bone.position).applyMatrix4(parent.matrixWorld);
  }
  private placed(chain: ChainState, scale: number): boolean {
    return chain.headNow.distanceTo(chain.headPrev) > TELEPORT_M * scale || chain.parentNow.angleTo(chain.parentPrev) > TELEPORT_TURN;
  }
  private endFrame(chain: ChainState): void { chain.headPrev.copy(chain.headNow); chain.parentPrev.copy(chain.parentNow); }

  /** Tails where the bones point now: at rest (`shown` false) or as last written (`shown`: woken, the hierarchy carried them); no motion. */
  private seed(chain: ChainState, shown: boolean, scale: number): void {
    const { head, p, anim } = scratch;
    p.copy(chain.parentNow); head.copy(chain.headNow);
    for (const joint of chain.joints) {
      const rig = joint.rig;
      if (!shown) joint.solvedLocal.copy(rig.restLocal);
      anim.copy(p).multiply(shown ? rig.bone.quaternion : rig.restLocal);
      joint.tail.copy(rig.axis).applyQuaternion(anim).multiplyScalar(rig.length * scale).add(head);
      joint.velocity.set(0, 0, 0); joint.headOld.copy(head); joint.animOld.copy(anim); joint.turned.copy(anim);
      if (shown) joint.solvedLocal.copy(rig.bone.quaternion);
      p.copy(anim); head.copy(joint.tail);
    }
    chain.headPrev.copy(chain.headNow); chain.parentPrev.copy(chain.parentNow); chain.parentAt.copy(chain.parentNow); chain.speed.set(0, 0, 0);
    chain.valid = true; chain.still = 0; chain.left = 0;
    for (const joint of chain.joints) joint.solvedOld.copy(joint.solvedLocal);
  }

  /**
   * A chain starting (loaded, switched on): from its rest pose it settles where it hangs (gravity, colliders) in WARM_SECONDS of steps
   * with her held as she is, before anything is shown; what is shown then eases from the rest pose into it (the fade), never a drop.
   */
  private warm(chain: ChainState, h: number, scale: number): void {
    this.seed(chain, false, scale); // its root's last pose is this one: the steps below hold her still
    this.simulate(chain, WARM_SECONDS, Math.ceil(WARM_SECONDS / h - 1e-9), 1, scale, h);
    for (const joint of chain.joints) joint.velocity.set(0, 0, 0);
  }

  /** She was placed (or a gap passed): the chain rides rigidly with its root from last frame's pose to this one's, keeping its shape. */
  private carry(chain: ChainState, dropMotion: boolean): void {
    const turn = scratch.q.copy(chain.parentNow).multiply(scratch.p.copy(chain.parentPrev).invert());
    for (const joint of chain.joints) {
      joint.tail.sub(chain.headPrev).applyQuaternion(turn).add(chain.headNow);
      joint.headOld.sub(chain.headPrev).applyQuaternion(turn).add(chain.headNow);
      joint.animOld.premultiply(turn); joint.turned.premultiply(turn);
      if (dropMotion) joint.velocity.set(0, 0, 0); else joint.velocity.applyQuaternion(turn);
    }
    chain.headPrev.copy(chain.headNow); chain.parentPrev.copy(chain.parentNow); chain.parentAt.copy(chain.parentNow);
    if (dropMotion) chain.speed.set(0, 0, 0); // else the next step takes it for a hard stop (MANNER's `most`)
  }

  // ---- the step -----------------------------------------------------------------------------------------------------------------
  /** How thick a joint is to what it touches: the file's radius; hair of a head that lies down, no thicker than a lock is (LYING_THICK_M). */
  private thick(joint: JointState): number { return joint.rig.hitRadius - Math.max(0, joint.rig.hitRadius - LYING_THICK_M) * this.thin; }
  private thin = 0;
  /** Its steps are all as long: a guessed string's, and any hair of hers while she lies (`left`). */
  private even(chain: ChainState): boolean { return !!chain.rig.manner || (chain.rig.fromHead && this.lying.share > 0); }
  /** How far the lock being stepped lies over her head (slumpOf's share, 0..1). */
  private over = 0;
  /** What her hair keeps off her skull between a joint's ends (SKULL_ROOM_M), eased from one to the other. */
  private get room(): number { return SKULL_ROOM_M + (SKULL_ROOM_SWUNG_M - SKULL_ROOM_M) * this.swung.share; }
  private readonly swung = new HairLying();
  /** `count` substeps over `dt` (a guessed string's of `each`, the first from where the last frame's ended); returns the fastest tail speed relative to its head at the end (file metres/s, for sleeping). */
  private simulate(chain: ChainState, dt: number, count: number, swing: number, scale: number, each: number): number {
    const even = this.even(chain), h = even ? each : dt / count, ride = 1 - Math.min(1, Math.max(0, swing));
    const { head, p, anim, turn, solved, rest, dir, v, n, w, aim, hung } = scratch;
    const pushed = this.push.lengthSq() > 0, share = Math.min(1, Math.max(0, swing)) * (chain.rig.part === 'chest' ? 0.35 : 1);
    const manner = chain.rig.manner;
    if (manner && dt > 0) {
      const now = this.rootSpeed.copy(chain.headNow).sub(chain.headPrev).divideScalar(dt), gained = v.copy(now).sub(chain.speed), over = gained.length() - manner.most * scale * dt;
      if (over > 0) { gained.setLength(over); for (const joint of chain.joints) joint.velocity.add(gained); }
      chain.speed.copy(now);
    }
    let fastest = 0; this.thin = chain.rig.fromHead ? this.lying.share : 0; const spin = MAX_SPIN + (LIE_SPIN - MAX_SPIN) * this.thin;
    for (let k = 1; k <= count; k++) {
      const alpha = even ? Math.min(1, (k * h - chain.left) / dt) : k / count;
      head.lerpVectors(chain.headPrev, chain.headNow, alpha);
      p.slerpQuaternions(chain.parentPrev, chain.parentNow, alpha); scratch.with.copy(p).multiply(chain.parentAt.invert()); chain.parentAt.copy(p);
      const tipped = chain.rig.falls ? tipShare(turn.copy(p).multiply(chain.restInverse), chain.rig.fromHead && hairBows(this.surfaceOwner)) : 0;
      const slump = chain.growth && this.thin * tipped > 0 ? this.thin * slumpOf(chain.growth, p) : 0; this.over = slump / SLUMP;
      const sheet = this.thin * tipped > 0 ? chain.sheet : null; if (sheet) scratch.out.copy(sheet.out).applyQuaternion(p);
      if (manner) hung.copy(p); // her own turn, down the chain as it was drawn
      const stir = dt > 0 ? v.copy(chain.headNow).sub(chain.headPrev).length() / dt / scale : 0; let along = 0; // how far down the chain (file metres)
      for (let j = 0; j < chain.joints.length; j++) {
        const joint = chain.joints[j], rig = joint.rig, length = rig.length * scale;
        const falls = tipped > 0 ? tipped * Math.max(slump > 0 && !manner ? slump * standsOver(chain.growth!, chain.parentNow, chain.headNow, scale, head, joint.tail) : slump, fallShare(along)) : 0;
        along += rig.length;
        anim.copy(p).multiply(rig.restLocal);
        rest.copy(rig.axis).applyQuaternion(anim);
        aim.copy(rest);
        if (manner) { hung.multiply(rig.restLocal); if (j > 0) aim.multiplyScalar(1 - manner.hang).addScaledVector(v.copy(rig.axis).applyQuaternion(hung), manner.hang).normalize(); }
        const down = !manner && this.thin > 0; if (down) { scratch.began.copy(joint.tail).add(head).sub(joint.headOld); scratch.ridden.copy(joint.tail).sub(joint.headOld).applyQuaternion(scratch.with).add(head); }
        if (ride > 0) {
          // The strength's share: this much of the head's own motion carries the tail along rigidly.
          w.copy(joint.tail).sub(joint.headOld).applyQuaternion(turn.copy(anim).multiply(solved.copy(joint.animOld).invert())).add(head);
          joint.tail.lerp(w, ride);
          joint.velocity.lerp(v.copy(joint.velocity).applyQuaternion(turn), ride);
        }
        const before = joint.before.copy(joint.tail);
        // The spec's step as rates: drag per reference step, stiffness and gravity as the speed they add per reference step.
        let hold = 1;
        if (manner) {
          const bent = aim.angleTo(v.copy(joint.tail).sub(joint.headOld)) / manner.bend;
          hold = 1 + Math.min(STIFFEST, STIFFENS * bent * bent);
        }
        const kept = Math.pow(1 - rig.drag, h / REFERENCE_STEP * Math.sqrt(hold)); // held harder, damped as much more: it comes back no springier
        joint.velocity.multiplyScalar(kept);
        if (manner) {
          joint.velocity.addScaledVector(v.copy(head).sub(joint.headOld), (1 - manner.air) * (1 - kept) / h); // damped against what it hangs from, not against the room
          this.cushion(joint, alpha, h, dt, scale, true); // what closes the gap, not the pull it rests under: else where it comes to rest hangs on the length of a step, and it trembles
        }
        // Tipped hair: the authored pull (toward where the head holds it) turns into the same pull straight down.
        const pull = falls > 0 ? v.copy(aim).multiplyScalar(1 - falls).addScaledVector(DOWN, falls) : manner ? v.copy(aim) : aim;
        if (manner && chain.rig.fromHead && this.surfaces.length) bendOver(pull, head, joint.tail, length, this.thick(joint) * scale, this.surfaces, ROUND_M * scale);
        joint.velocity.addScaledVector(pull, hold * rig.stiffness * scale * h / REFERENCE_STEP).addScaledVector(rig.gravityDir, rig.gravityPower * scale * h / REFERENCE_STEP);
        if (this.calm > 0) joint.velocity.multiplyScalar(Math.exp(-this.calm * calming(rig) * h));
        if (pushed) joint.velocity.addScaledVector(this.push, (rig.stiffness + rig.gravityPower) * PUSH_SHARE * share * scale * h / REFERENCE_STEP);
        if (!manner) this.cushion(joint, alpha, h, dt, scale, false);
        joint.tail.addScaledVector(joint.velocity, h);
        keepLength(joint.tail, head, length, rest);
        // A bound on its spin round the head (relative to the head's own motion this substep); the colliders still have the last word.
        v.copy(joint.tail).sub(before).sub(dir.copy(head).sub(joint.headOld));
        const limit = (manner?.spin ?? MAX_SPIN) * length * h, moved = v.length();
        if (moved > limit) { joint.tail.copy(before).add(dir).addScaledVector(v, limit / moved); keepLength(joint.tail, head, length, rest); }
        if (manner) within(joint.tail, head, aim, MOST_BENT, length); // bent no further, whatever shakes her; only her body (below) lifts it more
        if (down) lies(joint, { from: scratch.began, ridden: scratch.ridden, head, rest, length, thick: this.thick(joint) * scale, h, dt, alpha, scale, share: this.thin, spin, most: SURFACE_DEPTH_M, stir, colliders: this.colliders, surfaces: this.surfaces });
        else {
        this.collide(joint, head, length, rest, alpha, dt, scale);
        if (manner && j > 0) within(joint.tail, head, rest, MOST_FOLD, length); // and not even her body folds a lock back onto itself
        if (chain.rig.fromHead && this.surfaces.length) {
          const lifted = liftOnto(joint.tail, head, length, this.thick(joint) * scale, SURFACE_DEPTH_M * scale, this.surfaces, manner ? ROUND_M * scale : 0);
          if (lifted) { this.contactNormal.set(0, 1, 0); this.contactHit.speed = 0; this.contact = this.contactHit; } // at rest on it: no bounce
          if (manner) { // swept in under its edge, or let go from between her head and her arm: it glides there, never in one step
            const most = (lifted ? LIFT_SPIN : SLIP_SPIN) * length * h, from = v.copy(before).add(head).sub(joint.headOld), by = w.copy(joint.tail).sub(from), far = by.length();
            if (far > most) { joint.tail.copy(from).addScaledVector(by, most / far); keepLength(joint.tail, head, length, rest); }
          }
        }
        const contact = this.contact, inward = contact ? joint.velocity.dot(contact.normal) : 0; // its speed into the collider before the push
        joint.velocity.copy(joint.tail).sub(before).divideScalar(h);
        if (contact) {
          // Out of the collider at most as fast as it came in or the collider moves (no kick from the depth it was in).
          const out = joint.velocity.dot(contact.normal), limit = Math.max(inward, contact.speed);
          if (out > limit) joint.velocity.addScaledVector(contact.normal, limit - out);
        }
        }
        if (k === count) fastest = Math.max(fastest, v.copy(joint.tail).sub(before).sub(dir.copy(head).sub(joint.headOld)).length() / h / scale);
        if (![joint.tail.x, joint.tail.y, joint.tail.z].every(Number.isFinite)) { this.seed(chain, false, scale); return 0; }
        // Turn the bone to point at its tail.
        turn.setFromUnitVectors(rest, dir.copy(joint.tail).sub(head).normalize());
        solved.copy(turn).multiply(anim); if (sheet) layFlat(solved, dir, sheet.sides[j], scratch.out, this.thin * falls, manner ? 0 : joint.laid * this.thin, joint.turned);
        if (down) joint.rolls = turnedNoFaster(solved, joint.turned, dir, (LIE_TWIST + (REST_SPIN - LIE_TWIST) * joint.rested + (1 - this.thin) * 60) * h, 1 - this.thin * (1 - h / LIE_TWIST_S)) / h;
        joint.turned.copy(solved);
        joint.solvedOld.copy(joint.solvedLocal); joint.solvedLocal.copy(p).invert().multiply(solved).normalize();
        joint.headOld.copy(head); joint.animOld.copy(anim);
        p.copy(solved); head.copy(joint.tail);
      }
    }
    return fastest;
  }

  /**
   * Out of each collider (a runtime capsule no further than the rest pose allowed), then back to the bone's length; again while that
   * put it back in (COLLIDE_PASSES at most: a joint rooted inside a collider, as hair often is, needs a few to settle on the edge).
   */
  /**
   * Her runtime body colliders are soft on the outside (R29: a leg sweeping into the hem gives it her speed over a few frames, not in
   * one): within CUSHION_M outside the hard surface, never past where the tail rests, the tail's speed toward the leg (relative to the
   * leg's own) is taken away the faster the deeper it is. It never pushes out by itself, so a coat at rest stays as it hangs; the hard
   * surface (collide) still holds. The file's own colliders follow the spec (hard only). `guessed`: hair drawn lying on her head comes back
   * to it as softly (on a file's own chain it stops where it rests).
   */
  private cushion(joint: JointState, alpha: number, h: number, dt: number, scale: number, guessed: boolean): void {
    const { a, b, w, toward, legSpeed } = scratch;
    for (const { index, reach, rest } of joint.rig.colliders) {
      const collider = this.colliders[index];
      if (rest === null || (reach !== null && !guessed) || dt <= 0) continue;
      const capsule = collider.rig.tail !== null;
      a.lerpVectors(collider.aPrev, collider.aNow, alpha);
      if (capsule) b.lerpVectors(collider.bPrev, collider.bNow, alpha);
      nearestOnSegment(joint.tail, a, capsule ? b : null, w);
      const full = (collider.rig.radiusM + this.thick(joint)) * scale, hard = reach === null ? full : Math.min(full, reach * scale);
      const outer = guessed ? hard + CUSHION_M * scale : Math.min(hard + CUSHION_M * scale, rest * scale), away = joint.tail.distanceTo(w);
      if (away >= outer || away <= hard || away < 1e-9) continue;
      toward.copy(joint.tail).sub(w).divideScalar(away); // outward
      legSpeed.copy(collider.aNow).sub(collider.aPrev);
      if (capsule) legSpeed.add(w.copy(collider.bNow).sub(collider.bPrev)).multiplyScalar(0.5);
      const closing = legSpeed.dot(toward) / dt - joint.velocity.dot(toward); // how fast the gap closes
      if (closing <= 0) continue;
      // Brakes so the gap closes to nothing at the hard surface, starting gently at the cushion's edge: the closing speed follows
      // u² = u₀²·x(2 − x) over the share x of the cushion still left, so the braking is u²(1 − x)/(W·x(2 − x)) (0 at the edge).
      const width = outer - hard, x = (away - hard) / width;
      const braking = closing * closing * (1 - x) / (width * x * (2 - x));
      joint.velocity.addScaledVector(toward, Math.min(closing, braking * h));
    }
  }

  /**
   * The last contact's outward normal and the collider's own speed along it (world units/s), for the velocity after a push: the push
   * moves the tail out of the collider, but must not turn the depth it was in into speed (a hem kicked away from her leg at the depth
   * over one substep: 1 cm at 1/120 s is 1.2 m/s). null: no contact this substep.
   */
  private contact: { normal: Vector3; speed: number } | null = null;
  private readonly contactNormal = new Vector3();
  private readonly contactHit = { normal: this.contactNormal, speed: 0 };

  private collide(joint: JointState, head: Vector3, length: number, rest: Vector3, alpha: number, dt: number, scale: number): void {
    const { a, b, w, legSpeed } = scratch;
    this.contact = null;
    for (let pass = 0; pass < COLLIDE_PASSES; pass++) {
      let pushed = false;
      for (const { index, reach, middle } of joint.rig.colliders) {
        const collider = this.colliders[index], capsule = collider.rig.tail !== null;
        a.lerpVectors(collider.aPrev, collider.aNow, alpha);
        if (capsule) b.lerpVectors(collider.bPrev, collider.bNow, alpha);
        if (middle && this.over > 0) { // a lock laid over her skull is not let through her ear between its two ends
          const deep = (Math.min(middle, collider.rig.radiusM + this.room) - (1 - this.over) * SKULL_SINK_M) * scale - w.copy(head).add(joint.tail).multiplyScalar(0.5).sub(a).length();
          if (deep > 0) { joint.tail.addScaledVector(w.normalize(), 2 * deep); this.contactNormal.copy(w); this.contactHit.speed = dt > 0 ? w.dot(legSpeed.copy(collider.aNow).sub(collider.aPrev)) / dt : 0; this.contact = this.contactHit; pushed = true; }
        }
        nearestOnSegment(joint.tail, a, capsule ? b : null, w);
        const full = (collider.rig.radiusM + this.thick(joint)) * scale, radius = reach === null ? full : Math.min(full, reach * scale);
        const away = joint.tail.distanceTo(w);
        if (away >= radius) continue;
        if (away > 1e-9) this.contactNormal.copy(joint.tail).sub(w).divideScalar(away); else this.contactNormal.copy(rest);
        joint.tail.copy(w).addScaledVector(this.contactNormal, radius);
        // The collider's speed at that point this frame (its ends' motion, averaged for a capsule).
        legSpeed.copy(collider.aNow).sub(collider.aPrev);
        if (capsule) legSpeed.add(w.copy(collider.bNow).sub(collider.bPrev)).multiplyScalar(0.5);
        this.contactHit.speed = dt > 0 ? legSpeed.dot(this.contactNormal) / dt : 0;
        this.contact = this.contactHit;
        pushed = true;
      }
      if (!pushed) return;
      keepLength(joint.tail, head, length, rest);
    }
  }

  // ---- writing --------------------------------------------------------------------------------------------------------------------
  private write(chain: ChainState, fade: number, on: number): void {
    const blend = fade * fade * (3 - 2 * fade); // eased: the fade starts and ends at rest speed
    for (const joint of chain.joints) {
      const bone = joint.rig.bone, now = this.even(chain) ? scratch.q.slerpQuaternions(joint.solvedOld, joint.solvedLocal, Math.min(1, on)) : joint.solvedLocal; // between its last two steps: as smooth as her frames
      if (blend >= 1) bone.quaternion.copy(now); else bone.quaternion.slerpQuaternions(joint.rig.restLocal, now, blend);
    }
    chain.written = true;
    chain.rig.joints[0].bone.updateMatrixWorld(true);
  }
  private writeRest(chain: ChainState): void {
    for (const joint of chain.joints) { joint.rig.bone.quaternion.copy(joint.rig.restLocal); joint.solvedLocal.copy(joint.rig.restLocal); }
    chain.written = false; chain.valid = false; chain.asleep = false; chain.still = 0;
    chain.rig.joints[0].bone.updateMatrixWorld(true);
  }
}

/** The tail back onto the sphere of the bone's length round its head (along the rest direction if it sits on the head). */
function keepLength(tail: Vector3, head: Vector3, length: number, rest: Vector3): void {
  const d = scratch.w.copy(tail).sub(head), distance = d.length();
  if (distance > 1e-9) tail.copy(head).addScaledVector(d, length / distance);
  else tail.copy(head).addScaledVector(rest, length);
}
