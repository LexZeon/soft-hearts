/**
 * I-292: one number moving the way an animator's key-to-key move does: it eases out of where it is and eases into where it goes, in a
 * set time, and a new goal half way starts from the place, speed and acceleration it has (a quintic through both ends), so nothing it
 * hands out ever steps in place, speed or acceleration. A goal may wait (`delay`): how her waist, chest and head come after her hips.
 * Stepped by its own clock, exact at any frame rate. Pure.
 */
interface Move { start: number; takes: number; c: readonly [number, number, number, number, number, number] }

export class Glide {
  private t = 0;
  private move: Move | null = null;
  private waiting: { at: number; to: number; takes: number } | null = null;
  private rest: number;
  constructor(value = 0) { this.rest = value; }

  /** Goes to `to` in `takes` seconds, starting `delay` from now; a goal still waiting is replaced. */
  aim(to: number, takes: number, delay = 0): void {
    if (!Number.isFinite(to)) return;
    this.waiting = { at: this.t + Math.max(0, delay), to, takes: Math.max(0.05, takes) };
    if (delay <= 0) this.begin();
  }
  /** Where it is going (the waiting goal counts). */
  get goal(): number { return this.waiting?.to ?? (this.move ? this.move.c.reduce((a, b) => a + b, 0) : this.rest); }
  get moving(): boolean { return this.move !== null || this.waiting !== null; }
  get value(): number { return this.state().p; }

  step(dt: number): number {
    const to = this.t + (Number.isFinite(dt) ? Math.max(0, dt) : 0);
    if (this.waiting && this.waiting.at <= to) { this.t = Math.max(this.t, this.waiting.at); this.begin(); }
    this.t = to;
    if (this.move && this.t >= this.move.start + this.move.takes) { this.rest = this.move.c.reduce((a, b) => a + b, 0); this.move = null; }
    return this.value;
  }
  /** At rest at `value` (an appearance, not a move). */
  reset(value = 0): void { this.rest = value; this.move = null; this.waiting = null; }

  private begin(): void {
    const w = this.waiting!, { p, v, a } = this.state(), T = w.takes; this.waiting = null;
    // Quintic in u = 0..1 from (p, v, a) to (to, 0, 0).
    const c0 = p, c1 = v * T, c2 = a * T * T / 2, d = w.to - c0;
    this.move = { start: this.t, takes: T, c: [c0, c1, c2, 10 * d - 6 * c1 - 3 * c2, -15 * d + 8 * c1 + 3 * c2, 6 * d - 3 * c1 - c2] };
  }
  private state(): { p: number; v: number; a: number } {
    const m = this.move; if (!m) return { p: this.rest, v: 0, a: 0 };
    const T = m.takes, u = Math.min(1, Math.max(0, (this.t - m.start) / T)), [c0, c1, c2, c3, c4, c5] = m.c;
    if (u >= 1) return { p: c0 + c1 + c2 + c3 + c4 + c5, v: 0, a: 0 };
    return { p: c0 + u * (c1 + u * (c2 + u * (c3 + u * (c4 + u * c5)))), v: (c1 + u * (2 * c2 + u * (3 * c3 + u * (4 * c4 + u * 5 * c5)))) / T,
      a: (2 * c2 + u * (6 * c3 + u * (12 * c4 + u * 20 * c5))) / (T * T) };
  }
}
