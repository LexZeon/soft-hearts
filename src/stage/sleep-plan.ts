/**
 * The way she goes from standing to sleeping, as a plan the sleep body follows (sleep-body.ts, split off 2026-12-25): every bone's place kneeling and
 * lying, the poses in between (sleep-way-down.ts), and how high her centre is so that the lowest of her stays on the floor. Pure: rig in, places out.
 */
import { Quaternion, Vector3 } from 'three';
import { forward, posedPoint, SINKS, type SleepRig } from './sleep-postures';
import { legEndsOf, lowOf } from './sleep-cloth';
import type { SleepCandidate } from './sleep-framing';
import { glide, ON_KNEE, ON_KNEE_SKIRT, shares, wayDown, type WayDown } from './sleep-way-down';
import { wayToDesk } from './sleep-desk-way';
import { thingsBetween } from './sleep-shift';

export const SLEEP_BODY_MOTION = Object.freeze({
  /** Rounded corner of the path at the seiza waypoint (progress units). */
  corner: 0.35,
  /** Getting up passes the seiza waypoint this far (progress) before heading for standing. */
  waypointPass: 0.18,
  /** Where a pose change routes back to before the new plan cross-fades in (progress). */
  routeTo: 0.6,
  /** Plan cross-fade seconds. */
  crossfade: 1.6,
  /** Yield weight: out (a higher owner arrived) and back in, seconds. */
  yieldOut: 1.4, yieldIn: 2,
  /** How often (s) the pose choice is re-checked while engaged and nothing changed. */
  recheckS: 3,
  /** Micro-awake head lift (rad: neck, head; negative lifts) and its seconds. */
  liftNeck: -0.09, liftHead: -0.06, liftSeconds: 0.9,
  /** Ground-contact table step (progress units). */
  tableStep: 0.05,
});

/** ∫₀ᵘ smoothstep: the corner's shape (its slope eases from 0 to 1 with zero curvature change at both ends: C²). */
const cornerShape = (u: number) => u * u * u - u * u * u * u / 2;
/** C² ramp 0..1 over p 0..1 with the corner at 1 rounded over ±r (weight toward the seiza waypoint). */
export function towardWaypoint(p: number, r = SLEEP_BODY_MOTION.corner): number {
  if (p <= 0) return 0;
  if (p < 1 - r) return p;
  if (p > 1 + r) return 1;
  return p - 2 * r * cornerShape((p - (1 - r)) / (2 * r));
}
/** C² ramp 0..1 over p 1..2 with the corner at 1 rounded over ±r (weight toward the final pose). */
export function towardPose(p: number, r = SLEEP_BODY_MOTION.corner): number {
  const x = p - 1;
  if (x <= -r) return 0;
  if (x >= 1) return 1;
  if (x < r) return 2 * r * cornerShape((x + r) / (2 * r));
  return x;
}

export interface Plan {
  candidate: SleepCandidate;
  /** Bone index → [waypoint, final] local rotation (center included). */
  rot: Map<number, [Quaternion, Quaternion]>;
  wpOffset: Vector3;
  finalOffset: Vector3;
  /** Extra center height (model units) per progress step, so the lowest body point stays on the floor in between. */
  ground: Float32Array;
  /** I-308: a night's own way to lie is reached in stages (sleep-way-down.ts); absent: straight from kneeling to the pose. */
  down?: WayDown | null;
  /** What was shown as another plan came in the middle of a cross-fade: `from` as far as `m` toward this one. */
  mixed?: { from: Plan; to: Plan; m: number };
}
/** One bone, or her centre, along a plan's way at progress `p` from where the frame has it: `q` and `v` are turned and moved there. */
export function along(plan: Plan, p: number, i: number, q: Quaternion): Quaternion {
  if (plan.mixed) { const other = along(plan.mixed.from, p, i, q.clone()); along(plan.mixed.to, p, i, q); return other.slerp(q, plan.mixed.m); }
  if (!plan.down) { const keys = plan.rot.get(i); return keys ? q.slerp(keys[0], towardWaypoint(p)).slerp(keys[1], towardPose(p)) : q; }
  let flip = 1;
  shares(p, plan.down.keys.length).forEach((share, k) => { const to = plan.down!.keys[k].local.get(i) ?? IDENTITY; if (k) glide(q, to, share, flip); else if (q.slerp(to, share).dot(to) < 0) flip = -1; });
  return q;
}
export function alongAt(plan: Plan, p: number): Vector3 {
  if (plan.mixed) return alongAt(plan.mixed.from, p).lerp(alongAt(plan.mixed.to, p), plan.mixed.m);
  if (!plan.down) return new Vector3().lerp(plan.wpOffset, towardWaypoint(p)).lerp(plan.finalOffset, towardPose(p));
  return shares(p, plan.down.keys.length).reduce((v, share, k) => v.lerp(plan.down!.keys[k].offset, share), new Vector3());
}
const IDENTITY = new Quaternion();
export const staged = (plan: Plan): boolean => !!plan.down || !!plan.mixed;

