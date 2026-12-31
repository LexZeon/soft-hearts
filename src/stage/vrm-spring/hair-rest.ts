/**
 * docs/claude/2026-12-24-hair-through.md: hair when she is not upright, and what it comes to rest on.
 *
 *  - Authors set hair's stiffness for a standing head, often with no gravity at all (VRoid: 0): its pull follows her head, so asleep on
 *    her side it sticks straight out. The further her head tips from upright, the more that pull turns into one straight down (the same
 *    strength): none up to TIP_FROM, all of it from TIP_FULL. Upright nothing changes.
 *  - Things she lies on (the small desk, the pillow, the floor under them): flat surfaces a tail does not go down through. Whoever puts
 *    them there says so (restHairOn, by her mesh); the springs ask each frame.
 */
import { Vector3, type Matrix4, type Quaternion } from 'three';

export const TIP_FROM = 30 * Math.PI / 180;
export const TIP_FULL = 65 * Math.PI / 180;
/** Sitting asleep before she lies down (I-308), her head only bowed: long hair falls by then, or it streams off her head behind her back. */
export const BOWED_FROM = 8 * Math.PI / 180;
export const BOWED_FULL = 34 * Math.PI / 180;

/** 0 (upright) … 1 (tipped): how much of the hair's pull is straight down, from the turn of its root since rest (world). */
export function tipShare(turnedSinceRest: Quaternion, bowed = false): number {
  const FROM = bowed ? BOWED_FROM : TIP_FROM, FULL = bowed ? BOWED_FULL : TIP_FULL;
  const up = scratch.set(0, 1, 0).applyQuaternion(turnedSinceRest);
  const t = Math.min(1, Math.max(0, (Math.acos(Math.min(1, Math.max(-1, up.y))) - FROM) / (FULL - FROM)));
  return t * t * (3 - 2 * t);
}
const scratch = new Vector3();

/** A flat top: `matrix` places its centre (its own +Y up), half sizes in its own space (Infinity: a floor). */
export interface HairSurface { readonly matrix: Matrix4; readonly inverse: Matrix4; readonly halfX: number; readonly halfZ: number; readonly top: number; /** Nothing goes under it: a pillow, not a table (hair-lies.ts). */ readonly solid?: boolean }

const surfaces = new WeakMap<object, readonly HairSurface[]>();
export function restHairOn(mesh: object, list: readonly HairSurface[], bowed = false): void { surfaces.set(mesh, list); if (bowed && list.length) bowing.add(mesh); else bowing.delete(mesh); }
const bowing = new WeakSet<object>();
/** Her hair falls from a head that is only bowed (BOWED_FROM). */
export const hairBows = (mesh: object | null): boolean => !!mesh && bowing.has(mesh);
const laid = new WeakMap<object, number>();
/**
 * How much of what hangs from her waist is laid on her legs and the floor as she goes down (0..1; ../sleep-ground.ts, in the shader). That is
 * reckoned from cloth that goes with her hips and stays there, so guessed springs hold their skirts and capes still by as much: a hem that swung
 * on under it went through the floor, and flipped from one side of her knee to the other in one frame.
 */
export function layClothOf(mesh: object, share: number): void { if (share > 0) laid.set(mesh, Math.min(1, share)); else laid.delete(mesh); }
export const clothLaid = (mesh: object | null): number => (mesh && laid.get(mesh)) || 0;
/**
 * Laid over her head a lock keeps this far off the ball round it between its ends too (metres, never further than it was drawn), or her ear
 * comes through her hair as a hole in it. More where the file's own hair physics runs after this: it lets the lock sink on.
 */
export const SKULL_ROOM_M = 0.006, SKULL_ROOM_SWUNG_M = 0.024;
/** A lock not yet wholly over her head may sink this much deeper (metres): the room comes in with its share, and her breath does not rock it. */
export const SKULL_SINK_M = 0.03;
const swung = new WeakSet<object>();
/** ../model-physics.ts says whether it swings her hair now. */
export function setHairSwung(mesh: object, on: boolean): void { if (on) swung.add(mesh); else swung.delete(mesh); }
export const hairSwung = (mesh: object | null): boolean => !!mesh && swung.has(mesh);
const NONE: readonly HairSurface[] = [];
/** The same list until restHairOn gives another (the springs tell a change by it). */
export const hairSurfaces = (mesh: object | null): readonly HairSurface[] => (mesh && surfaces.get(mesh)) || NONE;

