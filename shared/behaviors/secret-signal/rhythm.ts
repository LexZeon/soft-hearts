/**
 * Knocks on her: quick presses let go in place, close together, then stillness. It is told every press and release beside the tap watch and
 * changes nothing of what a single tap does (her answer to the first knock starts at once, as ever). A press that is held, dragged, or becomes a
 * pinch or a pull ends the run with nothing said; so does a knock too many: only the exact count, followed by stillness, is a signal.
 * Pure but for the timer handed in.
 */
import { SECRET_SIGNAL_KNOBS } from './knobs';
import { SIGNAL_INPUTS } from './interface';

export interface KnockTimers { set(run: () => void, ms: number): unknown; clear(handle: unknown): void }
export const KNOCKS_MAX = SIGNAL_INPUTS.length + 1;

export class KnockCounter {
  private count = 0;
  private lastAt = -Infinity;
  private timer: unknown = null;
  constructor(private readonly done: (knocks: number) => void, private readonly timers: KnockTimers,
    private readonly knobs: { gapMs: number } = SECRET_SIGNAL_KNOBS) {}

  /** A press began on her: the run waits for how it ends. */
  down(at: number): void {
    this.stopTimer();
    if (at - this.lastAt > this.knobs.gapMs) this.count = 0;
  }
  /** It was let go in place and quickly: one knock. */
  knock(at: number): void {
    this.stopTimer();
    this.count++; this.lastAt = at;
    this.timer = this.timers.set(() => {
      this.timer = null;
      const knocks = this.count; this.count = 0; this.lastAt = -Infinity;
      if (knocks >= 2 && knocks <= KNOCKS_MAX) this.done(knocks);
    }, this.knobs.gapMs);
  }
  /** Held, dragged, pinched, pulled, or she may not be touched any more: this run is nothing. */
  cancel(): void { this.stopTimer(); this.count = 0; this.lastAt = -Infinity; }
  private stopTimer(): void { if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null; } }
}
