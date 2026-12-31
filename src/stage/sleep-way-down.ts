/**
 * How she gets from her knees to the pillow (I-308 sample, round 6, docs/claude/2026-12-24-sleepy-way.md; only for a night's own pose, sleep-styles.ts).
 *
 * The sleep body turned every joint straight from kneeling to lying: upright one moment, flat the next, like a plank. People let themselves down in
 * stages: the hips go to one side of the knees and onto the floor while a hand is put down on the side she will lie on; the weight goes onto that
 * arm; it gives, down onto the elbow; and only then the shoulder, and last of all the head. Those are two more poses between the two she had, solved
 * on her own body: the hips stay where they will lie, the trunk comes down as fast as her spine can bend and her arm can reach, her legs rest by
 * their own weight (sleep-legs.ts), and the hand stands on one point of the floor until the elbow has taken over (`planted`, solved every frame).
 *
 * Getting up is the same way back. The path stays C² in her progress: each part of the way starts and ends round (`ramp`).
 */
import { Quaternion, Vector3, type Bone } from 'three';
import type { BedPose } from '../../shared/mood';
import { restLegs } from './sleep-legs';
import { bendTo } from './sleep-hands';
import { layHand } from './sleep-reach';
import type { DeskHands } from './sleep-desk-way';
import { forward, mirrorSpec, place, posedPoint, softMin, TO_PILLOW, type Fk, type PlacedPose, type PostureSpec, type SleepRig, type SleepSlot } from './sleep-postures';

/** Her progress (sleep-body.ts: 1 kneeling, 2 lying) at which she sits beside her knees on her hand, and lies on her elbow. */
export const DOWN = Object.freeze({ /** One knee on the floor, the other foot still under her. */ knee: 0.52, /** Still on her heels, leaning until her hand is on the floor; only then her hips come off them. */ lean: 1.22, hand: 1.48, elbow: 1.72, /** Her shoulder is on the floor, she lies on that side; only then the elbow goes from under her. */ shoulder: 1.88,
  /** How round each corner of the way is (progress, either side). */
  corner: 0.12,
  leans: 0.07,
  /** The hand on the side she goes down to is on the floor while she is still on her heels (progress); it lets go again once she is on her elbow. The other follows as her hips go over, and stays where it will lie. */
  reach: [1, 1.26] as const, let: [1.54, 1.97] as const, other: [1.2, 1.43] as const, stays: [1.78, 1.98] as const });

