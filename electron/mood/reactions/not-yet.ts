import type { ReactionTimers } from './host-ports';

export interface NotYetOptions {
  /** Nobody has read it by now, `soonMs` after it was said, and it is still to be read, or being read. Told once. */
  late(id: string): void;
  /** Its end has come, unread. */
  over?(id: string): void;
  readonly soonMs: number;
  readonly clock: () => number;
  readonly timers: ReactionTimers;
}
interface Waiting { readonly since: number; end: number; late: boolean; timer: unknown }

/**
 * How long the safety part goes without a word on something the user said. After `soonMs` it hears that nobody has read it, so that the card of what it reads by itself comes then: the user may have
 * hung up and be gone. That stops nothing: the judge may only have been busy with something said before, and what it says later counts as well. How long it is waited for after that is up to `end`.
 * For a message as it began (danger-watch.ts) and for all it has grown to in a call (reread.ts).
 */
export class NotYet {
  private readonly waiting = new Map<string, Waiting>();
  constructor(private readonly options: NotYetOptions) {}

  /** `since`: when it was said (another time than before: these are other words, and it is told anew). `end`: it is waited for no longer than that; not before `soonMs` are over. */
  wait(id: string, since: number, end = Infinity): void {
    const had = this.waiting.get(id), soon = since + this.options.soonMs, one: Waiting = { since, end: Math.max(end, soon), late: had?.since === since && had.late, timer: null };
    this.stop(id);
    this.waiting.set(id, one);
    const at = one.late ? one.end : soon;
    if (at !== Infinity) one.timer = this.options.timers.set(() => {
      if (one.late || one.end === soon) { this.stop(id); this.options.over?.(id); return; }
      one.late = true;
      this.wait(id, since, end);
      this.options.late(id);
    }, Math.max(0, at - this.options.clock()));
  }
  stop(id: string): void {
    const had = this.waiting.get(id);
    if (had && had.timer !== null) this.options.timers.clear(had.timer);
    this.waiting.delete(id);
  }
}
