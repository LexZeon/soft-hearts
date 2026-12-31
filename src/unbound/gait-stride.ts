/**
 * Codex T-871 / T-874 / T-877 (docs/claude/2026-12-14-codex-t877-speed-change-steps.md): how a walking step is planned when her
 * speed changes under way, and which foot is urgent. Pure (no Three.js); gait.ts asks it at each step decision.
 *
 * Before: a step's timing (when to step, how long the swing lasts, how far ahead the foot lands) came from the speed she was ASKED
 * for, while the landing point came from the speed she HAD. Slowed from 0.70 to 0.45 m/s under way, her body still moved at ~0.68
 * for a while, so a foot landed ~1.5 strides ahead (0.68 m/s × a lead time planned for 0.45) after a long swing; the rear foot was
 * then dragged behind, and the front foot, out of "comfortable reach" of its place, was scored urgent and stepped AGAIN: two or
 * three steps of the same foot while the other stayed behind, and the leg-reach guard pressed her hips down (up to ~600 mm).
 *
 * Now one pace plans the stride: the speed she is asked for, reached no faster than her body reaches it (the same spring as her
 * velocity), and never below the speed she has. Asked for a constant speed it IS that speed, so every frame of a steady walk is
 * as before; under a change it follows her body, so the stride is re-planned from where she is, not from the old or the new wish.
 * And a foot ahead of her hips while she walks is never urgent for being far: her hips are coming to it; only the part of its
 * offset her walking does not undo (behind, or across) makes it step "now".
 */
import { Spring, type SpringSpec } from './dynamics';

/** The speed her stride is planned for (m/s). */
export class StridePace {
  private readonly wish: Spring;
  constructor(spec: SpringSpec, start: number) { this.wish = new Spring(spec, start); }
  /** With her velocity springs (a brisk step re-plans as fast as her body changes speed). */
  retune(spec: SpringSpec): void { this.wish.retune(spec); }
  /**
   * One sub-step toward `wish`. Not under way (no travel, no speed, no foot in the air) the plan takes the wish at once: a walk that
   * starts at a new speed plans for it from the first step, exactly as before.
   */
  advance(h: number, wish: number, underWay: boolean): void {
    const w = this.wish;
    if (!underWay || (w.target === wish && !w.moving(1e-6))) { if (w.value !== wish || w.target !== wish) w.reset(wish); return; }
    w.target = wish; w.advance(h);
  }
  /** The pace for a body moving at `speed` (m/s): the eased wish, or her own speed when she is still faster. */
  pace(speed: number): number { return Math.max(this.wish.value, speed); }
}

export interface FootOffset {
  /** The foot's offset from its place under her hips (m, world floor). */
  ex: number; ez: number;
  /** Which side the foot is on: 1 left, -1 right (for the outward relief while she walks forward; absent: none). */
  side?: number;
}

/**
 * How urgent a planted foot is, from its offset alone (yaw is the caller's). `walk` is how her stride lies while she walks
 * (strideFrame), null when she stands or turns on the spot. Returns the step score (over 1: step) and the reach error that may force
 * a step now: while walking, only the part of the offset that her walking will not take back (behind her, or across).
 *
 * C-560: walking forward, a foot off its place to its own outer side (a wider base) is half as urgent as one off toward her middle:
 * a wide foot holds her up and blocks nothing, while a foot under her or past her middle is in the other foot's way (it may not cross
 * over). When her hips swing sideways in a fast turn, both feet end up off to the side she turns away from; judged evenly, the outer
 * foot that had just been put down scored as high as the inner one and stepped again (real Gene, 24 fps: guard press 44 mm).
 * The reach error is the whole offset: a foot out of reach is out of reach whichever side it is on.
 */
export function footUrgency(o: FootOffset, threshold: number, walk: StrideFrame | null): { score: number; error: number; stale: number } {
  const error = Math.hypot(o.ex, o.ez);
  if (!walk) return { score: error / threshold, error, stale: error };
  const behind = -(o.ex * walk.ux + o.ez * walk.uz), lateral = o.ex * walk.uz - o.ez * walk.ux, across = Math.abs(lateral);
  const outward = walk.facing && o.side ? Math.max(0, lateral * o.side) : 0;
  return { score: (Math.max(0, behind) + across - outward * OUTWARD_RELIEF) / threshold, error, stale: Math.hypot(Math.max(0, behind), across) };
}
const OUTWARD_RELIEF = 0.5;

