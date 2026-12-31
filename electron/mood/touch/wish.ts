/**
 * 2026-12-21: her decided answer to a touch, waiting for a moment to be said (docs/claude/2026-12-21-touch-speech-waits.md; the rule of
 * what waits and what stops is shared/behaviors/touch-response/room.ts, the numbers are knobs speakWaitMs / speakCheckMs).
 *
 * One wish at most; a newer one takes its place. While it waits only local state is looked at (no Claude call); it ends in exactly one way:
 * said (`ask`), a real stop, the time is up, the touch was told in your next turn (`drop`), or a newer touch.
 *
 * The time is up by the clock (a computer that slept in the middle, a check that came late) or by the checks made (a clock set back), and that is
 * asked before the room is: a room that is free by then does not bring an old touch back (docs/claude/2026-12-22-touch-stance-smile.md).
 */
import type { TouchHeldWhy, TouchSpeakOutcome } from '../../../shared/behaviors/touch-response/interface';
import { isTouchWait } from '../../../shared/behaviors/touch-response/room';

export interface Wish {
  readonly episodeId: string;
  readonly characterId: string;
  /** Why it cannot be said now (null: it can). */
  room(): TouchHeldWhy | null;
  /** Say it now: the one speech cue (true: it was taken). */
  ask(): boolean;
  /** Told once, when it ends; `why`: what held it, or what it had waited for. */
  ended(outcome: Extract<TouchSpeakOutcome, 'asked' | 'held'>, why: TouchHeldWhy | null): void;
}

export interface WishClock {
  now(): number;
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export class TouchWish {
  private waiting: { readonly wish: Wish; why: TouchHeldWhy; timer: unknown; until: number } | null = null;
  constructor(private readonly clock: WishClock, private readonly knobs: { readonly speakWaitMs: number; readonly speakCheckMs: number }) {}

  /** She decided to answer a touch: said now if there is room, else it waits (or a real stop ends it at once). */
  want(wish: Wish): void {
    this.drop('newer');
    this.look(wish, { until: this.clock.now() + this.knobs.speakWaitMs, left: this.knobs.speakWaitMs }, null);
  }

  get episodeId(): string | null { return this.waiting?.wish.episodeId ?? null; }

  /** It will not be said: a newer touch, your next turn already heard of it, someone else is here. */
  drop(why: TouchHeldWhy): void {
    const waiting = this.take();
    waiting?.wish.ended('held', why);
  }

  dispose(): void { this.take(); }

  /** The computer's clock was set: the wait's end goes along. */
  clockMoved(by: number): void { if (this.waiting) this.waiting.until += by; }

  private take() {
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting && waiting.timer !== null) this.clock.clear(waiting.timer);
    return waiting;
  }

  /** `waitedFor` null: the first look, nothing has been waited for yet. */
  private look(wish: Wish, wait: { readonly until: number; readonly left: number }, waitedFor: TouchHeldWhy | null): void {
    if (waitedFor !== null && (this.clock.now() >= wait.until || wait.left <= 0)) { wish.ended('held', waitedFor); return; }
    let why: TouchHeldWhy | null;
    try { why = wish.room(); } catch { why = 'refused'; }
    if (why === null) {
      const asked = wish.ask();
      wish.ended(asked ? 'asked' : 'held', asked ? waitedFor : 'refused');
      return;
    }
    if (!isTouchWait(why)) { wish.ended('held', why); return; }
    const waiting = { wish, why, timer: null as unknown, until: wait.until };
    this.waiting = waiting;
    waiting.timer = this.clock.set(() => {
      if (this.waiting !== waiting) return;
      this.waiting = null;
      this.look(wish, { until: waiting.until, left: wait.left - this.knobs.speakCheckMs }, waiting.why);
    }, this.knobs.speakCheckMs);
  }
}
