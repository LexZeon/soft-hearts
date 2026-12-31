// One window's page: when it ends, it comes back by itself (docs/claude/2026-12-21-page-comes-back.md). Until 2026-12-21 nothing in the
// app loaded a dead page again: her small window stayed "visible" with nothing in it until the user restarted the app.
// Pure: no Electron import; electron/foundation/page-life/host.ts puts it on a BrowserWindow.
//
// A page ends in three ways: its process went away (`gone`), it did not load (`gone('load-failed')`), or it is there and does not answer
// (`tick`). A page that does not answer is ended first (`kill`), so every ending goes through the same door and the parts that let go of
// a dead page (electron/main.ts wireWindowEvents) run for all three.
//
// Loaded is not back: her model is loaded after the document, on the page's main thread, and a big model or a slow computer keeps the page
// from answering for seconds then (2.6 s measured at half speed, 13 s at a quarter). So the page itself says when its stage is there or that
// there is nothing to load (`stage`), and until then its silence is not judged, by the clock or by a press.
import { pageEnd, type PageEnd } from '../../../shared/foundation/page-life';

export const PAGE_LIFE_KNOBS = Object.freeze({
  /** The wait before the page is loaded again, by how many times it ended lately (the last one repeats). */
  returnAfterMs: [250, 1_000, 2_500] as readonly number[],
  /** More endings than this within `recentMs` and it stops coming back by itself; the user is told once and decides. */
  returns: 3,
  recentMs: 5 * 60_000,
  /** One question to the page per tick; it counts as stuck after this many ticks in a row without the answer (about 20 s: opening a sleeping sound device may block a page for seconds). */
  tickMs: 4_000,
  hungTicks: 5,
  /** The user asks for her and the page is silent: ended once it has been silent this long, counted from the first question it left open. */
  pressMs: 6_000,
  /** However long it was silent before, a press gives it this long to answer (a computer that just woke). */
  pressLeastMs: 1_500,
  /** A page that is asked to load and never finishes, and a stage that never says it is there: after this the page is judged like any other. */
  loadMs: 60_000,
  /** After `kill`, how long to wait for the process to be reported gone. */
  killMs: 3_000,
});
export type PageLifeKnobs = typeof PAGE_LIFE_KNOBS;

/** Numbers and closed words only; the wiring adds which window. */
export type PageLifeRow =
  | { event: 'gone' | 'stopped'; ended: PageEnd; exitCode: number | null; recent: number; ms: null }
  | { event: 'back'; ended: null; exitCode: null; recent: number; ms: number };

export interface PageLifePorts {
  now(): number;
  later(run: () => void, ms: number): () => void;
  /** The window is there and the app is not closing. */
  wanted(): boolean;
  /** Asks the page anything; settles when the page answers. */
  ask(): Promise<unknown>;
  /** Not to be judged now (its developer tools hold it, or it never loaded yet). */
  paused(): boolean;
  /** Ends the page's process. */
  kill(): void;
  /** Loads the page again; settles once it is loaded. Null: this window is not loaded again here (its owner takes over when it is gone). */
  load: (() => Promise<unknown>) | null;
  record(row: PageLifeRow): void;
  /** It ended (whether it comes back or not). */
  lost(): void;
  /** The document is loaded again (its listeners are there; her stage may still be loading). */
  loaded?(): void;
  /** Her stage is there: after a return, and once after the first start. */
  back(): void;
  /** It ended too often: it stays away until `bring` is called. */
  stopped(): void;
}

/** up: the document is loaded; down: ended, about to load; loading; stopped: ended too often. */
export type PagePhase = 'up' | 'down' | 'loading' | 'stopped';

