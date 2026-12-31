import type { ReactionCallPlace } from '../../../shared/behaviors/reactions/interface';

/** The warm haiku (electron/initiative/inner-loop/warm-line.ts WarmLine), as far as the queue uses it. */
interface WarmCalls { readonly alive: boolean; readonly calling?: boolean; takes?(whose: string | null | undefined): boolean; ask(prompt: string, signal: AbortSignal, whose?: string | null): Promise<string> }
interface Waiting { readonly order: number; go(): void }

/**
 * The calls on the one warm haiku, one at a time (the process refuses a second): this message's reactions, the danger reading of messages before it
 * that is still to be answered (danger-watch.ts), and the mood book's second step (I-098). When the process is free the newest message goes first:
 * what the user said last is what matters most now, and behind four others its danger was never read (2026-12-26, five messages of 7 seconds each).
 * The older ones follow, newest first, and none is dropped. A call without a place (the mood book's) goes last. While a call only waits, its own
 * clocks stand still (ReactionCallPlace). A call that is stopped while it waits leaves the row; `gone` (the process went away before its turn, or is another character's than `whose`) is asked instead.
 */
export class WarmQueue {
  private busy = false;
  private row: Waiting[] = [];
  private idlers: (() => void)[] = [];
  constructor(private readonly warm: WarmCalls) {}

  /** A call runs or waits. */
  get calling(): boolean { return this.busy || this.warm.calling === true; }
  /** Resolves once nothing runs or waits (what is asked meanwhile too). */
  async idle(): Promise<void> { while (this.busy) await new Promise<void>(resolve => { this.idlers.push(resolve); }); }

  async ask(prompt: string, signal: AbortSignal, gone: () => Promise<string>, whose: string | null, place?: ReactionCallPlace): Promise<string> {
    if (this.busy) { place?.wait(); await this.turnCome(place?.order ?? -Infinity, signal); place?.start(); }
    this.busy = true;
    try {
      if (!this.warm.alive || this.warm.takes?.(whose) === false) return await gone();
      return await this.warm.ask(prompt, signal, whose);
    } finally { this.next(); }
  }

  private turnCome(order: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = () => { this.row = this.row.filter(one => one !== mine); reject(new Error('aborted')); };
      const mine: Waiting = { order, go: () => { signal.removeEventListener('abort', stop); resolve(); } };
      if (signal.aborted) { stop(); return; }
      signal.addEventListener('abort', stop, { once: true });
      this.row.push(mine);
    });
  }
  /** The process stays taken when somebody waits: a call that comes in between gets behind or before them, not beside. */
  private next(): void {
    const newest = this.row.reduce<Waiting | null>((best, one) => !best || one.order >= best.order ? one : best, null);
    if (newest) { this.row = this.row.filter(one => one !== newest); newest.go(); return; }
    this.busy = false;
    for (const resolve of this.idlers.splice(0)) resolve();
  }
}