/**
 * C-560 (docs/claude/2026-12-14-codex-t877-speed-change-steps.md): the direction a planted foot's offset is judged in is the one her
 * stride is laid out in. Walking forward to somewhere (travelling, moving along her facing), that is her facing (`facing`): each
 * foot's place is under her hips in her body's frame and its lead lies ahead along her facing. Her velocity is not that frame in a
 * turn: her velocity springs swing toward a new goal faster than her heading (1.2–2 Hz against 0.55 Hz), so judged along her
 * velocity, a foot just put down ahead of her read as "across" her way and was stepped again, the other foot left behind past its
 * reach (DeepSeek C-560 #6). Otherwise (side or back steps without turning, a reversal, braking past a goal behind her) the stride
 * follows her velocity. null: she stands or turns on the spot (any offset counts).
 */
export interface StrideFrame { ux: number; uz: number; facing?: boolean }
export function strideFrame(vx: number, vz: number, heading: number, travelling: boolean, walking: boolean): StrideFrame | null {
  const speed = Math.hypot(vx, vz);
  if (!walking || !(speed > 0.03)) return null;
  const fx = Math.sin(heading), fz = Math.cos(heading);
  return travelling && vx * fx + vz * fz > 0 ? { ux: fx, uz: fz, facing: true } : { ux: vx / speed, uz: vz / speed };
}

/**
 * C-560: how far along her motion her hips will still go before they stop (m): the goal, or, when the goal is nearer than she can
 * stop (set at or behind her), the shortest stop her body can make (`coast`, the velocity springs' remaining travel). A step is
 * planned to where she will be: its predicted root and its lead never pass that point, so the last steps of a stop land under her
 * hips where she comes to rest (feet together), not where she would be had she kept walking. Infinity: nothing to stop at.
 */
export function stopAhead(root: { x: number; z: number }, v: { x: number; z: number }, goal: { x: number; z: number }, coast: { x: number; z: number }): number {
  const speed = Math.hypot(v.x, v.z);
  if (!(speed > 1e-6)) return Infinity;
  const ux = v.x / speed, uz = v.z / speed;
  return Math.max(0, (goal.x - root.x) * ux + (goal.z - root.z) * uz, coast.x * ux + coast.z * uz);
}

/**
 * I-192 / I-203 (docs/claude/2026-12-14-i192-arrival-after-gait.md): the speed cap of a short move she makes without turning to it (nearer
 * than the walk's start distance). A side or back step stays a side or back step (`sideMax`). A brisk move (GaitKnobs.brisk: only a close
 * moment's step in asks for one) toward where she faces is the storyboard's "one quick step in": up to the speed asked, by how much of the way
 * lies ahead of her (cos² of the angle between her facing and the way: straight ahead all of it, a quarter turn off none of it). Not brisk:
 * exactly `min(speed, sideMax)`, as before.
 */
export function shortMoveCap(speedMps: number, sideMax: number, brisk: boolean, way: { x: number; z: number }, heading: number): number {
  const side = Math.min(speedMps, sideMax), d = Math.hypot(way.x, way.z);
  if (!brisk || !(speedMps > side) || !(d > 1e-9)) return side;
  const ahead = Math.max(0, (way.x * Math.sin(heading) + way.z * Math.cos(heading)) / d);
  return side + (speedMps - side) * ahead * ahead;
}

const MIN_FOOT_GAP_M = 0.09;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * C-571 (docs/claude/2026-12-14-codex-t877-speed-change-steps.md, "DeepSeek C-571 复核"): a foot never goes across the other one.
 * `p` moved out to its own side (`side`: +1 left, −1 right of a body facing `yaw`) until it is MIN_FOOT_GAP_M clear of `other`.
 * The landing plan puts a foot there, so a planted foot is judged against the same place: with a narrow stance a foot pushed out by
 * an out-of-place partner was otherwise read as off its place the moment it landed, and stepped again (the same foot twice).
 */
export function clearOf(p: { x: number; z: number }, other: { x: number; z: number }, yaw: number, side: 1 | -1): { x: number; z: number } {
  const lx = Math.cos(yaw), lz = -Math.sin(yaw), gap = side * ((p.x - other.x) * lx + (p.z - other.z) * lz);
  return gap < MIN_FOOT_GAP_M ? { x: p.x + lx * (MIN_FOOT_GAP_M - gap) * side, z: p.z + lz * (MIN_FOOT_GAP_M - gap) * side } : p;
}

/**
 * C-571: arriving (not travelling: her heading target is where she will face at rest) with at most this much turn left (rad), her
 * planted feet are judged against that facing with the standing yardstick. A foot put down following her still-turning heading was
 * within the walking tolerance (0.3 rad) but over the standing one (0.17) once her heading finished turning, so it stepped again a
 * third to half a second after she had stood still; judged so while she still steps, that step comes in turn with the others.
 */
export const ARRIVE_YAW = 0.3;
/**
 * C-571: arriving, a foot is put down turned this much (rad) on from her heading toward where she will face, so fewer squaring steps
 * are needed. No more: a foot landing turned past her hips twists the leg and the shoe's edge dips into the floor at touch-down,
 * before the sole correction can act (real Gene, sole-follow-gene braking: 1.10 mm at 0 and 0.05 rad, 1.51 at 0.08, 3.08 at 0.15).
 */
