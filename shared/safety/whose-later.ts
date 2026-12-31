/**
 * What was taken for the user's before anybody could know who said it. The background judge may answer before the app has looked who sits there (a message with a photo: up to a second and
 * a half); its word counts at once, as the user's. When it was somebody else, all goes back to how it was before that word, and what has happened since happens once more, each thing for the one
 * it now belongs to: the user has their own card again, and nothing the user said or clicked meanwhile is lost (shared/safety/state.ts, electron/mood/worry-host.ts).
 * Closed flags and times, memory only; a message is let go once it is known whose it is. At most `HELD` at a time, and `STEPS` things after one: with more than that it stays the user's.
 */
interface Step { run(): void; /** The message this is the first word on. */ readonly holds: string | null }
const HELD = 16, STEPS = 64;
export class WhoseLater<S> {
  private readonly of = new Map<string, { readonly before: S; readonly since: Step[] }>();
  constructor(private readonly now: () => S) {}
  has(id: string): boolean { return this.of.has(id); }
  /** Something is about to happen. `first`: it is the first word on this message, and nobody knows yet whose it is. */
  did(run: () => void, first: string | null = null): void {
    const holds = first !== null && !this.of.has(first) ? first : null;
    if (holds !== null) this.hold(holds);
    for (const [id, one] of this.of) { one.since.push({ run, holds }); if (one.since.length > STEPS) this.of.delete(id); }
  }
  /** Whose it is, is known; or it does not matter any more. */
  known(id: string): void { this.of.delete(id); }
  clear(): void { this.of.clear(); }
  /** It was somebody else's (who is asked for that knows it by now). False: nothing was held of it. */
  again(id: string, back: (before: S) => void): boolean {
    const own = this.of.get(id);
    if (!own) return false;
    const ids = [...this.of.keys()], later = new Set(ids.slice(ids.indexOf(id) + 1)), held: string[] = [];
    for (const one of [id, ...later]) this.of.delete(one);
    back(own.before);
    for (const step of own.since) {
      if (step.holds !== null && later.has(step.holds)) { this.hold(step.holds); held.push(step.holds); } // it began after this one: what stood before it is another now
      for (const one of held) this.of.get(one)?.since.push(step);
      step.run();
    }
    return true;
  }
  private hold(id: string): void { this.of.set(id, { before: this.now(), since: [] }); if (this.of.size > HELD) this.of.delete(this.of.keys().next().value!); }
}