/**
 * The tail back on top of any surface it went down through, still `length` from its head (world units; `radius` the joint's own): it is
 * swung up round its head until it lies on the top, so the bone's length and the surface never pull against each other. Only from a head
 * above that surface, and by no more than `most` under it (hair already hanging past a table's edge is not pulled up through it).
 * `round`: how far in its edge is rounded off (world units; 0: it ends all at once).
 */
export function liftOnto(tail: Vector3, head: Vector3, length: number, radius: number, most: number, list: readonly HairSurface[], round = 0): boolean {
  let lifted = false;
  for (const surface of list) {
    const p = point.copy(tail).applyMatrix4(surface.inverse);
    if (Math.abs(p.x) > surface.halfX || Math.abs(p.z) > surface.halfZ) continue;
    const root = other.copy(head).applyMatrix4(surface.inverse);
    if (root.y < surface.top) continue;
    const top = Math.min(surface.top - roundedOff(surface, p, round) + radius, root.y); // a root lying right on it: level with the root, no higher
    if (p.y >= top || p.y < surface.top - most) continue;
    const dy = top - root.y, across = Math.sqrt(Math.max(0, length * length - dy * dy));
    let dx = p.x - root.x, dz = p.z - root.z;
    const flat = Math.hypot(dx, dz);
    if (flat > 1e-9) { dx /= flat; dz /= flat; } else { dx = 0; dz = -1; }
    tail.set(root.x + dx * across, Math.max(top, root.y - length), root.z + dz * across).applyMatrix4(surface.matrix);
    lifted = true;
  }
  return lifted;
}
const point = new Vector3(), other = new Vector3(), bent = new Vector3();
/** How far in from the nearest edge, as a share of `round` (1: further in than that, or it is not rounded). */
const inFromEdge = (surface: HairSurface, p: Vector3, round: number): number => round > 0 ? Math.min(1, Math.max(0, Math.min(surface.halfX - Math.abs(p.x), surface.halfZ - Math.abs(p.z)) / round)) : 1;
/** How much lower its top is there: a quarter circle. A lock whose tip lies right on a hard edge is held in one step and dropped in the next, and trembles. */
const roundedOff = (surface: HairSurface, p: Vector3, round: number): number => { const out = 1 - inFromEdge(surface, p, round); return round * (1 - Math.sqrt(1 - out * out)); };

/** It starts to bend this share of its length before it touches, and how gently. */
const BEND_EARLY = 1.25, BEND_SOFT = 0.2;
/**
 * A lock hanging straight down onto a top buckles sideways all at once as it is let down (the angle goes as the square root of how far), and
 * straightens as suddenly each time she breathes in. So a guessed one is pulled to lie over before it touches: `pull` (its length kept) turned
 * up from the top as far as its root's height asks, the way it already lies. liftOnto keeps the last word.
 */
export function bendOver(pull: Vector3, head: Vector3, tail: Vector3, length: number, radius: number, list: readonly HairSurface[], round = 0): void {
  for (const surface of list) {
    const p = point.copy(tail).applyMatrix4(surface.inverse), root = other.copy(head).applyMatrix4(surface.inverse);
    if (Math.abs(p.x) > surface.halfX || Math.abs(p.z) > surface.halfZ || root.y < surface.top) continue;
    const near = (1 - (root.y - surface.top - radius) / (length * BEND_EARLY)) * inFromEdge(surface, p, round);
    if (near <= 0) continue;
    const most = Math.max(0, 1 - (near < BEND_SOFT ? near * near / (2 * BEND_SOFT) : near - BEND_SOFT / 2)), strong = pull.length(), d = bent.copy(pull).transformDirection(surface.inverse);
    if (-d.y <= most) continue;
    const x = d.x + (p.x - root.x) / length, z = d.z + (p.z - root.z) / length, flat = Math.hypot(x, z), across = Math.sqrt(1 - most * most);
    pull.set(flat > 1e-6 ? x / flat * across : 0, -most, flat > 1e-6 ? z / flat * across : -across).transformDirection(surface.matrix).multiplyScalar(strong);
  }
}

