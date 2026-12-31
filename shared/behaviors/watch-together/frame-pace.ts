// The hour's looks at the picture, spread out: a few at once when something new begins, then one every couple of minutes, so that fast cuts do
// not use up the whole hour in its first minutes. The total an hour is the planner's own cap and does not change.
const HOUR = 3_600_000;

export class FramePace {
  private left: number;
  private at: number | null = null;
  constructor(private readonly perHour: number, private readonly burst: number) { this.left = Math.max(1, burst); }

  /** May she look now? Takes the look when it says yes. */
  take(now: number): boolean {
    const every = HOUR / Math.max(1, this.perHour - this.burst);
    if (this.at !== null) this.left = Math.min(Math.max(1, this.burst), this.left + Math.max(0, now - this.at) / every);
    this.at = now;
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}