export const ARRIVE_LEAD = 0.05;
/** The facing she comes to rest in, when her feet are judged against it; null while she travels or has more turning to do. */
export function arrivalYaw(heading: { value: number; target: number }, travelling: boolean): number | null {
  return !travelling && Math.abs(wrap(heading.target - heading.value)) <= ARRIVE_YAW ? heading.target : null;
}

export interface LandingAsk {
  root: { x: number; z: number }; v: { x: number; z: number };
  /** Her heading now, where it is turning to, and how fast (rad/s). */
  heading: { value: number; target: number; velocity: { v: number } };
  /** Seconds until the foot lands; how far ahead of her hips (in seconds of her velocity) it lands. */
  remaining: number; leadS: number;
  /** How far from the point under its hip the foot can be placed (m); the other foot; +1 for her left foot, −1 for her right. */
  reach: number; other: { x: number; z: number }; side: 1 | -1;
  /** The foot's home for a root at (x, z) facing `yaw`; `forward` = 0: the point under its hip. */
  home(x: number, z: number, yaw: number, forward?: number): { x: number; z: number };
  /** C-560: how far along her motion her hips still go before they stop (stopAhead); absent: as far as she walks. */
  stop?: number;
  /** C-571: she is arriving (not travelling): the foot turns on toward where she will face, up to ARRIVE_LEAD past her heading. */
  arriving?: boolean;
}

/** Where a foot should land if it lands `remaining` seconds from now (moved from gait.ts, T-877; C-560: no further than her stop). */
export function landingPoint(a: LandingAsk): { x: number; z: number; yaw: number } {
  const { v, heading } = a;
  // Her travel until the foot lands, then its lead, are along her velocity: neither goes past where she stops. Far from a stop both
  // factors are exactly 1, so a walk is laid out exactly as before.
  const travel = Math.hypot(v.x, v.z) * a.remaining, stop = a.stop ?? Infinity;
  const k = travel > stop ? stop / travel : 1, room = stop - travel * k, lead = Math.hypot(v.x, v.z) * a.leadS;
  const leadK = lead > room ? room / lead : 1;
  const px = a.root.x + v.x * a.remaining * k, pz = a.root.z + v.z * a.remaining * k;
  const turn = wrap(heading.target - heading.value);
  const ahead = heading.velocity.v * a.remaining;
  let yaw = heading.value + (Math.sign(ahead) === Math.sign(turn) ? Math.sign(turn) * Math.min(Math.abs(ahead), Math.abs(turn)) : 0);
  // C-571: arriving, the foot takes up to ARRIVE_LEAD more of the turn left; with more than ARRIVE_YAW still to turn that lead fades
  // to none by 2 × ARRIVE_YAW, so the plan never jumps as her heading turns.
  const rest = a.arriving ? wrap(heading.target - yaw) : 0, left = Math.abs(rest);
  yaw += Math.sign(rest) * Math.min(ARRIVE_LEAD, left <= ARRIVE_YAW ? left : Math.max(0, 2 * ARRIVE_YAW - left));
  const home = a.home(px, pz, yaw);
  let x = home.x + v.x * a.leadS * leadK, z = home.z + v.z * a.leadS * leadK;
  // Within reach of that hip at landing, and never across the other foot.
  const hip = a.home(px, pz, yaw, 0);
  const ox = x - hip.x, oz = z - hip.z, out = Math.hypot(ox, oz);
  if (out > a.reach) { x = hip.x + ox / out * a.reach; z = hip.z + oz / out * a.reach; }
  return { ...clearOf({ x, z }, a.other, yaw, a.side), yaw };
}

/**
 * I-192 / I-203 (docs/claude/2026-12-14-i192-arrival-after-gait.md): how far her root still travels toward the goal after her speed is told to
 * drop (m), so the brake starts that much early. Not brisk: her speed × `lookaheadS` (the 1.2 Hz velocity springs' lag), exactly as before. A
 * brisk step's springs are quicker (2 Hz) and lag less: there the springs' own coast along the way (Spring.coast) is used. The fixed lag braked a
 * quick step in about 10 cm short, and she crept the last few centimetres at 0.06 m/s for half a second: her toes, which wait until she stands
 * still, came late, and the hug's hold began with her face still 3 cm low (her mouth at the frame's bottom edge).
 */
export function brakeLag(brisk: boolean, v: { x: number; z: number }, coast: { x: number; z: number }, way: { x: number; z: number }, lookaheadS: number): number {
  if (!brisk) return Math.hypot(v.x, v.z) * lookaheadS;
  const d = Math.hypot(way.x, way.z);
  return d > 1e-9 ? Math.max(0, (coast.x * way.x + coast.z * way.z) / d) : 0;
}
