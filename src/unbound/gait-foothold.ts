/**
 * I-292: the spot a stepping foot is on its way to (gait.ts, Foothold). A step keeps the spot it set out for: her stance may choose another one, or
 * the switch may take it away, while the foot is in the air, and put in at once that moved the landing point under a foot part of the way across: the
 * ankle jumped 2 to 3 cm in one frame. So another spot is taken over only while the foot has hardly left (`TURN_BACK_U`), once, and eased in while it is
 * still travelling; later it lands where it was going and takes a step of its own from there. Pure.
 */
import type { Foothold } from './gait-types';

/** How far into the step (0..1) the foot may still be sent to another spot: it has been lifted, not carried yet. */
export const TURN_BACK_U = 0.27;
/** The new spot is wholly taken over by here: when the foot has done travelling and is put down (gait-tuning.ts STEP_PLACE_FROM). */
const TURNED_U = 0.85;
const UNDER: Foothold = Object.freeze({ x: 0, z: 0, yaw: 0 });
const S5 = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 + x * (-15 + 6 * x));
const same = (a: Foothold | null, b: Foothold | null) => { const p = a ?? UNDER, q = b ?? UNDER; return p.x === q.x && p.z === q.z && p.yaw === q.yaw; };

export class FootholdAim {
  private from: Foothold | null = null;
  private since = 0;
  constructor(private to: Foothold | null) {}
  /** The spot at `u` of the step, `want` being the one asked for now (null: under her). */
  at(u: number, want: Foothold | null): Foothold | null {
    if (!this.from && u < TURN_BACK_U && !same(want, this.to)) { this.from = this.to ?? UNDER; this.to = want ?? UNDER; this.since = u; }
    if (!this.from || u >= TURNED_U) return this.to;
    const a = this.from, b = this.to!, s = S5((u - this.since) / (TURNED_U - this.since));
    return { x: a.x + (b.x - a.x) * s, z: a.z + (b.z - a.z) * s, yaw: a.yaw + (b.yaw - a.yaw) * s };
  }
  /** It is being sent to another spot (its landing point follows that wholly until it is taken over). */
  turning(u: number): boolean { return this.from !== null && u < TURNED_U; }
}