/** The plan as currently shown (mid cross-fade included), frozen, so a second change also starts from what is seen. */
export function blended(to: Plan, from: Plan | null, m: number): Plan {
  if (!from || m >= 1) return to;
  const candidate = { ...to.candidate, placed: { ...to.candidate.placed, ...thingsBetween(from.candidate.placed, to.candidate.placed, m) } };
  if (staged(from) || staged(to)) return { ...to, candidate, down: null, mixed: { from, to, m }, ground: to.ground.map((g, k) => from.ground[k] + (g - from.ground[k]) * m) };
  const rot = new Map<number, [Quaternion, Quaternion]>();
  for (const [i, [w, f]] of to.rot) {
    const old = from.rot.get(i);
    rot.set(i, old ? [old[0].clone().slerp(w, m), old[1].clone().slerp(f, m)] : [w.clone(), f.clone()]);
  }
  const ground = to.ground.map((g, k) => (from.ground[k] ?? g) + (g - (from.ground[k] ?? g)) * m);
  return { candidate, rot, wpOffset: from.wpOffset.clone().lerp(to.wpOffset, m), finalOffset: from.finalOffset.clone().lerp(to.finalOffset, m), ground };
}

/** Catmull-Rom on the ground table (C¹ in p, so the center's height has no kinks). */
export function groundAt(table: Float32Array, p: number): number {
  const step = SLEEP_BODY_MOTION.tableStep, n = table.length;
  if (!n) return 0;
  const x = Math.min(n - 1, Math.max(0, p / step)), i = Math.min(n - 2, Math.floor(x)), t = x - i;
  const p0 = table[Math.max(0, i - 1)], p1 = table[i], p2 = table[Math.min(n - 1, i + 1)], p3 = table[Math.min(n - 1, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/** The plan for a candidate: waypoint/final rotations per bone and the ground table along the path (rest as the base). */
export function buildPlan(rig: SleepRig, candidate: SleepCandidate): Plan {
  const rot = new Map<number, [Quaternion, Quaternion]>();
  const wp = candidate.waypoint, fin = candidate.placed;
  for (const i of new Set([...wp.local.keys(), ...fin.local.keys()])) rot.set(i, [wp.local.get(i)?.clone() ?? new Quaternion(), fin.local.get(i)?.clone() ?? new Quaternion()]);
  const steps = Math.round(2 / SLEEP_BODY_MOTION.tableStep), ground = new Float32Array(steps + 1);
  const local = new Map<number, Quaternion>(), offset = new Vector3(), point = new Vector3();
  const down = !candidate.style ? null : fin.kind === 'desk' ? wayToDesk(rig, fin, wp, candidate.style, rig.skirt ? ON_KNEE_SKIRT : ON_KNEE) : wayDown(rig, fin, wp, candidate.style, candidate.line), plan: Plan = { candidate, rot, wpOffset: down ? down.keys[1].offset : wp.centerOffset.clone(), finalOffset: fin.centerOffset.clone(), ground, down };
  const ends = down ? legEndsOf(rig) : null, skip = (segment: string) => segment === 'head' || (down && /Arm|^forearm|^hand/.test(segment)) || (fin.kind === 'desk' && /^(forearm|hand)/.test(segment));
  for (let k = 0; k <= steps; k++) {
    const p = k * SLEEP_BODY_MOTION.tableStep, a = towardWaypoint(p), c = towardPose(p);
    for (const [i, [w, f]] of rot) local.set(i, down ? along(plan, p, i, new Quaternion()) : new Quaternion().slerp(w, a).slerp(f, c));
    if (down) offset.copy(alongAt(plan, p)); else offset.set(0, 0, 0).lerp(wp.centerOffset, a).lerp(fin.centerOffset, c);
    const fk = forward(rig, local, offset);
    const lows: number[] = [], heel = fin.kind === 'lie' ? towardPose(p) : 0;
    for (const cap of rig.capsules) {
      if (skip(cap.segment)) continue;
      lows.push(lowOf(cap, posedPoint(rig, fk, cap.bone, cap.a, point).y, posedPoint(rig, fk, cap.bone, cap.b, point).y, ends, heel));
    }
    // The foot she stands on while her other knee goes down: its heel is lower than any capsule of her leg.
    if (down && p < 1) for (const side of ['Left', 'Right'] as const) { const i = rig.slot[`ankle${side}`]; if (i >= 0) lows.push(posedPoint(rig, fk, i, new Vector3(rig.bones[i].rest.x, rig.floorY, rig.bones[i].rest.z), point).y + rig.height * (SINKS + 0.4 * Math.max(0, p - 0.8))); }
    // In between: the lowest point back on the floor (up or down). Standing is her own stance: its small residual (the
    // placements keep a hair of clearance) fades out as she leaves it.
    const floor = rig.floorY + rig.height * (down ? SINKS : 0.004); // on a night of her own she rests with her weight, all the way down as at the end of it
    ground[k] = floor - Math.min(...lows);
  }
  const standing = ground[0];
  for (let k = 0; k <= steps; k++) ground[k] -= standing * (1 - towardWaypoint(k * SLEEP_BODY_MOTION.tableStep));
  // The lowest point switches between contacts (feet, knees, hips): smooth the table so the height has no kinks, ends kept.
  for (let pass = 0; pass < 3; pass++) {
    const copy = ground.slice();
    for (let k = 1; k < steps; k++) {
      const at = (j: number) => copy[Math.min(steps, Math.max(0, j))];
      ground[k] = (at(k - 2) + 4 * at(k - 1) + 6 * at(k) + 4 * at(k + 1) + at(k + 2)) / 16;
    }
  }
  ground[0] = 0; ground[steps] = 0;
  return plan;
}
