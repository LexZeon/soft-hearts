/**
 * How long her chat goes without a kept process after two process-level failures in a row (docs/claude/2026-12-25-night-longrun.md).
 *
 * It used to be for the rest of the run. The app now stays open for days, and one bad moment (Claude Code replacing itself, a computer that
 * just woke) made every reply until the next restart start a process of its own: about 3.7 s to her first character, not 1.6 s. Now the kept
 * process is tried again after a while, later each time it fails again; one that answers starts the count over. In such a new try a process
 * that dies before her first word costs the user nothing: that message gets a process of its own at once (electron/brain/claude-session.ts).
 */
export const SESSION_REST_MS: readonly number[] = [10 * 60_000, 60 * 60_000, 4 * 60 * 60_000];
const FAILURES = 2;

export class SessionRest {
  private failures = 0;
  private rests = 0;
  private from = 0;
  private wait = 0;
  constructor(private readonly now: () => number) {}

  /** No kept process now: each message has one of its own. A clock set back ends it. */
  get on(): boolean { const passed = this.now() - this.from; return passed >= 0 && passed < this.wait; }
  /** The kept process is on again after a rest and has not answered yet. */
  get trying(): boolean { return this.rests > 0 && !this.on; }
  /** A turn on the kept process finished. */
  worked(): void { this.failures = this.rests = this.wait = 0; }
  /** The kept process failed; true when it rests from now on (a new try needs only one failure). */
  failed(): boolean {
    if (++this.failures < FAILURES && !this.trying) return false;
    this.from = this.now(); this.wait = SESSION_REST_MS[Math.min(this.rests++, SESSION_REST_MS.length - 1)];
    return true;
  }
}
