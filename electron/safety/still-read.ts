import type { NetTimers } from './two-nets';

/** Whoever waits is let go after this, though it is not through: a card nobody thinks of any more does not come up. */
export const STILL_MS = 30_000;
/**
 * Whether the background judge still has something the user said, to read it for danger: how a message began, all of it once it has grown in a call, or what was added after 「我现在安全」. Who offers to
 * open something of the user's to her waits for that (electron/brain/chat-settings.ts `offerRead`).
 *
 * Whatever becomes of a call (answered, failed, too late, never made, switched off), the judge says so of each message once, so nothing waits for ever; ids only.
 */
export class StillRead {
  private readonly out = new Set<string>();
  private waiting: (() => void)[] = [];
  constructor(/** Something more than whole messages is out, or is to be. */ private readonly more: () => boolean, private readonly timers: NetTimers) {}

  /** The judge has it. */
  gave(id: string): void { this.out.add(id); }
  /** It is through with it, or never was asked. */
  ended(id: string): void { this.out.delete(id); this.look(); }
  /** Something else may be over: looked at once whoever says so is done. */
  look(): void {
    if (this.waiting.length) queueMicrotask(() => { if (this.reading) return; const ready = this.waiting; this.waiting = []; for (const go of ready) go(); });
  }
  get reading(): boolean { return this.out.size > 0 || this.more(); }
  /** Null: there is nothing to wait for. Else until it is through, or `STILL_MS` are over (the second call says which). */
  wait(): Promise<void> | null {
    if (!this.reading) return null;
    return new Promise(resolve => {
      const go = () => { this.timers.clear(timer); resolve(); }, timer = this.timers.set(() => { this.waiting = this.waiting.filter(one => one !== go); resolve(); }, STILL_MS);
      this.waiting.push(go);
    });
  }
}
