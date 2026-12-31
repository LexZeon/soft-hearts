/**
 * docs/claude/2026-12-30-vrm-long-hair.md: where a file's own hair comes to rest while she lies down, sleeps and gets up.
 *
 * Upright, each collider pushes a tail out in turn and the pillow or the floor has the last word: they rarely meet. Lying they all meet, and
 * taking turns never ends: each push undoes the one before, the way pushed is taken for speed, and long hair flapped all night (90 degrees in
 * one frame). And the pillow was only a top: a lock hanging past its edge that swung in under it was thrown back up on it, slid off, and again.
 *
 *  - Every body collider pushes at once, by how deep the tail is in it, and the tail goes the mean of it: where they ask for opposite things it
 *    stays between them (the least depth in all of them), which is one place and not a round of them.
 *  - What she lies on is never given way: it is a block with sides (`outOf`), left by the shortest way.
 *  - All that together is one contact: it adds no speed, and what it touches holds it (`GRIP`).
 *  - However deep it was, it comes out no faster than LIE_SPIN.
 *
 * Only while she lies on something (hair-rest.ts HairLying): standing, sitting and walking nothing here runs. Guessed springs have their own way
 * (vrm-springs.ts), made for how they hang.
 */
import { Vector3 } from 'three';
import type { HairSurface } from './hair-rest';
import type { ColliderState, JointState } from './chain-state';
import { nearestOnSegment } from './body-colliders';

/** A tail's turn round its head while she lies, at most (rad/s). */
export const LIE_SPIN = 4.8;
/** The same about its own length. */
export const LIE_TWIST = 4;
/** And after the way it would lie by this long (s): hanging nearly straight down, a breath turns that way round a good deal. */
export const LIE_TWIST_S = 0.7;
/** Passes of one step, and when they are done (a share of the joint's length). */
const PASSES = 8, DONE = 1e-5;
/** How soon a lock held against something loses the speed it slides with (1/s). */
const GRIP = 45;
/** A root this far in what she lies on (a share of `most`) has its lock in there with it. */
const LET_IN = 0.25;
/** How soon a sheet that came down on something counts as lying on it (s). */
const LAID_S = 0.4;
/**
 * Hair that has come to rest (it moves and turns no faster than LULL while what it grows on keeps still, or that has kept still for CALMS_S) moves on this slowly (rad/s), and freely again
 * when that stirs (metres/s; breathing is under STIRS) or the deeper something that stirs is pushed into it (all of it from SUNK_M, metres; what its own
 * weight presses it in by in one step is none); out of what keeps still it comes with EASES of that. Hair lying over hair stays where it is; without that each breath worked a lock a little further over the pillow's
 * edge until it went, or took it an inch along for the least step nearer.
 */
export const REST_SPIN = 0.022;
const REST_S = 0.6, EASES = 0.005, LULL = 0.2, CALMS_S = 3, STIRS = 0.03, STIRRED = 0.08, WAKES_S = 0.15, SUNK_M = 0.01, WEIGHT_M = 0.0006;

const a = new Vector3(), b = new Vector3(), near = new Vector3(), sum = new Vector3(), was = new Vector3(), free = new Vector3(), from = new Vector3(), by = new Vector3(), p = new Vector3(), root = new Vector3(), best = new Vector3(), along = new Vector3(), way = new Vector3();

/** The tail back to `length` from its head. */
function keep(tail: Vector3, head: Vector3, length: number, rest: Vector3): void {
  by.copy(tail).sub(head); const far = by.length();
  if (far > 1e-9) tail.copy(head).addScaledVector(by, length / far); else tail.copy(head).addScaledVector(rest, length);
}

/**
 * The tail out of the blocks she lies on, still `length` from its head (world units): up onto the top, out at a side, or down again under what is
 * only `most` thick (a table's top has room under it), whichever is nearest and its root can see. 'on': it lies on one; 'by': only against one.
 */
