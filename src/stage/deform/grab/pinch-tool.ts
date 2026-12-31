/**
 * Tool "grab", its first use: the pinched cheek (I-256). Your hand on her cheek takes hold of that spot; the spot follows the hand, ever
 * harder the farther, its surroundings softly with it; let go, it springs back and rings two or three times.
 *
 * It only reads the pinch the touch input reports (src/mood/CheekPinch.ts): what a pinch is, its reward, the face she picks and her head
 * following the hand are all where they were. The target is the hand itself in her head's frame, so the more her head comes along, the less
 * her cheek is pulled.
 *
 * Four holds: a new press while an old spot is still ringing takes another one (its own anchor and weights), so nothing on her face jumps. A
 * fifth press within the half second joins the stillest one's old anchor instead of moving it.
 */
import { Vector3 } from 'three';
import { defaultDeformKnobs, type DeformKnobs, type GrabKnobs } from '../../../../shared/stage/deform-tuning';
import type { CheekPart, PartMesh, PartSource, PartWeights } from '../parts/types';
import { freeOfPhysics, physicsOwned } from '../owned';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind, DeformView, HeadNow, PinchNow, PinchSpot } from '../tool';
import { dragStrength } from '../../../../shared/stage/pinch-drag';
import { grabField, softCenter } from './field';
import { GrabSpring, pullTarget, type Vec3 } from './grab-spring';
import { foldRoom, gradients, movingTriangles } from './no-fold';

export const HOLDS = 4;
/** How far around the held spot comes along (shares of the head's width): wide, so nobody sees where it ends (field.ts). */
const REACH = 0.5, REACH_PER_AMOUNT = 0.35;
/** A press whose nearest cheek vertex is farther off than this (shares of the head's width, on screen) is not on a cheek we know. */
const ANCHOR_MISS = 0.35;
/** A cheek vertex that gives less than this is no place to take hold of. */
const SOFT_ENOUGH = 0.1;

interface Hold {
  spring: GrabSpring;
  spot: PinchSpot | null;
  held: boolean;
  fresh: boolean;
  side: -1 | 1;
  anchor: Vec3;
  /** The plane you drag on: how far in front of the camera the spot was when pressed, and where on the canvas. */
  depth: number;
  limit: number;
  /** The held field's gradients where it could fold (no-fold.ts). */
  grads: Float32Array;
  /** How much of the pull the spot itself takes (field.ts: less close to what stays still). */
  share: number;
}

/** `scale` narrows or widens it, never so far that the skin would fold over itself (the falloff's steepest place is 1.875 / reach). */
export const grabReach = (amount: number, headWidth: number, scale = 1): number => headWidth * Math.max((REACH + REACH_PER_AMOUNT * amount) * scale, 1.95 * amount);
/** How fast a changed amount reaches what is held (1/s). */
const LIMIT_EASE = 10;
/** She does it by herself: how far the made-up hand goes (head widths) and when (s). */
const TRIAL = Object.freeze({ out: 0.6, reachedS: 0.5, letGoS: 1.2 });
/** A tap on her cheek: it gives a little and rings back (the same made-up hand, short and small). */
const POKE = Object.freeze({ out: 0.04, reachedS: 0.08, letGoS: 0.14 });

const p = new Vector3(), q = new Vector3();

/** A canvas point (CSS px) at `depth` in front of the camera → world. Works for any perspective, off-axis ones too. */
export function unproject(view: DeformView, x: number, y: number, depth: number, out: Vector3): Vector3 | null {
  const e = view.camera.projectionMatrix.elements;
  if (!(view.width > 0) || !(view.height > 0) || !(depth > 0) || !e[0] || !e[5]) return null;
  const nx = x / view.width * 2 - 1, ny = 1 - y / view.height * 2;
  // clip.x = P00·x + P02·z, w = -z: at z = -depth, x = (nx·depth + P02·depth) / P00 (P02 is the off-axis shift).
  out.set((nx + e[8]) * depth / e[0], (ny + e[9]) * depth / e[5], -depth).applyMatrix4(view.camera.matrixWorld);
  return Number.isFinite(out.x + out.y + out.z) ? out : null;
}

