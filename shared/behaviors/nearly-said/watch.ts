/**
 * Did you write her something and put it away? From how long the text in her box is and when, never what it says: a run of writing that was long
 * enough and took long enough, then emptied by you and left empty. A typo, a pasted line, a cut one (it goes somewhere else) and a line only put
 * in other words are none. Pure; the clock is the caller's (seconds).
 */
import { NEARLY_SAID } from './knobs';

/** Something was put away: how often it was written and emptied before that, and whether it was long. */
export interface PutAway { readonly times: number; readonly long: boolean }
const K = NEARLY_SAID.counts;
const count = (v: number) => Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

export class DraftWatch {
  private lastKey: number | null = null;
  private spent = 0;
  /** The most of it that was yours, and how many characters of the box came in from elsewhere. */
  private peak = 0;
  private size = 0;
  private foreign = 0;
  private times = 0;
  private longest = 0;
  /** Emptied, and waited on: from when. */
  private emptied: number | null = null;
  private putAt: number | null = null;
  private before = { times: 0, longest: 0 };

  /**
   * The box after a change of yours. `composing`: an input method's letters, not words yet (their time counts, their number does not); `cut`: it
   * went somewhere else; `pasted`: it came in from elsewhere, so it is not yours to say, however long it stands there. True: you just emptied it after really writing something.
   */
  typed(length: number, now: number, how: { composing?: boolean; cut?: boolean; pasted?: boolean } = {}): boolean {
    const size = count(length);
    this.foreign = Math.min(size, this.foreign + (how.pasted ? Math.max(0, size - this.size) : 0)); this.size = size;
    if (size > 0) {
      this.spent += this.lastKey === null ? 0 : Math.min(K.gapS, Math.max(0, now - this.lastKey));
      this.lastKey = now; this.emptied = null;
      if (!how.composing) this.peak = Math.max(this.peak, size - this.foreign);
      return false;
    }
    if (this.lastKey === null) return false;
    this.spent += Math.min(K.gapS, Math.max(0, now - this.lastKey));
    const really = !how.cut && this.peak >= K.minChars && this.spent >= K.minS;
    this.before = { times: this.times, longest: this.longest };
    this.longest = how.cut ? 0 : Math.max(this.longest, really ? this.peak : 0);
    this.times = how.cut ? 0 : this.times + (really ? 1 : 0);
    this.lastKey = null; this.spent = this.peak = 0;
    this.emptied = this.times > 0 ? now : null;
    return really;
  }
  /** The emptying just said by `typed` was not one she saw: it counts for nothing, what she did see is still waited on. */
  unseen(): void {
    ({ times: this.times, longest: this.longest } = this.before);
    if (this.times === 0) this.emptied = null;
  }
  /**
   * The box as it is just before a change of yours. Not as you left it: the app sent, emptied or filled it (the look button, words given back).
   * What you had been writing is over, and what stands in it now is not yours to say again. True: it was so.
   */
  found(length: number): boolean {
    const size = count(length);
    if (size === this.size) return false;
    this.forget(); this.size = this.foreign = size;
    return true;
  }
  /** When to ask `settled` (s on the caller's clock); null: nothing is waited on. */
  get due(): number | null { return this.emptied === null ? null : this.emptied + K.settleS; }
  /** It stayed empty: you put it away. Once. */
  settled(now: number): PutAway | null {
    if (this.due === null || now < this.due) return null;
    const away = { times: this.times, long: this.longest >= K.longChars };
    this.forget(); this.putAt = now;
    return away;
  }
  /** A message of yours went out. True: you had put something away not long ago, and spoke after all. */
  sent(now: number): boolean {
    const after = this.putAt !== null && now - this.putAt <= K.againS;
    this.reset();
    return after;
  }
  /** Another conversation, or the box was filled or emptied by the app: nothing of before counts. */
  reset(): void { this.forget(); this.putAt = null; }
  private forget(): void { this.lastKey = this.emptied = null; this.spent = this.peak = this.times = this.longest = this.size = this.foreign = 0; }
}
