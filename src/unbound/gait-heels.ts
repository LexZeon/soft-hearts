/**
 * Her heels off the floor while a foot stays planted: the roll about its toes (walking past it, tiptoe, a hop's push and landing),
 * and what that lifts her ankle by. The engine (./gait) calls rollPlantedFeet after its feet have moved.
 */
import { extraHeelLift } from './shoe-lift';
import type { Point2 } from './balance';
import type { FootState, GaitBody, ToeLever } from './gait-types';
import { HEEL_FROM_M, HEEL_FULL_M, HEEL_MAX, HEEL_SPEED_MPS, LAND_ROLL_S, TOE_LAND_S } from './gait-tuning';

const smooth = (a: number, b: number, u: number) => { const t = Math.min(1, Math.max(0, (u - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Foot `i`'s lever about its toe (T-717: its own; a model with longer right toes rolls its right foot about them). */
export function toeOf(body: GaitBody, i: 0 | 1): ToeLever { return body.toes?.[i] ?? body.toe; }
/** How much higher an ankle is when its foot is rolled `pitch` (rad) about the toe (m). */
export function liftAt(toe: ToeLever, pitch: number): number { const { forward: f, drop: d } = toe; return d * Math.cos(pitch) + f * Math.sin(pitch) - d; }
/** The roll about the toe (rad) that lifts the ankle by `lift` (m): d·cos p + f·sin p − d = lift. */
function pitchForLift(toe: ToeLever, lift: number): number {
  const { forward: f, drop: d } = toe, r = Math.hypot(f, d), phi = Math.atan2(f, d);
  if (!(r > 1e-6)) return 0; // a toe IK that sits on its ankle has no lever to roll about: 0/0 was NaN in x, z, lift and pitch
  return Math.max(0, phi - Math.acos(Math.min(1, Math.max(-1, (lift + d) / r))));
}

/** What the roll reads of her now; `feet` is written. */
export interface HeelView {
  body: GaitBody;
  heading: number;
  vx: number; vz: number;
  /** Her hips above standing in a hop's push or landing (m), else 0; `hopping`: a hop is in progress at all. */
  hopLift: number; hopping: boolean;
  anchors: readonly [{ x: number; z: number; yaw: number } | null, { x: number; z: number; yaw: number } | null];
  feet: readonly [FootState, FootState];
  /** Where foot `i`'s hip is on the floor. */
  hip(i: 0 | 1): Point2;
  time: number; landedAt: readonly [number, number];
  walkWeight: number; tiptoe: number; tiptoeLift: number;
  /** The heel of a leg that hangs loose as she stands (rad). */
  loose: readonly [number, number]; looseAt: readonly [number, number];
}
/** A foot at (x, z, lift) with its heel that far up besides (rad, about its toes): a loose leg's step lands on them, it is not put down flat and lifted again. */
export function looseFoot(body: GaitBody, i: 0 | 1, foot: FootState, pitch: number): void {
  if (!(pitch > 1e-5)) return;
  const toe = toeOf(body, i), along = toe.forward - (toe.forward * Math.cos(pitch) - toe.drop * Math.sin(pitch)), lift = liftAt(toe, pitch), sole = body.shoeRoll?.[i];
  foot.x += Math.sin(foot.yaw) * along; foot.z += Math.cos(foot.yaw) * along; foot.pitch += pitch;
  foot.lift += lift + (sole ? smooth(0, 0.06, pitch) * extraHeelLift(sole, body.ankleHeight, pitch, lift) : 0);
}

/**
 * Heel-off: a planted foot that her hips have passed rolls onto its toes (Codex c228 §4: "抬跟阶段只有前掌接触"), so the
 * trailing leg keeps its reach instead of her hips having to drop. The toe point stays exactly where it was; the pitch is a
 * smooth function of how far behind the hip the foot is (and of how much she is walking), so it never jumps.
 */
export function rollPlantedFeet(her: HeelView): void {
  const heading = her.heading, fx = Math.sin(heading), fz = Math.cos(heading);
  // Lapwing showcase round 8: heel-off belongs to walking forward. A step back (facing the viewer, moving away) lands its foot
  // behind her hips — the foot leading the way, not one her hips have passed — and the rule used to roll it onto its toes the
  // instant it touched down: the ankle jumped ~20° in one frame. Now the roll scales with how much she is moving forward (her
  // velocity along her facing; it is smooth, so this never jumps), and a foot that has just landed eases into any roll it has.
  const speed = Math.hypot(her.vx, her.vz);
  const forwardness = clamp((her.vx * fx + her.vz * fz) / Math.max(speed, HEEL_SPEED_MPS), 0, 1);
  // U2 E2: in a hop's push and landing, with her hips above standing, her ankles rise with them (onto her toes).
  const hopLift = her.hopLift;
  for (const i of [0, 1] as const) {
    const anchor = her.anchors[i], foot = her.feet[i];
    if (!anchor || foot.phase !== 'planted') continue;
    const toe = toeOf(her.body, i), { forward: f, drop: d } = toe;
    const hip = her.hip(i);
    const behind = -((anchor.x - hip.x) * fx + (anchor.z - hip.z) * fz);
    const landed = smooth(0, LAND_ROLL_S, her.time - her.landedAt[i]);
    const heel = HEEL_MAX * smooth(HEEL_FROM_M, HEEL_FULL_M, behind) * her.walkWeight * forwardness * landed;
    const toes = her.tiptoe > 0 ? pitchForLift(toe, her.tiptoeLift) * smooth(0, TOE_LAND_S, her.time - her.landedAt[i]) : 0;
    const loose = her.loose[i] > 1e-5 ? her.loose[i] * (1 - her.walkWeight) * smooth(0, TOE_LAND_S, her.time - her.looseAt[i]) : 0, rolled = Math.max(heel, loose);
    const pitch = Math.max(rolled, toes, hopLift ? pitchForLift(toe, hopLift) : 0);
    // Rotating the foot about its toe by `pitch`: the ankle rises and comes forward along the foot's own direction.
    const along = f - (f * Math.cos(pitch) - d * Math.sin(pitch));
    const ax = Math.sin(anchor.yaw), az = Math.cos(anchor.yaw);
    foot.x = anchor.x + ax * along; foot.z = anchor.z + az * along;
    foot.lift = d * Math.cos(pitch) + f * Math.sin(pitch) - d;
    const sole = her.body.shoeRoll?.[i];
    if (sole && rolled > toes && !her.hopping) {
      // Fade out as tiptoeing takes ownership. Keep the horizontal anchor and stride clock.
      const share = smooth(0, loose > heel ? 0.06 : Math.min(0.06, rolled), rolled - toes);
      foot.lift += share * extraHeelLift(sole, her.body.ankleHeight, pitch, foot.lift);
    }
    foot.pitch = pitch; foot.yaw = anchor.yaw;
  }
}
