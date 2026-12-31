/**
 * c642 21 (docs/claude/2026-12-25-audit-c642-643-reading.md): a sound device that wakes late reads "running" with its clock standing
 * still (10-28 s, ./device-watch.ts). Her mouth's and face's data is timed on the wall clock from that standing clock, so it came long
 * before the sound. Before her first sound is heard, a clock found standing stops that data ('hold', from when it stood), and the data
 * goes out again, moved, once the clock goes (the same two calls as for a device that failed: ./face-timeline/). Pure.
 */
/** A healthy clock moves every few milliseconds; unchanged for this long, it stands. */
export const CLOCK_STANDING_MS = 500;
/** The face's checker takes a cut at most this far in the past (shared/voice/speech-face-cue.ts allows 1000). */
const CUT_BACK_MS = 900;

export class StandingClock {
  private seen: { time: number; since: number } | null = null;
  private stood = false;

  /** The data is held back and the clock has not gone yet. */
  get standing(): boolean { return this.stood; }

  /** Milliseconds to take off a time counted from the standing clock, so it counts from where the clock stopped. */
  lag(now: number): number { return this.stood ? now - this.seen!.since : 0; }

  /**
   * One look at the context's clock. `aheadOf`: how far from now (ms) a context time is heard. `tell(true, ms)`: hold her data from
   * `ms` from now (negative: from when the clock stopped); `tell(false, ms)`: it goes on, the cut being heard `ms` from now.
   */
  look(time: number, now: number, aheadOf: (time: number) => number, tell: (stopped: boolean, aheadMs: number) => void): void {
    if (!this.seen || time !== this.seen.time) {
      const was = this.stood ? this.seen!.time : null;
      this.seen = { time, since: now }; this.stood = false;
      if (was !== null) tell(false, aheadOf(was));
    } else if (!this.stood && now - this.seen.since >= CLOCK_STANDING_MS) {
      this.stood = true;
      tell(true, -Math.min(CUT_BACK_MS, now - this.seen.since));
    }
  }

  reset(): void { this.seen = null; this.stood = false; }
}
