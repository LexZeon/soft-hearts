/**
 * Tool "grab": the spring under a pinched cheek (I-256, docs/claude/2026-11-28-i256-squishy-face-plan.md section 4; the feel is the sketch
 * page the user tried). Pure numbers, no three.js.
 *  - rubber(): how far the hand pulls it: tight at first, harder the farther, at most the limit;
 *  - GrabSpring: one damped spring toward that target, solved exactly (the target moves in a straight line within a frame), so 30, 60 and
 *    144 frames a second give the same motion for the same input, and no frame length can make it unstable;
 *  - shown(): what is drawn, under the limit whatever the spring does (a flicked release may swing it past).
 * Ideas from the "捏捏千咲" page (pull follows the hand, an elastic limit, rings back): read to understand, nothing copied (ACKNOWLEDGEMENTS.md).
 */
import type { DeformSpring } from '../../../../shared/stage/deform-tuning';

export type Vec3 = [number, number, number];
type ReadVec3 = readonly [number, number, number];

/** The hand must go this many limits away before the pull is ~76% of it (the sketch page's 1.25). */
const RUBBER_REACH = 1.25;
/** Drawn as it is up to this share of the limit, then eased into it. */
const SHOWN_KNEE = 0.9;
/** Toward the nose and into the face it gives only this much. */
export const INWARD = 0.25;
/** A held cheek without any drag: pinched a little outward and forward (shares of the head's width). */
export const PINCH_OUT = 0.015, PINCH_FRONT = 0.025;

/** How far something pulled `length` away goes: never past `limit`, ever harder. */
export function rubber(length: number, limit: number): number {
  return limit > 0 && length > 0 ? limit * Math.tanh(length / (limit * RUBBER_REACH)) : 0;
}

/** Her cheek's target for a hand at `hand` from the grabbed point (her frame: x her left, y up, z front; `side` 1 her left cheek). */
export function pullTarget(hand: ReadVec3, side: -1 | 1, headWidth: number, limit: number): Vec3 {
  if (![...hand, headWidth, limit].every(Number.isFinite) || !(headWidth > 0) || !(limit > 0)) return [0, 0, 0];
  const x = (hand[0] * side < 0 ? hand[0] * INWARD : hand[0]) + side * PINCH_OUT * headWidth;
  const z = (hand[2] < 0 ? hand[2] * INWARD : hand[2]) + PINCH_FRONT * headWidth;
  const length = Math.hypot(x, hand[1], z);
  if (!(length > 1e-12)) return [0, 0, 0];
  const k = rubber(length, limit) / length;
  return [x * k, hand[1] * k, z * k];
}

export class GrabSpring {
  readonly x: Vec3 = [0, 0, 0];
  readonly v: Vec3 = [0, 0, 0];
  private readonly target: Vec3 = [0, 0, 0];

  /** Zero, at rest, no impulse. */
  reset(): void { this.x.fill(0); this.v.fill(0); this.target.fill(0); }

  /** `jump`: the target is there at once (a press, a release); otherwise it moved there in a straight line during the frame. */
  step(dt: number, target: ReadVec3, spring: DeformSpring, jump: boolean): void {
    if (!Number.isFinite(dt) || dt <= 0 || !target.every(Number.isFinite)) return;
    for (let i = 0; i < 3; i++) {
      const from = jump ? target[i] : this.target[i];
      [this.x[i], this.v[i]] = springTo(this.x[i], this.v[i], from, target[i], spring, dt);
      this.target[i] = target[i];
    }
  }

  get size(): number { return Math.hypot(...this.x); }
  /** Still, for something `headWidth` wide (under a twentieth of a pixel on any window). */
  still(headWidth: number): boolean { return this.size < 2e-4 * headWidth && Math.hypot(...this.v) < 4e-3 * headWidth; }

  /** What is drawn: as it is below the knee, then eased into `limit`, never past it. */
  shown(limit: number): Vec3 { return limited(this.x, limit); }
}

/** A move as it is drawn under `limit`. */
export function limited(x: ReadVec3, limit: number): Vec3 {
  const size = Math.hypot(...x);
  if (!(size > 0) || !(limit > 0)) return [0, 0, 0];
  const u = size / limit, k = u <= SHOWN_KNEE ? 1 : (SHOWN_KNEE + (1 - SHOWN_KNEE) * Math.tanh((u - SHOWN_KNEE) / (1 - SHOWN_KNEE))) / u;
  return [x[0] * k, x[1] * k, x[2] * k];
}

/** One axis: x'' = ω²(g − x) − 2ζω x', with g going from `g0` to `g1` in a straight line over `dt`. Exact for any dt. */
export function springTo(x: number, v: number, g0: number, g1: number, spring: DeformSpring, dt: number): [number, number] {
  const w = 2 * Math.PI * spring.hz, z = spring.damping, slope = (g1 - g0) / dt, lag = 2 * z * slope / w;
  const y = x - (g0 - lag), u = v - slope; // the distance from the moving solution, and its speed
  const decay = Math.exp(-z * w * dt);
  let yt: number, ut: number;
  if (z < 1 - 1e-6) {
    const d = w * Math.sqrt(1 - z * z), b = (u + z * w * y) / d, c = Math.cos(d * dt), s = Math.sin(d * dt);
    yt = decay * (y * c + b * s);
    ut = decay * ((b * d - z * w * y) * c - (y * d + z * w * b) * s);
  } else if (z > 1 + 1e-6) {
    const r = w * Math.sqrt(z * z - 1), p = -z * w + r, q = -z * w - r, a = (u - q * y) / (p - q), b = y - a;
    yt = a * Math.exp(p * dt) + b * Math.exp(q * dt);
    ut = a * p * Math.exp(p * dt) + b * q * Math.exp(q * dt);
  } else {
    const b = u + w * y;
    yt = (y + b * dt) * decay;
    ut = (b - w * (y + b * dt)) * decay;
  }
  return [yt + g1 - lag, ut + slope];
}