export function outOf(tail: Vector3, head: Vector3, length: number, radius: number, most: number, list: readonly HairSurface[]): 'on' | 'by' | null {
  let was: 'on' | 'by' | null = null; sunk = 0; onTop = false;
  for (const surface of list) {
    p.copy(tail).applyMatrix4(surface.inverse);
    const { halfX, halfZ, top } = surface;
    if (p.y > top && p.y < top + radius * 1.5 && Math.abs(p.x) < halfX && Math.abs(p.z) < halfZ) onTop = true;
    root.copy(head).applyMatrix4(surface.inverse);
    if (Math.abs(root.x) < halfX && Math.abs(root.z) < halfZ) {
      // Growing from inside it, a lock is let in the deeper its root is, all of it from a little in: breathing takes a root in and out of the top.
      const within = Math.min(top - root.y, halfX - Math.abs(root.x), halfZ - Math.abs(root.z)) / (most * LET_IN), given = Math.min(1, Math.max(0, within)); if (given >= 1) continue;
      const held = drape(surface, length, radius, surface.solid ? Infinity : most, given * given * (3 - 2 * given) * (length + radius));
      if (held) { tail.copy(best).applyMatrix4(surface.matrix); if (was !== 'on') was = held; } continue;
    }
    if (surface.solid && round(surface, radius)) { // both ends beside a pillow and its corner between them
      tail.copy(p).applyMatrix4(surface.matrix); keep(tail, head, length, by.copy(tail).sub(head).normalize()); p.copy(tail).applyMatrix4(surface.inverse); was ??= 'by';
    }
    if (p.y >= top + radius || p.y <= top - (surface.solid ? Infinity : most) || Math.abs(p.x) >= halfX + radius || Math.abs(p.z) >= halfZ + radius) continue;
    const over = root.y >= top, beyondX = Math.abs(root.x) >= halfX, beyondZ = Math.abs(root.z) >= halfZ;
    const grounded = list.some(floor => floor.halfX === Infinity && way.copy(tail).applyMatrix4(floor.inverse).y < floor.top + radius * 1.1);
    let least = Infinity;
    const at = (axis: 'x' | 'y' | 'z', to: number) => { // on the ring where the joint's sphere meets that plane
      const off = to - root[axis], left = length * length - off * off; if (!(left >= 0)) return;
      way.copy(p).sub(root)[axis] = 0; const other = axis === 'x' ? 'z' : 'x', level = left - way.y * way.y;
      // On the floor it goes out at a side along the floor: else the two would walk it along the corner between them, a little each step.
      if (grounded && axis !== 'y' && level > 0 && Math.abs(way[other]) > 1e-9) way[other] = Math.sign(way[other]) * Math.sqrt(level);
      const flat = way.length(); if (flat > 1e-9) way.multiplyScalar(Math.sqrt(left) / flat); else if (axis === 'y') way.set(0, 0, -Math.sqrt(left)); else way.set(0, -Math.sqrt(left), 0);
      way.add(root)[axis] = to; const far = way.distanceToSquared(p); if (far < least) { least = far; best.copy(way); }
    };
    if (over) at('y', Math.min(top + radius, root.y));
    if (beyondX) at('x', Math.sign(root.x) * (halfX + radius));
    if (beyondZ) at('z', Math.sign(root.z) * (halfZ + radius));
    if (!surface.solid && root.y - (top - most) < length && top - most > 0) at('y', top - most);
    if (least < Infinity) { sunk = Math.max(sunk, Math.min(top + radius - p.y, halfX + radius - Math.abs(p.x), halfZ + radius - Math.abs(p.z))); tail.copy(best).applyMatrix4(surface.matrix); if (was !== 'on') was = over && best.y >= Math.min(top + radius, root.y) - 1e-6 ? 'on' : 'by'; }
  }
  return was;
}

/** `p` so far to the side that the middle between it and `root` is out of the block too, the nearest way. Whether it had to be. */
function round({ halfX, halfZ, top }: HairSurface, radius: number): boolean {
  const x = (p.x + root.x) / 2, z = (p.z + root.z) / 2, y = (p.y + root.y) / 2, inX = halfX + radius - Math.abs(x), inZ = halfZ + radius - Math.abs(z), under = top + radius - y; if (!(inX > 0 && inZ > 0 && under > 0)) return false;
  const beyondX = Math.abs(root.x) >= halfX, axis = beyondX !== Math.abs(root.z) >= halfZ ? (beyondX ? 'x' : 'z') : inX < inZ ? 'x' : 'z', least = Math.min(under, axis === 'x' ? inX : inZ);
  p[axis] += Math.sign(axis === 'x' ? x : z) * 2 * least; sunk = Math.max(sunk, least); return true;
}

/**
 * A joint growing over a top lies on it, and past the edge hangs over it: its line goes over the edge, not through the corner. So it goes down a little
 * further with every little its root comes nearer the edge, and not all at once. `deeper`: as much lower than that it is let. `p` and `root` in, `best` out.
 */
function drape({ halfX, halfZ, top }: HairSurface, length: number, radius: number, most: number, deeper: number): 'on' | 'by' | null {
  if (Math.abs(p.x) < halfX && Math.abs(p.z) < halfZ && p.y <= top - most) return null; // hair already hanging through a table's edge is not pulled up through it
  let x = p.x - root.x, z = p.z - root.z; const flat = Math.hypot(x, z); if (flat > 1e-9) { x /= flat; z /= flat; } else { x = 0; z = -1; }
  const edge = Math.min(Math.abs(x) > 1e-9 ? (halfX - Math.sign(x) * root.x) / Math.abs(x) : Infinity, Math.abs(z) > 1e-9 ? (halfZ - Math.sign(z) * root.z) / Math.abs(z) : Infinity);
  let down = Math.min(top + radius, root.y) - root.y - deeper; if (down < -length) return null; // a root lying right on it: level with the root, no higher
  let across = Math.sqrt(length * length - down * down); const past = across > edge;
  if (past) { const slope = (Math.min(top + radius * edge / across, root.y) - root.y - deeper) / Math.max(1e-6, edge); across = length / Math.sqrt(1 + slope * slope); down = slope * across; }
  if (p.y >= root.y + down) return null;
  sunk = Math.max(sunk, root.y + down - p.y); best.set(root.x + x * across, root.y + down, root.z + z * across); return past && down < -across ? 'by' : 'on';
}

