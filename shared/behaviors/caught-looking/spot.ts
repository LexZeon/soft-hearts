/**
 * Whether you caught her: your cursor came to her face and stopped there. Passing over her does not count (it has to slow down inside), nor
 * does a cursor that was on her all along. Places are in heads from between her eyes, so any model in any framing is the same. Pure.
 */
import { CAUGHT_LOOKING } from './knobs';

export interface CaughtSpot { readonly x: number; readonly y: number }
const within = (p: CaughtSpot | null, size: number, k = CAUGHT_LOOKING.caught): boolean => !!p && Number.isFinite(p.x + p.y) && (p.x / k.halfX) ** 2 + ((p.y - k.centreY) / k.halfY) ** 2 <= size * size;
export const onFace = (p: CaughtSpot | null): boolean => within(p, 1);
/** After the catch: you are still there. Her head went aside and your cursor did not, so near her face is enough. */
export const stillThere = (p: CaughtSpot | null): boolean => within(p, CAUGHT_LOOKING.caught.stays);

export class CaughtWatch {
  private last: CaughtSpot | null = null;
  private speed = Infinity;
  private still = 0;
  private armed = false;
  private inside = 0;
  /** Seconds since your cursor crossed her face and left it; null: it did not. */
  private crossed: number | null = null;
  /** She begins to look: a cursor on her face now has to leave first. */
  arm(p: CaughtSpot | null): void { this.last = p; this.speed = Infinity; this.still = 0; this.inside = 0; this.crossed = null; this.armed = !onFace(p); }
  /** 'caught': stopped on her face; 'passed': crossed it and did not come back. `p` null: your cursor is not on her window. */
  frame(dt: number, p: CaughtSpot | null): 'caught' | 'passed' | null {
    const k = CAUGHT_LOOKING.caught, was = this.last, on = onFace(p);
    this.last = p;
    if (!(dt > 0)) return null;
    const now = p && was ? Math.hypot(p.x - was.x, p.y - was.y) / dt : Infinity;
    // The cursor is read ten times a second and drawn in between: a short smoothing, or one quiet frame would read as a stop.
    this.speed = Number.isFinite(now) ? Number.isFinite(this.speed) ? this.speed + (now - this.speed) * (1 - Math.exp(-dt / 0.04)) : now : Infinity;
    if (!on) {
      if (this.armed && this.inside > 0) this.crossed = this.inside < k.passInS ? 0 : null;
      else if (this.crossed !== null) this.crossed += dt;
      this.armed = true; this.still = this.inside = 0;
      // A quick hand often goes past her and comes back: only one that stays away has passed.
      if (this.crossed === null || this.crossed < k.passOutS) return null;
      this.crossed = null; return 'passed';
    }
    if (!this.armed) return null;
    this.inside += dt;
    this.still = this.speed <= k.still ? this.still + dt : 0;
    if (this.still < k.holdS) return null;
    this.armed = false; this.still = this.inside = 0; this.crossed = null;
    return 'caught';
  }
}