/** The share of the fall each joint takes: none at the root (the cap of her hair keeps the head's shape), all of it from FALL_FULL_M down. */
export const FALL_FULL_M = 0.15;
export function fallShare(alongM: number): number {
  const t = Math.min(1, Math.max(0, alongM / FALL_FULL_M));
  return t * t * (3 - 2 * t);
}

/**
 * That keeps the cut of a head held up. On the side of a lying head that is now its top the same cut stands in the air: a bob is a lump on her
 * nape, short ends point at the ceiling (4.7 cm of it over her skull, 0.8 so). There a guessed lock gives in from its root on: this share of its
 * pull turns down, as far as the place it grows on has come round to the top. The rest is its cut still, so one that hangs right over the middle
 * of her head has a side to go to and does not change it with her breath. Not her fringe: it would come down over her face and what she wears in it.
 */
export const SLUMP = 0.5;
const TOP_FROM = 0.1, TOP_FULL = 0.6, FACE_FROM = 0.3, FACE_FULL = 0.5;
export interface Growth { /** From the middle of her head to its root (root parent's space, one long). */ readonly out: Vector3; /** 1: behind her face; 0: her fringe. */ readonly behind: number; /** From the middle of her head to its root (file metres). */ readonly far: number }
/** A file's own hair does so half as much, and only when it is long: held up for its first 15 cm it then fell over as a tent on her nape (5.4 cm). */
const LONG_FROM_M = 0.2, LONG_FULL_M = 0.32, LONG_GIVES = 0.55;
export const longGives = (lengthM: number): number => LONG_GIVES * soft((lengthM - LONG_FROM_M) / (LONG_FULL_M - LONG_FROM_M));
/** At rest, in the world (she faces +Z); `inverse`: the root parent's turn undone; `gives`: how much of it all this lock does; `scale`: a file metre in the world. */
export function growthOf(root: Vector3, skull: Vector3, inverse: Quaternion, gives = 1, scale = 1): Growth | null {
  const out = root.clone().sub(skull), far = out.length() / scale; if (out.length() < 1e-6) return null;
  const behind = gives * (1 - soft((out.normalize().z - FACE_FROM) / (FACE_FULL - FACE_FROM))); return { behind, far, out: out.applyQuaternion(inverse) };
}
/** How much of its pull a lock gives in, from the turn of its root's parent now. */
export const slumpOf = (growth: Growth, parent: Quaternion): number => SLUMP * growth.behind * soft((scratch.copy(growth.out).applyQuaternion(parent).y - TOP_FROM) / (TOP_FULL - TOP_FROM));
/**
 * A file's own hair is not held off her skull between its joints, so it gives in only while it stands over it: as far from the middle of her head as it
 * grows, or nearer, not at all, and all of it from CLEAR_M further. (Else a sheet down the side of her head went into it, and her scalp came through.)
 */
export function standsOver(growth: Growth, parent: Quaternion, grows: Vector3, scale: number, head: Vector3, tail: Vector3): number {
  const middle = point.copy(growth.out).applyQuaternion(parent).multiplyScalar(-growth.far * scale).add(grows);
  return soft((Math.min(tail.distanceTo(middle), other.copy(head).add(tail).multiplyScalar(0.5).distanceTo(middle)) / scale - growth.far) / CLEAR_M);
}
const CLEAR_M = 0.025;
const soft = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/**
 * 2026-12-25: the switch for her hair's swing is off as shipped, and then it is one piece with her head: at the desk, her head down on her arms,
 * long hair stood straight out behind her. So while she lies on something (there are surfaces) the hair from her head hangs all the same, with
 * little swing, and is one piece again once she is up. Only that hair; her clothes stay as the switch has them.
 */
export const LYING_SWING = 0.3;
/** The same for a guessed string: held to her head any stiffer, what her arm lets go of comes over at once. */
export const GUESSED_LYING_SWING = 0.65;
/** Files give long hair a hit radius of 4 to 10 cm to keep it off her back as she stands; lying, that much of it hung in the air over her. */
export const LYING_THICK_M = 0.012;
const LIE_DOWN_S = 1.2;
export class HairLying {
  private at = 0;
  /** 0..1, no speed at either end. */
  get share(): number { return this.at * this.at * (3 - 2 * this.at); }
  step(dt: number, lies: boolean): void { this.at = Math.min(1, Math.max(0, this.at + (lies ? dt : -dt) / LIE_DOWN_S)); }
}
