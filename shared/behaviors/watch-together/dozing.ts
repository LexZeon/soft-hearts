// What she slept through while the two of you watched: a doze beside you is not watching. The host says now and then whether she is asleep; what was
// on the timeline during it is not something she remembers, and for a few minutes she knows that she missed a part. Memory only, no clock.
import type { SceneEntry } from './interface';

export class Dozing {
  private from: number | null = null;
  private until = -Infinity;
  see(asleep: boolean, now: number): void {
    // A doze right after the last one is the same one.
    if (asleep) { if (this.from === null || now - this.until > 60_000) this.from = now; this.until = now; }
  }
  /** The entries she was awake for. A summary written over the doze goes too: she cannot tell which part of it she saw. */
  awake(entries: readonly SceneEntry[]): readonly SceneEntry[] {
    const from = this.from;
    // The picture still on the screen when she woke she sees now, whenever it came.
    return from === null ? entries : entries.filter(entry => entry.at < from || entry.at > this.until || (entry.kind === 'seen' && (entry.heldAt ?? 0) > this.until));
  }
  /** She missed a part of what the timeline still tells. */
  missed(now: number, withinMs: number): boolean { return this.from !== null && now - this.until <= withinMs; }
  reset(): void { this.from = null; this.until = -Infinity; }
}
