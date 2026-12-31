/**
 * How long ago something was, for what is near something else because little time went by between the two (asks-first.ts, let-words.ts, state.ts `lets`). The computer's clock may be set back:
 * by it, what was said just now would come before what was said a minute ago. Here only the time that goes by counts, and a step back is none. Which came first is never read from a time: whoever
 * needs that numbers what it gets. A step forward (a computer that slept too) counts as time gone by; what went by
 * between a step back and the next look at the clock is not seen, so something may count as near for that much longer.
 */
export class Elapsed {
  private last: number | null = null;
  private total = 0;
  /** The time gone by since the first call, when the clock says `now`. */
  at(now: number): number {
    if (this.last !== null && now > this.last) this.total += now - this.last;
    this.last = now;
    return this.total;
  }
}