export class PageLife {
  private now: PagePhase = 'up';
  private round = 0;
  private endedAt = 0;
  private cancel: (() => void) | null = null;
  private killing = false;
  private asked: { at: number } | null = null;
  private missed = 0;
  private returning = false;
  /** A new page whose stage has not said yet that it is there. */
  private opening = false;
  /** The page says it is loading a model now. */
  private busy = false;
  private stopWaiting: (() => void) | null = null;
  private pressing: Promise<boolean> | null = null;
  /** Ends the wait of a press: the page it asked is gone and will never answer. */
  private stopAsking: (() => void) | null = null;
  /** `history`: when it ended lately; shared by windows that are made anew each time. */
  constructor(private readonly ports: PageLifePorts, private readonly knobs: PageLifeKnobs = PAGE_LIFE_KNOBS, private readonly history: { ends: number[] } = { ends: [] }) {}

  get phase(): PagePhase { return this.now; }
  /** Her stage is there (not only its page). */
  get shown(): boolean { return this.now === 'up' && !this.opening; }

  /** A new document begins (the first start, a page that loads itself again, a return): its stage is not there yet. */
  opens(): void { this.opening = true; this.busy = false; this.wait(); }
  /** The page's word: it starts loading a model, or its stage is there (or there is none to load). */
  stage(loading: boolean): void {
    if (loading) { this.busy = true; this.wait(); return; }
    this.settle();
  }

  /** The page's process went away, or it did not load. */
  gone(reason: unknown, exitCode: unknown): void {
    if (this.now === 'down' || this.now === 'stopped') return; // already counted (a failed load reports itself twice)
    const ended: PageEnd = this.killing ? 'hung' : pageEnd(reason);
    this.killing = false; this.forget(); this.clear(); this.quiet(); this.stopAsking?.();
    if (!this.ports.wanted()) return;
    const at = this.ports.now(), code = typeof exitCode === 'number' && Number.isInteger(exitCode) ? exitCode : null;
    this.history.ends = [...this.history.ends.filter(end => at - end < this.knobs.recentMs), at];
    this.endedAt = at; this.returning = true;
    const recent = this.history.ends.length, stops = !!this.ports.load && recent > this.knobs.returns;
    this.now = stops || !this.ports.load ? 'stopped' : 'down';
    this.write({ event: stops ? 'stopped' : 'gone', ended, exitCode: code, recent, ms: null });
    this.ports.lost();
    if (stops) { this.ports.stopped(); return; }
    if (!this.ports.load) return;
    const waits = this.knobs.returnAfterMs;
    this.cancel = this.ports.later(() => this.load(), waits[Math.min(recent, waits.length) - 1]!);
  }

  /** The clock: a page that gives no answer for `hungTicks` ticks in a row is ended (and so comes back). Counted in ticks, not in time: a computer that slept did not hang. */
  tick(): void {
    if (!this.judged()) { this.forget(); return; }
    if (this.asked) { if (++this.missed >= this.knobs.hungTicks) this.end(); return; }
    this.question();
  }

  /**
   * The user wants to see her now: whatever state the page is in, it is answering or on its way back when this settles. True when the page had
   * to be loaded again. A page on its way back is left to arrive, however often this is called: loading her model keeps it silent, and ending
   * it for that would keep her away for as long as somebody presses. A page that is there is ended only for a silence of `pressMs`, and once for
   * all presses made meanwhile.
   */
  async bring(): Promise<boolean> {
    if (!this.ports.wanted() || !this.ports.load) return false;
    if (this.now === 'stopped') { this.history.ends = []; this.endedAt = this.ports.now(); this.load(); return true; } // earlier endings are forgiven
    if (this.now === 'down') { this.load(); return true; }
    if (this.now === 'loading' || this.killing || this.opening) return this.returning;
    return await (this.pressing ??= this.silent().finally(() => { this.pressing = null; }));
  }

  dispose(): void { this.round++; this.clear(); this.forget(); this.quiet(); }