export class PinchTool implements DeformTool {
  readonly name = 'grab';
  readonly tier = 'held';
  readonly depth = 'behind';
  readonly declare = `uniform vec3 shDeformGrabMove[${HOLDS}];`;
  readonly body = `    shDeformMove += ${Array.from({ length: HOLDS }, (_, i) => `shDeformGrabMove[${i}] * shDeformGrab[${i}]`).join(' + ')};`;
  readonly uniforms: { shDeformGrabMove: { value: Vector3[] } };
  readonly attribute: { name: string; size: 4; values: (Float32Array | null)[]; version: number };
  readonly reach;
  private readonly triangles: readonly Uint32Array[];
  private readonly holds: Hold[];
  private knobs: GrabKnobs = defaultDeformKnobs().grab;
  private trial: { spot: PinchSpot; time: number; keep: boolean; way: typeof TRIAL | typeof POKE } | null = null;
  /** A press already dropped by a cut: it stays dropped until the hand lets go. */
  private ignored: PinchSpot | null = null;
  /** The farthest the hand went from where it pressed in this pinch (dragStrength: head widths, 0–1); a new press starts it again. Read by strength(). */
  private peak = 0;
  private pinching = false;
  /** The vertices a cheek gives: per cheek, per mesh, their indices (built once). */
  private readonly soft: { cheek: CheekPart; mesh: number; vertices: Uint32Array; weights: Float32Array }[] = [];

  static make({ source, parts, owned = physicsOwned(source) }: DeformContext): PinchTool | null {
    const cheeks = parts.cheeks.part;
    if (!parts.head.part || !cheeks?.length) return null;
    const tool = new PinchTool(source, cheeks, owned, parts.head.part.frame.size);
    return tool.soft.length ? tool : null;
  }

  private readonly meshes: readonly PartMesh[];

  private constructor(private readonly source: PartSource, cheeks: readonly CheekPart[], owned: PartWeights, private readonly width: number) {
    const meshes = this.meshes = source.meshes;
    this.uniforms = { shDeformGrabMove: { value: Array.from({ length: HOLDS }, () => new Vector3()) } };
    this.holds = Array.from({ length: HOLDS }, () => ({ spring: new GrabSpring(), spot: null, held: false, fresh: false, side: 1 as const, anchor: [0, 0, 0], depth: 0, limit: 0, grads: new Float32Array(0), share: 0 }));
    this.reach = meshes.map((mesh, m) => {
      const count = mesh.rest.length / 3;
      let all: Float32Array | null = null;
      for (const cheek of cheeks) {
        const given = cheek.weights[m], list: number[] = [];
        if (!given || given.length < count) continue;
        const weights = given.map((w, v) => Math.min(1, w) * freeOfPhysics(owned[m]?.[v] ?? 0));
        for (let v = 0; v < count; v++) if (weights[v] > 0) { list.push(v); (all ??= new Float32Array(count))[v] = Math.max(all[v], weights[v]); }
        if (list.length) this.soft.push({ cheek, mesh: m, vertices: Uint32Array.from(list), weights });
      }
      return all;
    });
    this.triangles = meshes.map((mesh, m) => this.reach[m] ? movingTriangles(mesh.mesh.geometry.index, mesh.rest.length / 3, this.reach[m]!) : new Uint32Array(0));
    this.attribute = { name: 'shDeformGrab', size: 4, values: this.reach.map(all => all && new Float32Array(all.length * HOLDS)), version: 0 };
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.grab; }

