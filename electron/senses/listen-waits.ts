/**
 * The short waits of the old 「一起听」 path: between two recognitions, after one that failed, and how long her comment may take to reach the
 * window. All only matter while the app runs, so the computer's clock being put back must not make any of them last until it catches up
 * (shared/foundation/run-clock.ts); the longer of the two clocks, so a sleep still counts.
 */
import { runMs, sinceMs } from '../../shared/foundation/run-clock';

export const LISTEN_WAITS = Object.freeze({ betweenMs: 2_000, afterFailureMs: 5_000, commentMs: 20_000 });

export interface ListenClocks { run(): number; wall(): number }

export class ListenWaits {
  private sentAt: (() => number) | null = null;
  private failedAt: (() => number) | null = null;
  constructor(private readonly clocks: ListenClocks = { run: runMs, wall: () => Date.now() }) {}
  private elapsed(): () => number {
    const run = this.clocks.run(), wall = this.clocks.wall();
    return () => sinceMs(run, wall, this.clocks.run(), this.clocks.wall());
  }
  /** This moment, asked for later as a time on the computer's clock as it is then: put back since, it moves back with it. */
  mark(): () => number {
    const wall = this.clocks.wall(), since = this.elapsed();
    return () => Math.min(wall, this.clocks.wall() - since());
  }
  /** Whether the next piece may go to the recognizer. */
  mayDispatch(): boolean {
    return (!this.failedAt || this.failedAt() >= LISTEN_WAITS.afterFailureMs) && (!this.sentAt || this.sentAt() >= LISTEN_WAITS.betweenMs);
  }
  /** One recognition, counted; a failure that was not a cancellation holds the next one back longer. */
  async dispatch<T>(signal: AbortSignal, send: () => Promise<T>): Promise<T> {
    this.sentAt = this.elapsed();
    try { return await send(); }
    catch (error) { if (!signal.aborted) this.failedAt = this.elapsed(); throw error; }
  }
  /** Asked now; says later whether her comment is still in time. */
  commentInTime(): () => boolean {
    const since = this.elapsed();
    return () => since() <= LISTEN_WAITS.commentMs;
  }
}