  /** Its silence means something now: it is there, its stage is there, it is not loading a model, and nobody holds it. */
  private judged(): boolean { return this.now === 'up' && !this.killing && !this.opening && !this.busy && this.ports.wanted() && !this.ports.paused(); }
  /** A page that is there: ended when it has been silent for long enough (true), or left alone (false). */
  private async silent(): Promise<boolean> {
    if (!this.judged()) return false;
    const round = this.round;
    if (!this.asked) this.question();
    const asked = this.asked!, since = asked.at;
    await new Promise<void>(resolve => {
      const stop = this.ports.later(resolve, Math.max(this.knobs.pressLeastMs, since + this.knobs.pressMs - this.ports.now()));
      const over = this.stopAsking = () => { stop(); resolve(); };
      // A refusal is an answer; a process that ended reports itself (`gone`). Answering this one, she is there, whatever an older one still waits on.
      const answered = () => { if (this.asked === asked) this.forget(); over(); };
      this.ports.ask().then(answered, answered);
    });
    this.stopAsking = null;
    if (round !== this.round || this.now !== 'up' || this.killing) return true; // it ended, or is loading, meanwhile
    if (this.asked !== asked || !this.judged()) return false; // answered, or loading a model
    this.history.ends = [];
    this.end();
    return true;
  }
  private question(): void {
    const mine = this.asked = { at: this.ports.now() };
    const answered = () => { if (this.asked === mine) this.forget(); };
    this.ports.ask().then(answered, answered);
  }
  private wait(): void { this.stopWaiting?.(); this.stopWaiting = this.ports.later(() => this.unsaid(), this.knobs.loadMs); }
  /** Its stage never said it is there: the page is judged like any other from now on, and counts as back if it answers. */
  private unsaid(): void {
    const first = this.opening, round = this.round;
    this.quiet();
    if (first && this.now === 'up') this.ports.ask().then(() => { if (round === this.round) this.arrive(); }, () => undefined);
  }
  private quiet(): void { this.stopWaiting?.(); this.stopWaiting = null; this.opening = false; this.busy = false; }
  private settle(): void {
    const first = this.opening;
    this.quiet();
    if (first) this.arrive();
  }
  /** Her stage and its page are both there. */
  private arrive(): void {
    if (!this.shown || this.killing || !this.ports.wanted()) return; // closing: nothing is back
    if (this.returning) { this.returning = false; this.write({ event: 'back', ended: null, exitCode: null, recent: this.history.ends.length, ms: Math.max(0, Math.round(this.ports.now() - this.endedAt)) }); }
    this.ports.back();
  }
  private forget(): void { this.asked = null; this.missed = 0; }
  private clear(): void { this.cancel?.(); this.cancel = null; }

  /** Ends a page that is there and does not answer; if nobody reports its process gone, it counts as gone all the same. */
  private end(): void {
    this.forget(); this.killing = true;
    this.clear();
    this.cancel = this.ports.later(() => { if (this.killing) this.gone('hung', null); }, this.knobs.killMs);
    try { this.ports.kill(); } catch { /* the wait above brings it back */ }
  }

  private load(): void {
    this.clear();
    const load = this.ports.load;
    if (!load || !this.ports.wanted()) return;
    const round = ++this.round;
    this.now = 'loading'; this.opens();
    this.cancel = this.ports.later(() => { if (round === this.round && this.now === 'loading') this.end(); }, this.knobs.loadMs);
    let loaded: Promise<unknown>;
    try { loaded = load(); } catch (error) { loaded = Promise.reject(error); }
    loaded.then(() => {
      if (round !== this.round || this.now !== 'loading' || this.killing) return;
      this.clear();
      if (!this.ports.wanted()) return; // the app began closing while the page was on its way: it is not up or back
      this.now = 'up';
      this.ports.loaded?.();
      this.arrive(); // unless her stage is still to come (`stage`)
    }, (error: unknown) => {
      if (round === this.round && this.now === 'loading') this.gone('load-failed', (error as { errno?: unknown } | null)?.errno);
    });
  }

  private write(row: PageLifeRow): void { try { this.ports.record(row); } catch { /* the journal never decides whether she comes back */ } }
}