  update(frame: DeformFrame): boolean {
    const { head, pinch } = frame, on = this.knobs.enabled && pinch?.pinching === true && !!pinch.spot && !!frame.view;
    if (!pinch?.pinching) this.ignored = null;
    if (pinch?.pinching === true && !this.pinching) this.peak = 0;
    this.pinching = pinch?.pinching === true;
    const trial = this.trial;
    if (on || !this.knobs.enabled) this.trial = null; // your hand takes over
    else if (trial && (trial.time += frame.dt) > trial.way.letGoS && !trial.keep) this.trial = null;
    const grip = on ? pinch!.spot : this.trial?.spot ?? null;
    for (const hold of this.holds) if (hold.held && hold.spot !== grip) { hold.held = false; hold.fresh = true; hold.spot = null; }
    if (on && pinch!.spot !== this.ignored && frame.gain > 0 && !this.holds.some(hold => hold.held)) this.press(frame.view!, head, pinch!.spot!);
    let showing = false;
    this.holds.forEach((hold, i) => {
      const active = hold.held || hold.spring.size > 0 || Math.hypot(...hold.spring.v) > 0;
      const move = this.uniforms.shDeformGrabMove.value[i];
      if (!active) { move.set(0, 0, 0); return; }
      if (hold.held) {
        const limit = this.knobs.amount * head.width; // a slider moved meanwhile: eased, never a jump
        hold.limit = hold.limit > 0 ? limit + (hold.limit - limit) * Math.exp(-LIMIT_EASE * Math.max(0, frame.dt)) : limit;
        const hand = hold.spot === this.trial?.spot ? this.trialHand(hold, head) : this.hand(frame.view!, head, hold, pinch!);
        hold.spring.step(frame.dt, hand ? pullTarget(hand, hold.side, head.width, hold.limit) : [0, 0, 0], this.knobs.hold, hold.fresh);
      } else {
        hold.spring.step(frame.dt, [0, 0, 0], this.knobs.release, hold.fresh);
        if (hold.spring.still(head.width)) hold.spring.reset();
      }
      if (frame.dt > 0) hold.fresh = false;
      const [x, y, z] = this.shownOf(hold);
      if (hold.held && pinch && hold.spot === pinch.spot) this.peak = Math.max(this.peak, dragStrength(pinch.x, pinch.y)); // the hand's own drag; her try-out is no pinch
      const e = head.toWorld.elements; // the head turns (and scales) it
      move.set(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z).multiplyScalar(frame.gain);
      showing ||= hold.held || hold.spring.size > 0;
    });
    return showing;
  }

