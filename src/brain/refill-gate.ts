/**
 * After a card change a window clears its chat and asks the host for the new character's conversation (src/wiring/chat-wiring.ts
 * refillChat). In a call (I-298) what the user says to her can arrive in between; shown first, it would keep her conversation from being
 * filled in. So voice rows wait here, in order, until the refill has settled (or `limitMs`, so an answer that never comes holds nothing).
 */
export class RefillGate {
  private waiting: (() => void)[] | null = null;
  private current: object | null = null;
  constructor(private readonly limitMs = 3000) {}
  /** A refill begins (a newer one takes over); the returned call says it has settled. */
  begin(): () => void {
    const mine = this.current = {};
    this.waiting ??= [];
    const timer = setTimeout(() => settled(), this.limitMs), settled = () => {
      clearTimeout(timer);
      if (this.current !== mine) return;
      this.current = null;
      const waiting = this.waiting ?? []; this.waiting = null;
      for (const work of waiting) work();
    };
    return settled;
  }
  /** Now, or once the refill going on has settled. */
  run(work: () => void): void { if (this.waiting) this.waiting.push(work); else work(); }
}
/** This window's one chat list. */
export const chatRefill = new RefillGate();