/** How deep outOf last found it (world units), and whether it found it right on top of something, touching it or as good as. */
let sunk = 0, onTop = false;

export interface LieStep {
  /** The tail before this step, moved along with its head. */ readonly from: Vector3; /** The same, turned as her head turned as well. */ readonly ridden: Vector3;
  readonly head: Vector3; readonly rest: Vector3; readonly length: number; /** World units. */ readonly thick: number;
  /** Seconds: of the step, and of the frame; how far into the frame it is. */ readonly h: number; readonly dt: number; readonly alpha: number;
  readonly scale: number; /** 0..1: how far she has lain down (hair-rest.ts HairLying). */ readonly share: number; readonly spin: number; readonly most: number;
  /** How fast what it grows on moves (metres/s). */ readonly stir: number;
  readonly colliders: readonly ColliderState[]; readonly surfaces: readonly HairSurface[];
}

/** The tail (already moved by its own speed) to where everything it touches lets it be, and the speed it goes on with. */
export function lies(joint: JointState, step: LieStep): void {
  const { head, rest, length, thick, h, dt, alpha, scale, spin, most, colliders, surfaces } = step, { tail, velocity } = joint;
  free.copy(tail); let touched = false, on = false, carried = 0, deep = 0, holds = 0; along.set(0, 0, 0);
  for (let pass = 0; pass < PASSES; pass++) {
    was.copy(tail); sum.set(0, 0, 0); let count = 0;
    for (const { index, reach } of joint.rig.colliders) {
      const { rig, aPrev, aNow, bPrev, bNow } = colliders[index], capsule = rig.tail !== null;
      a.lerpVectors(aPrev, aNow, alpha); if (capsule) b.lerpVectors(bPrev, bNow, alpha);
      nearestOnSegment(tail, a, capsule ? b : null, near);
      const full = rig.radiusM * scale + thick, radius = reach === null ? full : Math.min(full, reach * scale), away = tail.distanceTo(near); if (away >= radius) continue;
      by.copy(tail).sub(near); if (away > 1e-9) by.divideScalar(away); else by.copy(rest);
      sum.addScaledVector(by, radius - away); count++; if (!pass) deep = Math.max(deep, radius - away);
      if (dt > 0) { near.copy(aNow).sub(aPrev); if (capsule) near.add(b.copy(bNow).sub(bPrev)).multiplyScalar(0.5); carried = Math.max(carried, near.length() / dt); if (!pass) along.addScaledVector(near, 1 / dt); }
      if (!pass) holds++;
    }
    if (count) { tail.addScaledVector(sum, 1 / count); keep(tail, head, length, rest); }
    const held = outOf(tail, head, length, thick, most * scale, surfaces); if (held || count) touched = true; if (held === 'on' || onTop) on = true; if (held && !pass) { deep = Math.max(deep, sunk); holds++; }
    if (tail.distanceTo(was) < DONE * length) break;
  }
  if (on) joint.laid = Math.min(1, joint.laid + h / LAID_S); // for the night: breath takes a lock off the top and on again, and each time it would roll
  const stirring = (speed: number) => Math.min(1, Math.max(0, (speed - STIRS) / (STIRRED - STIRS)));
  const pressed = Math.min(1, Math.max(0, deep / scale - WEIGHT_M) / SUNK_M) * (EASES + (1 - EASES) * stirring(carried / scale)); const loose = 1 - joint.rested, freely = 1 - (1 - loose * loose * loose) * (1 - pressed) * step.share;
  // As slowly from anywhere between where it was in the room and where her head would have taken it: hair that turns with her head, as it always did, has nothing to catch up on.
  nearestOnSegment(tail, step.from, step.ridden, near); by.copy(tail).sub(near); const far = by.length(), limit = (REST_SPIN + (spin - REST_SPIN) * freely) * length * h;
  if (far > limit) { tail.copy(near).addScaledVector(by, limit / far); keep(tail, head, length, rest); }
  const stirs = stirring(step.stir);
  if (stirs > 0) joint.rested = Math.max(0, joint.rested - stirs * h / WAKES_S);
  else joint.rested = Math.min(1, joint.rested + h / (Math.max(Math.min(far, limit) / (length * h), joint.rolls) < LULL ? REST_S : CALMS_S));
  if (!touched) { velocity.copy(tail).sub(joint.before).divideScalar(h); return; }
  from.copy(tail).sub(free); const pushed = from.length(), into = pushed > 1e-9 ? velocity.dot(from.divideScalar(pushed)) : 0;
  velocity.copy(tail).sub(joint.before).divideScalar(h);
  if (pushed > 1e-9) { const out = velocity.dot(from), allowed = Math.max(into, carried); if (out > allowed) velocity.addScaledVector(from, allowed - out); }
  // Held against what it touches, which moves itself: her head goes down with her hair on it.
  if (holds) along.divideScalar(holds); velocity.sub(along).multiplyScalar(Math.exp(-GRIP * h)).add(along);
}