  tryOut(side: 1 | -1, keep = false): boolean { return this.alone(side, keep, TRIAL); }
  poke(side: 1 | -1): boolean { return this.alone(side, false, POKE); }
  private alone(side: 1 | -1, keep: boolean, way: typeof TRIAL | typeof POKE): boolean {
    if (!this.knobs.enabled || this.trial || way === TRIAL && this.holds.some(hold => hold.held)) return false; // a tap's own press may still hold it until the next frame
    let best: { cheek: CheekPart; at: Vec3; distance: number } | null = null;
    for (const { cheek, mesh, vertices, weights } of this.soft) {
      if (cheek.side !== side) continue;
      const rest = this.meshes[mesh].rest;
      for (const v of vertices) {
        const at: Vec3 = [rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]], distance = Math.hypot(at[0] - cheek.center[0], at[1] - cheek.center[1], at[2] - cheek.center[2]);
        if (weights[v] >= SOFT_ENOUGH && (!best || distance < best.distance)) best = { cheek, at, distance };
      }
    }
    if (!best) return false;
    const spot = Object.freeze({ x: 0, y: 0, u: 0, v: 0, width: 1 });
    this.trial = { spot, time: 0, keep, way };
    this.take(spot, best.cheek, best.at, 1);
    return true;
  }

  cut(drop: boolean): void {
    if (drop) this.trial = null;
    for (const hold of this.holds) {
      hold.spring.reset(); hold.fresh = true;
      if (drop && hold.held) { this.ignored = hold.spot; hold.held = false; hold.spot = null; }
    }
    for (const move of this.uniforms.shDeformGrabMove.value) move.set(0, 0, 0);
  }

  /** For the lab and tests: how far each hold is now, as shares of the limit it was pulled against, and how many are held. */
  state(): Record<string, number> {
    return { share: Math.max(0, ...this.holds.map(hold => hold.held || hold.spring.size > 0 ? hold.share : 0)), held: this.holds.filter(hold => hold.held).length, ringing: this.holds.filter(hold => !hold.held && hold.spring.size > 0).length,
      pulled: Math.max(0, ...this.holds.map(hold => hold.limit > 0 ? Math.hypot(...this.shownOf(hold)) / hold.limit : 0)) };
  }
  /** How far the held cheek went in the pinch now or last pressed, 0–1 by how far the hand dragged (dragStrength); null while the tool is off (no pinch to measure). */
  strength(): number | null { return this.knobs.enabled ? Math.min(1, Math.max(0, this.peak)) : null; }
  /** What each hold shows, model units in her head's frame (tests). */
  shown(): Vec3[] { return this.holds.map(hold => this.shownOf(hold)); }
  private shownOf(hold: Hold): Vec3 {
    const move = hold.spring.shown(hold.limit), room = foldRoom(move, hold.grads);
    return [move[0] * room, move[1] * room, move[2] * room];
  }

  private trialHand(hold: Hold, head: HeadNow): Vec3 {
    const { way, time } = this.trial!, u = Math.min(1, time / way.reachedS), out = way.out * head.width * u * u * (3 - 2 * u);
    return [hold.side * out, -0.15 * out, 0];
  }

  /** Where the hand is from the held spot, in her head's frame (model units). */
  private hand(view: DeformView, head: HeadNow, hold: Hold, pinch: PinchNow): Vec3 | null {
    const spot = hold.spot!;
    if (!Number.isFinite(pinch.x + pinch.y) || !unproject(view, spot.x + pinch.x * spot.width, spot.y + pinch.y * spot.width, hold.depth, p)) return null;
    p.applyMatrix4(head.fromWorld);
    return [p.x - hold.anchor[0], p.y - hold.anchor[1], p.z - hold.anchor[2]];
  }

  /** A press: the cheek vertex under it, the spot on the plane facing you through it, and how much of her face comes along. */
  private press(view: DeformView, head: HeadNow, spot: PinchSpot): void {
    if (![spot.x, spot.y, spot.width].every(Number.isFinite) || !(view.width > 0) || !(view.height > 0)) return;
    view.camera.updateWorldMatrix(true, false);
    let best: { cheek: CheekPart; depth: number; distance: number } | null = null;
    for (const { cheek, mesh, vertices, weights } of this.soft) {
      const rest = this.meshes[mesh].rest;
      for (const v of vertices) {
        if (weights[v] < SOFT_ENOUGH) continue;
        p.set(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]).applyMatrix4(head.toWorld);
        const depth = -q.copy(p).applyMatrix4(view.camera.matrixWorldInverse).z;
        if (!(depth > 0)) continue;
        q.copy(p).project(view.camera);
        const distance = Math.hypot((q.x + 1) * view.width / 2 - spot.x, (1 - q.y) * view.height / 2 - spot.y);
        if (!best || distance < best.distance) best = { cheek, depth, distance };
      }
    }
    if (!best) { this.ignored = spot; return; }
    const perUnit = Math.abs(view.camera.projectionMatrix.elements[0]) * view.width / 2 / best.depth; // px per world unit there
    if (best.distance > ANCHOR_MISS * head.worldWidth * perUnit || !unproject(view, spot.x, spot.y, best.depth, p)) { this.ignored = spot; return; }
    p.applyMatrix4(head.fromWorld);
    this.take(spot, best.cheek, [p.x, p.y, p.z], best.depth);
  }

  /** A spot of a cheek is held: a hold of its own, with its own anchor and weights. */
  private take(spot: PinchSpot, cheek: CheekPart, anchor: Vec3, depth: number): void {
    const free = this.holds.find(hold => !hold.held && hold.spring.size === 0 && Math.hypot(...hold.spring.v) === 0);
    const hold = free ?? this.holds.reduce((a, b) => a.spring.size <= b.spring.size ? a : b);
    hold.spot = spot; hold.held = true; hold.fresh = true; hold.depth = depth;
    if (!free) return; // every hold still rings: join the stillest, on the anchor and weights it has
    hold.side = cheek.side; hold.anchor = anchor; hold.limit = 0;
    this.weigh(hold, cheek, hold.anchor, grabReach(this.knobs.amount, this.width, this.knobs.reach));
  }

  private weigh(hold: Hold, cheek: CheekPart, anchor: Vec3, reach: number): void {
    const slot = this.holds.indexOf(hold), grads: number[] = [];
    const mask = this.meshes.map((_, m) => this.soft.find(entry => entry.cheek === cheek && entry.mesh === m)?.weights ?? null);
    const field = grabField(this.source, mask, softCenter(this.source, mask, anchor, this.width), reach, this.width);
    this.attribute.values.forEach((values, m) => { if (values) for (let v = 0; v < values.length / HOLDS; v++) values[v * HOLDS + slot] = field[m]?.[v] ?? 0; });
    this.attribute.values.forEach((values, m) => {
      if (values) gradients(this.meshes[m].rest, this.triangles[m], v => values[v * HOLDS + slot], this.knobs.amount * this.width, this.width, grads);
    });
    hold.grads = Float32Array.from(grads);
    hold.share = field.reduce((most, values) => values ? values.reduce((a, b) => Math.max(a, b), most) : most, 0);
    this.attribute.version++;
  }
}

export const PINCH_KIND: DeformToolKind = {
  name: 'grab',
  missing: ({ parts }) => !parts.head.part ? 'no-head' : !parts.cheeks.part?.length ? 'no-cheeks' : null,
  make: context => PinchTool.make(context),
};
