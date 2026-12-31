/**
 * Every end of her voice in this window (2026-12-21, docs/claude/2026-12-21-reading-settled.md). Two kinds, and they never mix:
 *
 * - `stop(why)`: something here ends it. The reason is required and goes to the host, which settles the reply with it. When you stop her (the
 *   button, your own words) before the reply has begun, the host is told which reply it was, so it is not read late either.
 * - `hostEnded(replyId)`: the host has ended this reply's reading and knows why. It ends here only, and nothing is said back: this window's
 *   answer used to reach the host as a second, reasonless cancel, which covered the real reason ("an error": read it late) with "replaced".
 *
 * A reply read whole (a voice reply outside a call) has no queue; its id is kept here while it sounds. No DOM; ports injected.
 */
import type { ReadingCancelBy } from '../../shared/voice';

export interface ReadingStopsPorts {
  queue: { readonly replyId: string | null; readonly last: string | null; cancel(by: ReadingCancelBy): void; hostEnded(replyId: string): void };
  output: { noteStop(why: ReadingCancelBy | null): void; stop(): void };
  /** The reply on screen whose reading has not begun, if any. */
  waiting(): string | null;
  /** A pause of her reading, and her short sounds, end with it. */
  endPause(): void;
  cancelCues(): void;
  tellHost(replyId: string, by: ReadingCancelBy): void;
}

/** You ended it yourself: this also counts for a reply she has not begun. */
const YOURS: ReadonlySet<ReadingCancelBy> = new Set<ReadingCancelBy>(['stop', 'voice-input']);

export class ReadingStops {
  private whole: string | null = null;
  constructor(private readonly ports: ReadingStopsPorts) {}

  stop(why: ReadingCancelBy): void {
    const { queue } = this.ports;
    if (YOURS.has(why) && !queue.replyId) { const id = this.whole ?? this.ports.waiting() ?? queue.last; if (id) this.ports.tellHost(id, why); }
    this.end(why, () => queue.cancel(why));
  }

  /** True when this window was reading it. */
  hostEnded(replyId: string): boolean {
    const { queue } = this.ports;
    if (queue.replyId !== replyId && this.whole !== replyId) return false;
    this.end(null, () => queue.hostEnded(replyId));
    return true;
  }

  /** 2026-12-22: her sound device did not wake in time for `replyId` (./device-watch.ts): it ends unread with that reason, if it is still what is read here. */
  asleep(replyId: string): void { if (this.ports.queue.replyId === replyId || this.whole === replyId) this.stop('device-asleep'); }

  /** A line read whole: `done` is its playback. */
  readWhole<T>(replyId: string | undefined, done: Promise<T>): Promise<T> {
    this.whole = replyId ?? null;
    const over = () => { if (this.whole === replyId) this.whole = null; };
    void done.then(over, over);
    return done;
  }

  private end(why: ReadingCancelBy | null, queue: () => void): void {
    const { output } = this.ports;
    this.whole = null;
    output.noteStop(why); // why it stopped rides on the cancelled record
    try { this.ports.endPause(); queue(); output.stop(); this.ports.cancelCues(); } finally { output.noteStop(null); }
  }
}
