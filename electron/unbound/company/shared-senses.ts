/**
 * I-209 step 3 (plan v4, 按建议: "'看你一眼'台上的人共用一次，看到的那句话每人都有"): what the characters on stage sense, they sense once.
 * No sense opens because a second character came out; nobody on stage takes her own look.
 *
 *  - SharedLook: one look for everyone on stage. Whoever asks first runs it (the camera-derived readings, a haiku look); everyone who asks
 *    while it runs, or within `freshMs` after it, gets the same answer. A failed look is not kept (the next ask runs again).
 *  - SharedFullscreen: one watcher of the program in front (one PowerShell poll), however many hosts listen; it starts with the first
 *    listener and stops with the last.
 */
import type { Rect } from '../../../shared/unbound/world';
import type { FullscreenListener, FullscreenProbe, FullscreenReading } from '../fullscreen-watch';

export class SharedLook<T> {
  private running: Promise<T> | null = null;
  private kept: { at: number; value: T } | null = null;
  private calls = 0;
  constructor(private readonly look: () => Promise<T> | T, private readonly clock: () => number = Date.now, private readonly freshMs = 1_000) {}

  /** The look everyone on stage gets now. */
  read(): Promise<T> {
    const now = this.clock();
    if (this.kept && now >= this.kept.at && now - this.kept.at < this.freshMs) return Promise.resolve(this.kept.value);
    if (this.running) return this.running;
    this.calls++;
    const run = Promise.resolve().then(() => this.look());
    this.running = run.then(value => { this.kept = { at: this.clock(), value }; return value; }).finally(() => { if (this.running === tracked) this.running = null; });
    const tracked = this.running;
    return tracked;
  }

  /** The same for a reading that never waits (the once-a-second life readings): the kept value within `freshMs`, else read now. */
  now(read: () => T): T {
    const at = this.clock();
    if (this.kept && at >= this.kept.at && at - this.kept.at < this.freshMs) return this.kept.value;
    this.calls++;
    const value = read();
    this.kept = { at, value };
    return value;
  }

  /** How many looks were really taken (tests, diagnostics). */
  get taken(): number { return this.calls; }
}

export class SharedFullscreen {
  private readonly listeners = new Set<FullscreenListener>();
  private last: { value: FullscreenReading; where?: Rect } | null = null; // I-297: with where the program is; each host judges that for its own display
  constructor(private readonly probe: FullscreenProbe | undefined) {}

  /** One host's view of it (the host-ports' `fullscreen`). `after`: told after every listener (the stage re-sorts the windows after a raise). */
  probeFor(): FullscreenProbe | undefined {
    if (!this.probe) return undefined;
    let mine: FullscreenListener | null = null;
    return {
      start: reading => {
        this.settle?.(); // she (re)joined: her host just reset its reading, so who is covered is noted now; the reading that follows is judged against it
        if (mine) this.listeners.delete(mine);
        mine = reading;
        this.listeners.add(reading);
        if (this.listeners.size === 1) this.probe!.start((value, where) => this.tell(value, where));
        else if (this.last) { const { value, where } = this.last; queueMicrotask(() => { if (mine === reading) this.deliver([reading], value, where); }); }
      },
      stop: () => {
        if (!mine) return;
        this.listeners.delete(mine); mine = null;
        if (!this.listeners.size) { this.probe!.stop(); this.last = null; }
        this.settle?.();
      },
    };
  }

  /** Told after each reading reached every host. Prefer watchRaises: most readings raise nobody. */
  after: ((value: FullscreenReading) => void) | null = null;
  private settle: (() => void) | null = null;

  /**
   * The stage puts the windows back in depth order after a raise (a full-screen program's arrival raises the window of each character
   * it now covers). `covered` says, per character on stage, whether a program covers its display; `restack` runs only after a reading
   * that newly covered someone (that is the one that raised a window). A reading about another display, a repeat or an end raises
   * nobody, so it does not touch the windows either (I-297 follow-up).
   */
  watchRaises(covered: () => Iterable<readonly [string, boolean]>, restack: () => void): () => void {
    let was = new Map<string, boolean>();
    this.after = () => {
      const now = new Map(covered());
      let raised = false;
      for (const [key, on] of now) if (on && !was.get(key)) raised = true;
      was = now;
      if (raised) restack();
    };
    // She moved to another display (or the stage did): who is covered changed with no reading (she raised her own window); take it as the new
    // state, so the next reading is judged against it and does not restack for something already seen (Codex T-1539 groups 25, 26).
    this.settle = () => { was = new Map(covered()); };
    return this.settle;
  }

  private tell(value: FullscreenReading, where?: Rect): void {
    this.last = { value, ...(where ? { where } : {}) };
    this.deliver([...this.listeners], value, where);
  }

  /** The one way a reading reaches hosts, live or replayed to a late joiner: a throwing listener never skips the others or the restack (DeepSeek c603 finding 5). */
  private deliver(targets: Iterable<FullscreenListener>, value: FullscreenReading, where?: Rect): void {
    for (const listener of targets) { try { listener(value, where); } catch (error) { console.error(error); } }
    try { this.after?.(value); } catch (error) { console.error(error); }
  }
}