/** How far her elbow falls below the way it bends (rad), as long as the floor is not in its way. */
const SINK = 0.6;
const DEG = Math.PI / 180, clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cornerShape = (u: number) => u * u * u - u * u * u * u / 2;
export const smoother = (u: number) => { const t = clamp(u, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
/** 0..1 over [a, b]; its corners rounded over ± ra, rb (0: it starts, or ends, there as it is). C², as long as the two corners fit between a and b. */
export function ramp(p: number, a: number, b: number, ra: number, rb: number): number {
  const L = b - a;
  if (p <= a - ra) return 0;
  if (p >= b + rb) return 1;
  if (ra > 0 && p < a + ra) return 2 * ra / L * cornerShape((p - a + ra) / (2 * ra));
  if (rb > 0 && p > b - rb) return 1 - 2 * rb / L * cornerShape((b + rb - p) / (2 * rb));
  return (p - a) / L;
}

/**
 * `q` on toward `to` by `share`, always the same way round (`flip`: the turns are written with the other sign): a slerp takes the short way each time it
 * is asked, and a joint about half a turn from the next pose changed over from one side to the other in one frame.
 */
export function glide(q: Quaternion, to: Quaternion, share: number, flip = 1): Quaternion {
  const dot = (q.x * to.x + q.y * to.y + q.z * to.z + q.w * to.w) * flip;
  if (share <= 0 || dot < -0.9999) return q;
  const angle = Math.acos(clamp(dot, -1, 1)), s = Math.sin(angle), a = s < 1e-4 ? 1 - share : Math.sin((1 - share) * angle) / s, b = (s < 1e-4 ? share : Math.sin(share * angle) / s) * flip;
  return q.set(q.x * a + to.x * b, q.y * a + to.y * b, q.z * a + to.z * b, q.w * a + to.w * b).normalize();
}
/** The same turns, each written on the side of the one before it. */
export function sameSide(maps: readonly ReadonlyMap<number, Quaternion>[]): Map<number, Quaternion>[] {
  const out: Map<number, Quaternion>[] = [];
  for (const map of maps) { const last = out.at(-1); out.push(new Map([...map].map(([i, v]) => { const was = last?.get(i), q = v.clone(); return [i, was && was.dot(q) < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q]; }))); }
  return out;
}

/** The hand she lets herself down on: it stands on `at` (its palm, model space); her elbow bends toward `out`; `fingers`: where they point. */
export interface Planted { side: 'Left' | 'Right'; at: Vector3; out: Vector3; fingers: Vector3; /** Her front, flat on the floor: the arm goes round that way when it lets go, never through her shoulder. */ front: Vector3; /** Her other hand: how much later it goes down (progress), where from beside her hip it does not reach the floor yet. */ later?: number }
export interface WayDown {
  /** The poses on the way, kneeling first and lying last: each bone's local rotation and her centre's offset. */
  readonly keys: readonly { readonly local: ReadonlyMap<number, Quaternion>; readonly offset: Vector3 }[];
  readonly hand: Planted | null;
  /** Her other hand, on the floor before her from when her hips go over until she lies. */
  readonly other?: Planted | null;
  /** At the desk: her hands on it (sleep-desk-way.ts). */
  readonly desk?: DeskHands | null;
}

/** How far she is from each key toward the next at progress `p`. She sits a while at 1: there she is wholly on her knees, before and after it round. `keys`: how many the way has (seven beside a pillow: there she leans first). */
export function shares(p: number, keys = 6): number[] {
  const r = DOWN.corner, l = DOWN.leans, leans = keys > 6;
  return [ramp(p, 0, DOWN.knee, 0, r), ramp(p, DOWN.knee, 1 - r, r, r), ...leans ? [ramp(p, 1 + l, DOWN.lean, l, l), ramp(p, DOWN.lean + l, DOWN.hand, l, r)] : [ramp(p, 1 + r, DOWN.hand, r, r)], ramp(p, DOWN.hand, DOWN.elbow, r, r), ramp(p, DOWN.elbow, DOWN.shoulder, 0.08, 0.08), ramp(p, DOWN.shoulder, 2, 0.09, 0)];
}

/** Getting up from lying she comes onto her elbow first and rests there a moment, then sits up, then stands: where she is on her way to now. In one go, a second and a half from lying to her hand, nobody has just woken. */
export const nextUp = (p: number, lies: boolean, target: number, rests: number, sits: number): number => target >= 1 || p <= 1 + sits ? target : lies && p > DOWN.elbow + rests ? DOWN.elbow : 1;

/** Beside her knees on her right hip, on her right hand (as LIE_SPEC: lying on her right side; the other side is its mirror). */
const ON_HAND: PostureSpec = {
  turn: { neck: [12, 0, -2], head: [16, 0, -4], ankleLeft: [40, 0, 0], ankleRight: [40, 0, 0] },
  aim: { legLeft: [0.42, -0.4, 0.82], legRight: [0.2, -0.5, 0.86] }, bend: { kneeLeft: 118, kneeRight: 112 },
};
const ON_HAND_SKIRT: PostureSpec = { ...ON_HAND, aim: { legLeft: [0.16, -0.62, 0.77], legRight: [0.06, -0.66, 0.75] }, bend: { kneeLeft: 118, kneeRight: 114 } };
const ON_ELBOW: PostureSpec = {
  turn: { neck: [10, 0, 8], head: [14, 0, 10], ankleLeft: [32, 0, 0], ankleRight: [32, 0, 0] },
  aim: { legLeft: [0.16, -0.5, 0.85], legRight: [0.06, -0.62, 0.78] }, bend: { kneeLeft: 100, kneeRight: 92 },
};
const ON_ELBOW_SKIRT: PostureSpec = { ...ON_ELBOW, aim: { legLeft: [0.08, -0.78, 0.62], legRight: [0.02, -0.82, 0.57] }, bend: { kneeLeft: 88, kneeRight: 80 } };
/** On her way to her knees, and up from them: one knee down, her other foot flat before her, she bent over it with a hand on that knee, as people get up who are not awake yet. (Both knees at once, she rose straight up like a lift, her feet drawn in under her from behind.) */
export const ON_KNEE: PostureSpec = {
  turn: { upperBody: [20, 0, 0], upperBody2: [12, 0, 0], neck: [6, 0, 0], head: [8, 0, 0], ankleLeft: [35, 0, 0] },
  aim: { legLeft: [0.05, -1, 0.04], legRight: [-0.09, -0.34, 0.94] }, bend: { kneeLeft: 92, kneeRight: 104 },
  reach: { armRight: [-0.12, -0.8, 0.58], elbowRight: [0.1, -0.7, 0.7], armLeft: [0.22, -0.95, 0.2], elbowLeft: [-0.02, -0.84, 0.54] },
};
/** In a skirt the step is a short one: her hem goes with her knee. */
export const ON_KNEE_SKIRT: PostureSpec = { ...ON_KNEE, aim: { legLeft: [0.04, -0.98, 0.18], legRight: [-0.05, -0.55, 0.83] }, bend: { kneeLeft: 100, kneeRight: 118 } };
/** How far her hips are over on their side, how far her trunk leans (deg from upright), and how far it is bent forward. */
const HAND = { roll: 40, skirtRoll: 62, lean: 24, most: 46, bow: 14 } as const, ELBOW = { roll: 68, skirtRoll: 80, lean: 56, bow: 12 } as const;

/** Where `v` (world, as she lies) is in her centre's frame `q`. */
const inBody = (q: Quaternion, v: Vector3) => { const w = v.clone().applyQuaternion(q.clone().invert()).normalize(); return [w.x, w.y, w.z] as const; };

/**
 * The way from `waypoint` (kneeling, facing you) to `placed` (one of the ways to lie). Null: at the desk (sleep-desk-way.ts), or without a body for it.
 * `behind`: how far a point of her is before the edge she has to stay behind (sleep-framing.ts), and the way back from it; absent: nowhere.
 */
export function wayDown(rig: SleepRig, placed: PlacedPose, waypoint: PlacedPose, style: BedPose, behind?: { short(p: Vector3): number; ahead: Vector3 } | null): WayDown | null {
  const s = rig.slot, down = placed.side < 0 ? 'Right' : 'Left', up = down === 'Right' ? 'Left' : 'Right', arm = s[`arm${down}`], elbow = s[`elbow${down}`], wrist = s[`wrist${down}`];
  if (placed.kind !== 'lie' || arm < 0 || elbow < 0) return null;
  const hips = s.lowerBody >= 0 ? s.lowerBody : s.center, Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), kneels = waypoint.local.get(s.center)!, facing = kneels.clone().multiply(new Quaternion().setFromAxisAngle(Y, -placed.side * TO_PILLOW));
  const end = forward(rig, placed.local, placed.centerOffset), hipsAt = end.pos[hips].clone(), mirrored = placed.side > 0;
  // Which way her head goes, flat on the floor.
  const headward = end.pos[s.head].clone().sub(hipsAt).setY(0).normalize();
  const center = (roll: number) => facing.clone().multiply(new Quaternion().setFromAxisAngle(Z, -placed.side * roll * DEG));
  const l1 = rig.bones[elbow].rest.distanceTo(rig.bones[arm].rest), l2 = wrist >= 0 ? rig.bones[wrist].rest.distanceTo(rig.bones[elbow].rest) : l1 * 0.9, low = rig.floorY + rig.height * 0.02;
  // (She turns back to you as she sits down off her heels: still turned to her pillow by then, her forearm swept half round her as it lay down.)
  /** One pose on the way: her hips over by `roll`, her trunk leaning by `lean`, her hips where they will lie. */
  const pose = (spec: PostureSpec, roll: number, lean: number, bow: number, free: readonly [Vector3, Vector3], bears: readonly [Vector3, Vector3]) => {
    const q = center(roll), side = clamp(lean - roll, -52, 0), written: PostureSpec = { ...spec, turn: { ...spec.turn, upperBody: [bow * 0.6, 0, side * 0.55], upperBody2: [bow * 0.4, 0, side * 0.45] } };
    const mine = mirrored ? mirrorSpec(written) : written, posed: PostureSpec = { ...mine, reach: { [`arm${up}`]: inBody(q, free[0]), [`elbow${up}`]: inBody(q, free[1]), [`arm${down}`]: inBody(q, bears[0]), [`elbow${down}`]: inBody(q, bears[1]) } };
    const input = { kind: 'lie' as const, side: placed.side, cameraYaw: 0, style }, lay = (sp: PostureSpec) => { const at = place(rig, input, sp, q), fk = forward(rig, at.local, at.centerOffset); return { at, fk }; };
    const first = lay(posed), rested = lay(restLegs(rig, posed, first.fk, (bone, p) => posedPoint(rig, first.fk, bone, p)));
    const by = hipsAt.clone().sub(rested.fk.pos[hips]).setY(0), offset = rested.at.centerOffset.clone().add(by);
    return { local: rested.at.local, offset, fk: forward(rig, rested.at.local, offset) };
  };
  const front = new Vector3(0, 0, 1).applyQuaternion(facing).setY(0).normalize(), below = new Vector3(0, -1, 0), dir = (h: number, f: number, d: number) => headward.clone().multiplyScalar(h).addScaledVector(front, f).addScaledVector(below, d).normalize();
  const straight = [dir(0.36, 0.1, 1), dir(0.24, 0.24, 1)] as const;
  // On her hand: she leans until it reaches the floor beside her.
  let lean: number = HAND.lean, onHand = pose(rig.skirt ? ON_HAND_SKIRT : ON_HAND, rig.skirt ? HAND.skirtRoll : HAND.roll, lean, HAND.bow, [dir(0.25, 0.5, 0.85), dir(0.35, 0.55, 0.75)], straight);
  // Beside her pillow, not through it: her hand comes down before it and a little nearer to her, where her forearm will lie, its fingers clear of it too.
  const fingers = headward.clone().addScaledVector(front, 0.6).normalize(), clear = (p: Vector3) => {
    const pillow = placed.pillow; if (!pillow) return p;
    const cos = Math.cos(pillow.yaw), sin = Math.sin(pillow.yaw), into = (k: number) => { const x = p.x + fingers.x * k - pillow.center.x, z = p.z + fingers.z * k - pillow.center.z; return Math.abs(x * cos - z * sin) < pillow.width / 2 + rig.height * 0.015 && Math.abs(x * sin + z * cos) < pillow.depth / 2 + rig.height * 0.015; };
    for (let k = 0; k < 24 && (into(0) || into(rig.height * 0.05) || into(rig.height * 0.1)); k++) p.addScaledVector(front, rig.height * 0.0075).addScaledVector(headward, -rig.height * 0.0066);
    return p;
  };
  const palm = (fk: typeof end) => clear(fk.pos[arm].clone().setY(low).addScaledVector(headward, (l1 + l2) * 0.3).addScaledVector(front, (l1 + l2) * 0.16));
  while (lean < HAND.most && palm(onHand.fk).distanceTo(onHand.fk.pos[arm]) > (l1 + l2) * 0.955) { lean += 4; onHand = pose(rig.skirt ? ON_HAND_SKIRT : ON_HAND, rig.skirt ? HAND.skirtRoll : HAND.roll, lean, HAND.bow, [dir(0.25, 0.5, 0.85), dir(0.35, 0.55, 0.75)], straight); }
  const at = palm(onHand.fk), out = headward.clone().addScaledVector(front, -0.35).normalize();
  // Her forearm lies on the floor the way it will lie in the end, so that it does not go round under the floor to get there.
  const flat = wrist >= 0 ? end.pos[wrist].clone().sub(end.pos[elbow]).setY(0) : new Vector3(), along = (flat.length() > l2 * 0.35 ? flat.normalize() : dir(0.35, 1, 0)).add(new Vector3(0, -0.08, 0)).normalize();
  const onElbow = pose(rig.skirt ? ON_ELBOW_SKIRT : ON_ELBOW, rig.skirt ? ELBOW.skirtRoll : ELBOW.roll, Math.max(ELBOW.lean, lean + 8), ELBOW.bow, [dir(0.2, 0.8, 0.55), dir(0.5, 0.6, 0.6)], [dir(0.12, 0.2, 1).addScaledVector(end.pos[elbow].clone().sub(end.pos[arm]).normalize(), 0.6).normalize(), along]);
  // On her side, her shoulder down, her elbow out on the floor before it: what held her up stays there until she lies.
  const onShoulder = { local: new Map([...placed.local].map(([i, v]) => [i, v.clone()])), offset: placed.centerOffset.clone() };
  layArm(rig, onShoulder, down, dir(0.12, 1, 0.02), along);
  // Kneeling where her knees will be as she sits down beside them, so that only her hips travel.
  const kneel = forward(rig, waypoint.local, waypoint.centerOffset), knees = (fk: typeof end) => fk.pos[s.kneeLeft].clone().add(fk.pos[s.kneeRight]).multiplyScalar(0.5);
  const kneelAt = waypoint.centerOffset.clone().add(knees(onHand.fk).sub(knees(kneel)).setY(0));
  if (behind) {
    const fk = forward(rig, waypoint.local, kneelAt), front = Math.max(...rig.capsules.flatMap(c => [c.a, c.b].map(p => { const q = posedPoint(rig, fk, c.bone, p); q.y -= c.radius; return behind.short(q) + c.radius; })));
    if (front > 0) kneelAt.addScaledVector(behind.ahead, front);
  }
  // So near her pillow that she reaches the floor beside it from her heels.
  const leant = leaning(rig, waypoint, kneelAt, down, at, headward); clear(at); // (it may have come nearer to her, and into her pillow again)
  const free = resting(rig, end, onHand.fk, up, at, headward, front);
  // Where that knee comes down it stays.
  const half = place(rig, { kind: 'sit', side: placed.side, cameraYaw: 0, style }, mirrored ? mirrorSpec(rig.skirt ? ON_KNEE_SKIRT : ON_KNEE) : rig.skirt ? ON_KNEE_SKIRT : ON_KNEE, kneels.clone()), first = s[`knee${up}`];
  const halfAt = half.centerOffset.clone().add(kneel.pos[first].clone().add(kneelAt).sub(waypoint.centerOffset).sub(forward(rig, half.local, half.centerOffset).pos[first]).setY(0));
  const turns = sameSide([half.local, waypoint.local, leant, onHand.local, onElbow.local, onShoulder.local, placed.local]);
  return { keys: [halfAt, kneelAt, kneelAt.clone(), onHand.offset, onElbow.offset, onShoulder.offset, placed.centerOffset.clone()].map((offset, k) => ({ local: turns[k], offset })),
    hand: { side: down, at, out, fingers, front: front.clone() }, other: free };
}

const arms = (rig: SleepRig, side: 'Left' | 'Right') => { const [a, e, w] = (['arm', 'elbow', 'wrist'] as const).map(n => rig.slot[`${n}${side}` as SleepSlot]), l1 = rig.bones[e].rest.distanceTo(rig.bones[a].rest); return { a, e, w, l1, l2: w >= 0 ? rig.bones[w].rest.distanceTo(rig.bones[e].rest) : l1 * 0.9 }; };
/** Leaning from her heels: how straight the arm is that reaches the floor, and how far she bends for it at most (deg). */
const LEAN = { reach: 0.92, most: 54, step: 2, /** Nearer to it by this much of her height at most. */ nearer: 0.22, /** Of it, her neck takes back: she looks where her hand goes. */ neck: 0.3 } as const;
/** Kneeling as she was, her trunk over to `at` until that hand reaches it (too far for that: she kneels nearer, `offset` moves; and the rest of it comes to her, `at` moves); her other hand on her thigh. */
function leaning(rig: SleepRig, waypoint: PlacedPose, offset: Vector3, side: 'Left' | 'Right', at: Vector3, headward: Vector3): Map<number, Quaternion> {
  const s = rig.slot, { a, l1, l2 } = arms(rig, side), rests = side === 'Left' ? 'Right' : 'Left', other = arms(rig, rests), was = forward(rig, waypoint.local, offset), Y = new Vector3(0, 1, 0);
  const to = at.clone().sub(was.pos[s.upperBody]).setY(0), axis = new Vector3().crossVectors(Y, to.lengthSq() > 1e-9 ? to.normalize() : headward).normalize();
  let local = waypoint.local;
  for (let lean = 0; lean <= LEAN.most; lean += LEAN.step) {
    local = new Map(waypoint.local);
    for (const [i, share] of [[s.upperBody, 0.6], [s.upperBody2, 0.4], [s.neck, -LEAN.neck]] as const) if (i >= 0) {
      const parent = forward(rig, local, offset).rot[rig.bones[i].parent], turn = new Quaternion().setFromAxisAngle(axis, lean * share * DEG);
      local.set(i, parent.clone().invert().multiply(turn).multiply(parent).multiply(local.get(i) ?? new Quaternion()));
    }
    if (forward(rig, local, offset).pos[a].distanceTo(at) <= (l1 + l2) * LEAN.reach) break;
  }
  const pose = { local, offset }, near = forward(rig, local, offset).pos[a], drop = near.y - at.y, wide = Math.sqrt(Math.max(0, ((l1 + l2) * LEAN.reach) ** 2 - drop * drop)), short = at.clone().sub(near).setY(0); offset.addScaledVector(headward, Math.min(rig.height * LEAN.nearer, Math.max(0, short.length() - wide)));
  const fk = forward(rig, local, offset), under = fk.pos[a].clone().setY(at.y), aim = (side: 'Left' | 'Right', E: Vector3, W: Vector3) => layArm(rig, pose, side, E.clone().sub(fk.pos[arms(rig, side).a]), W.clone().sub(E));
  for (let k = 0; k < 40 && at.distanceTo(fk.pos[a]) > (l1 + l2) * LEAN.reach; k++) at.lerp(under, 0.06);
  const low = rig.floorY + rig.height * 0.02, holds = bendTo(fk.pos[a], l1, l2, at, headward.clone().add(new Vector3(0, -0.3, 0)), low); aim(side, holds.E, holds.W);
  const thigh = rig.capsules.find(c => c.segment === `thigh${rests}`), leg = [s[`leg${rests}`], s[`knee${rests}`]] as const;
  if (leg[0] >= 0 && leg[1] >= 0) { const on = fk.pos[leg[0]].clone().lerp(fk.pos[leg[1]], 0.72); on.y += (thigh?.radius ?? rig.height * 0.045) + rig.height * 0.02; const free = bendTo(fk.pos[other.a], other.l1, other.l2, on, headward.clone().multiplyScalar(-1).add(new Vector3(0, -0.2, 0)), low); aim(rests, free.E, free.W); }
  return local;
}
/** Her upper shoulder too high for that hand to reach the floor as she sits on her hip: it waits on her leg this much longer (progress), and is down as she comes near it; held out at once it hung in the air. */
const LATE = 0.17;
/** Where her other hand holds her: where it will lie, or as far that way as it reaches from where she sits on her hand; beside the first, never on it. */
function resting(rig: SleepRig, end: Fk, onHand: Fk, side: 'Left' | 'Right', first: Vector3, headward: Vector3, front: Vector3): Planted | null {
  const { a, e, w, l1, l2 } = arms(rig, side); if (a < 0 || e < 0 || w < 0) return null;
  const S = onHand.pos[a], later = LATE * smoother(((S.y - first.y) / (l1 + l2) - 0.82) / 0.16), at = end.pos[w].clone().setY(first.y), under = S.clone().setY(first.y).addScaledVector(front, (l1 + l2) * 0.2);
  for (let k = 0; k < 20 && at.distanceTo(S) > (l1 + l2) * 0.93; k++) at.lerp(under, 0.12);
  const off = at.clone().sub(first), room = rig.height * 0.075; if (off.length() < room) at.copy(first).addScaledVector(off.lengthSq() > 1e-9 ? off.normalize() : headward.clone().negate(), room);
  return { side, at, out: headward.clone().multiplyScalar(-0.8).addScaledVector(front, 0.2).normalize(), fingers: front.clone().addScaledVector(headward, 0.35).normalize(), front: front.clone(), later };
}

/** That arm of a pose laid along two directions of the floor's own space, whatever the rest of her does. */
function layArm(rig: SleepRig, pose: { local: Map<number, Quaternion>; offset: Vector3 }, side: 'Left' | 'Right', upper: Vector3, fore: Vector3): void {
  const { local } = pose;
  for (const slot of [`armTwist${side}`, `wristTwist${side}`, `wrist${side}`] as const) if (rig.slot[slot] >= 0) local.delete(rig.slot[slot]);
  for (const [name, to] of [[`arm${side}`, upper], [`elbow${side}`, fore]] as const) {
    const i = rig.slot[name], rest = rig.restDir[name]; if (i < 0 || !rest) continue;
    const parent = forward(rig, local, pose.offset).rot[rig.bones[i].parent];
    local.set(i, new Quaternion().setFromUnitVectors(rest, to.clone().normalize().applyQuaternion(parent.clone().invert())));
  }
}

/** How much of her weight is on that hand at progress `p`: 0 it is where the pose has it, 1 it stands on the floor. */
export const leansOn = (p: number, [on, own]: readonly [readonly [number, number], readonly [number, number]] = [DOWN.reach, DOWN.let]): number => smoother((p - on[0]) / (on[1] - on[0])) * (1 - smoother((p - own[0]) / (own[1] - own[0])));
/** The same of her other hand. */
export const restsOn = (p: number, later = 0): number => leansOn(p, [[DOWN.other[0] + later, DOWN.other[1] + later], DOWN.stays]);

type Touch = (index: number, bone: Bone) => void;
/** Turns a bone in the world by the turn from `from` to `to`. */
export function swing(rig: SleepRig, i: number, from: Vector3, to: Vector3, touch: Touch): void {
  const { bone } = rig.bones[i]; touch(i, bone);
  const q = bone.parent!.getWorldQuaternion(new Quaternion());
  bone.quaternion.premultiply(q.clone().invert().multiply(new Quaternion().setFromUnitVectors(from.normalize(), to.normalize())).multiply(q)); bone.updateWorldMatrix(false, true);
}
/** Between the poses on the way neither arm goes down through the floor: an elbow or a hand that would is held up on it (by how much: progress `p`; both ends of the way are clear by themselves). `stands`: how much that hand already stands on it (standOn keeps its elbow clear): kept off it a little more, she leaned on a hand in the air. */
export function armsAboveFloor(rig: SleepRig, p: number, weight: number, front: Vector3, touch: Touch, stands: { readonly [S in 'Left' | 'Right']?: number } = {}): void {
  let by = 0; const most = weight * smoother((p - 1) / 0.15) * (1 - smoother((p - 1.86) / 0.14)); if (!(most > 1e-4)) return;
  const mesh = rig.mesh; mesh.updateMatrixWorld(true);
  const size = mesh.getWorldScale(new Vector3()).x * rig.height, floor = mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y + size * 0.012, at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3());
  const up = (v: Vector3) => { v.y += (-softMin([-v.y, -floor], size * 0.02) - v.y) * by; return v; }, ahead = front.clone().applyQuaternion(mesh.getWorldQuaternion(new Quaternion()));
  for (const name of ['Left', 'Right'] as const) {
    const arm = rig.slot[`arm${name}`], elbow = rig.slot[`elbow${name}`], wrist = rig.slot[`wrist${name}`]; by = most * (1 - (stands[name] ?? 0)); if (arm < 0 || elbow < 0 || !(by > 1e-4)) continue;
    const S = at(arm), E = at(elbow), W = wrist >= 0 ? at(wrist) : null;
    if (Math.min(E.y, W?.y ?? E.y) > floor + size * 0.2) continue;
    swing(rig, arm, E.clone().sub(S), up(E.clone()).sub(S), touch);
    if (W) { const e = at(elbow); swing(rig, elbow, at(wrist).sub(e), ((was: number) => up(W).addScaledVector(ahead, W.y - was))(W.y).sub(e), touch); } // out before her as much as up: one pointing straight down has no way of its own to come up
  }
}
/** See standOn: a side shorter than this (of 1) counts for less and less. */
const EDGE = 0.4, ROUND = 0.5, AHEAD = 0.8;
/** The hand held where it stands (the figure's own space of `rig.mesh`), by `weight`; `touch` hears each bone before it is written. */
export function standOn(rig: SleepRig, hand: Planted, weight: number, touch: (index: number, bone: Bone) => void): void {
  const slot = (name: string) => rig.slot[`${name}${hand.side}` as SleepSlot], arm = slot('arm'), elbow = slot('elbow'), wrist = slot('wrist');
  if (!(weight > 1e-4) || arm < 0 || elbow < 0) return;
  const mesh = rig.mesh; mesh.updateMatrixWorld(true);
  const turned = mesh.getWorldQuaternion(new Quaternion()), size = mesh.getWorldScale(new Vector3()).x, S = rig.bones[arm].bone.getWorldPosition(new Vector3());
  const l1 = rig.bones[elbow].rest.distanceTo(rig.bones[arm].rest) * size, l2 = (wrist >= 0 ? rig.bones[wrist].rest.distanceTo(rig.bones[elbow].rest) : l1 / size * 0.9) * size;
  const W = mesh.localToWorld(hand.at.clone()), floor = mesh.localToWorld(new Vector3(0, rig.floorY + rig.height * 0.024, 0)).y, out = hand.out.clone().applyQuaternion(turned);
  const axis = W.clone().sub(S), near = Math.abs(l1 - l2) + 0.12 * (l1 + l2);
  // Never quite straight, never folded up: at either end an elbow opens and shuts endlessly fast.
  const far = -softMin([-softMin([axis.length(), 0.975 * (l1 + l2)], 0.02 * (l1 + l2)), -near], 0.02 * (l1 + l2)); axis.normalize();
  const along = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), across = Math.sqrt(Math.max(0, 1 - along * along)), foot = S.clone().addScaledVector(axis, l1 * along);
  // Her elbow as low as it goes on the side she goes down to, but on the floor, not in it.
  // (A side the arm itself comes to point along is no side: it shrinks to nothing there instead of turning over.)
  const side = (v: Vector3) => v.divideScalar(Math.max(EDGE, v.length())), flat = side(out.addScaledVector(axis, -out.dot(axis))), sunk = side(new Vector3(0, -1, 0).addScaledVector(axis, axis.y)), r = l1 * across;
  const R = Math.hypot(flat.y, sunk.y), over = R > 1e-6 && r > 1e-6 ? (foot.y - floor) / r / R : 0;
  // Eased in: where that round just touches the floor its side came up at once. And wholly clear of it (over 1) the floor asks for nothing: its angle means nothing on an arm straight down.
  const level = R > 1e-6 && r > 1e-6 ? Math.atan2(sunk.y, flat.y) + Math.acos(clamp(-softMin([1, over], 0.15), -1, 1)) - softMin([0, 1 - over], 0.15) : 0;
  const a = softMin([SINK, level], 0.12), E = foot.addScaledVector(flat, r * Math.cos(a)).addScaledVector(sunk, r * Math.sin(a));
  // From where the pose has her elbow and wrist to there, as places: turned bone by bone toward it by `weight`, an arm half a turn off snapped over.
  const E0 = rig.bones[elbow].bone.getWorldPosition(new Vector3()), W0 = wrist >= 0 ? rig.bones[wrist].bone.getWorldPosition(new Vector3()) : null, goal = S.clone().addScaledVector(axis, far);
  const round = hand.front.clone().applyQuaternion(turned).multiplyScalar(4 * weight * (1 - weight) * ROUND * l1);
  const E1 = E0.clone().lerp(E, weight).add(round).sub(S).setLength(l1).add(S);
  swing(rig, arm, E0.clone().sub(S), E1.clone().sub(S), touch);
  // Her forearm as a direction, round before her the more the further it has to turn: from about opposite the shortest way round is a different one each frame, and a straight line between the two places runs through her elbow; it flicked over.
  if (W0) {
    const ahead = hand.front.clone().applyQuaternion(turned), from = W0.clone().sub(E0).normalize(), on = goal.clone().sub(E1).normalize(), to = from.clone().lerp(on, weight).addScaledVector(ahead, 4 * weight * (1 - weight) * Math.max(ROUND, 1 - from.dot(on)) * AHEAD);
    swing(rig, elbow, rig.bones[wrist].bone.getWorldPosition(new Vector3()).sub(E1), ahead.clone(), touch); swing(rig, elbow, ahead, to, touch);
  }
  if (wrist >= 0) layHand(rig, hand.side, hand.fingers.clone().applyQuaternion(turned), new Vector3(0, -1, 0), weight, touch);
}
