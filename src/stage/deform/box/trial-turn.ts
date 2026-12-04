/**
 * 「试一下」 of the box: her own head turn, as an eased value her figure adds to her pose (src/unbound/figure-soft.ts). The curve is the trial's
 * (box-drive.ts trialTurn); what is added follows it as a critically damped spring, so a trial that is cut short (the switch, a hidden
 * window's return) never lets go of her head in one frame. Pure numbers.
 */
import { springTo } from '../grab/grab-spring';

const FOLLOW = { hz: 2.5, damping: 1 };

export class TrialTurn {
  private x = 0;
  private v = 0;
  private goal = 0;
  /** The turn to add this frame (rad, + her left); exactly 0 when nothing is asked and it has come to rest. */
  step(dt: number, goal: number): number {
    const next = Number.isFinite(goal) ? goal : 0;
    if (next === 0 && this.goal === 0 && Math.abs(this.x) < 1e-5 && Math.abs(this.v) < 1e-4) { this.x = this.v = 0; return 0; }
    if (dt > 0) { [this.x, this.v] = springTo(this.x, this.v, this.goal, next, FOLLOW, dt); this.goal = next; }
    return this.x;
  }
  reset(): void { this.x = this.v = this.goal = 0; }
}
