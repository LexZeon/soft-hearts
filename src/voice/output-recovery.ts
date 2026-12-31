/**
 * 2026-12-21: the browser says the sound device under her voice failed (an `error` event: the AudioContext is stopped, its clock stands, what
 * was scheduled on it waits). One recovery per context puts the same context back to work, so the sentence goes on where it stood:
 *   look which device is wanted now (./output-sink.ts) → wake the one it is on → resume → see the clock go.
 * It is the same for a chosen device and for the system default, and for every order in which the browser tells it (Chromium raises the error
 * when the stream fails and again when the list no longer has the device; `devicechange` comes before, between or after): a second error joins
 * the recovery under way, a `devicechange` makes it look again at once.
 *
 * It gives up when a device that is proven awake does not carry the context within RECOVER_AWAKE_MS (the context itself is wedged), or after
 * RECOVER_LIMIT_MS (no device woke). Then the context is replaced and whoever was speaking moves over (audio-output.ts `lost`).
 * Pure: the clock, the timers and the four steps are injected.
 */
import { sinkOf, type AwakeDevice } from './output-sink';

/** Longest one recovery may take: a sleeping device needs 13 s and more (measured 2026-12-21). */
export const RECOVER_LIMIT_MS = 20_000;
/** On a device that plays other sound, a context that has not run for this long will not. */
export const RECOVER_AWAKE_MS = 5_000;
/** Asked again after this long, or at once when a device comes or goes. */
export const RECOVER_RETRY_MS = 500;
const RESUME_MS = 1_500, LOOK_MS = 50, LOOKS = 6;

export interface RecoveryPorts {
  now(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Put the context on the device wanted now; resolves whatever came of it. */
  align(context: AudioContext): Promise<unknown>;
  /** Play something inaudible on that device (./media-wake.ts `wakeDevice`); null: this shell cannot tell. */
  wake(id: string, limitMs: number): Promise<AwakeDevice> | null;
  /** Still the window's context. */
  current(context: AudioContext): boolean;
}
interface Run { readonly context: AudioContext; readonly done: Promise<boolean>; again: boolean; stir: (() => void) | null }

export class OutputRecovery {
  private run: Run | null = null;
  constructor(private readonly ports: RecoveryPorts) {}

  /** The recovery under way on `context`, if any. */
  working(context: AudioContext | null): Promise<boolean> | null { return context && this.run?.context === context ? this.run.done : null; }

  /** A device came or went: look again now. */
  stir(): void { const run = this.run; if (run) { run.again = true; run.stir?.(); } }

  /** True: the same context plays again. False: it will not. Call only when none is `working`; never rejects. */
  start(context: AudioContext): Promise<boolean> {
    let finish!: (up: boolean) => void;
    const run: Run = { context, done: new Promise<boolean>(resolve => { finish = resolve; }), again: false, stir: null };
    this.run = run;
    void this.work(run).catch(() => false).then(up => { if (this.run === run) this.run = null; finish(up); });
    return run.done;
  }

  private async work(run: Run): Promise<boolean> {
    const { context } = run, until = this.ports.now() + RECOVER_LIMIT_MS, left = () => Math.max(0, until - this.ports.now());
    let awakeFrom: number | null = null;
    await this.wait(run, null, 0); // the browser raises the error first and stops the context after it
    for (;;) {
      run.again = false;
      await this.wait(run, this.ports.align(context), left(), false);
      if (!this.ports.current(context) || context.state === 'closed') return false;
      if (context.state !== 'running') {
        const waking = this.ports.wake(sinkOf(context), left());
        const device = waking && await this.wait(run, waking, left());
        if (waking && !device) void waking.then(late => late.release(), () => {});
        if (device?.awake) awakeFrom ??= this.ports.now();
        // Not proven awake: resuming there could hold the page (output-sink.ts), and there is nothing to hear.
        if (!waking || device?.awake) { try { await this.wait(run, context.resume().catch(() => {}), Math.min(RESUME_MS, left())); } catch { /* asked again below */ } }
        device?.release();
      }
      if (await this.goes(run)) return true;
      const now = this.ports.now();
      if (!this.ports.current(context) || now >= until || (awakeFrom !== null && now - awakeFrom >= RECOVER_AWAKE_MS)) return false;
      if (!run.again) await this.wait(run, null, RECOVER_RETRY_MS);
    }
  }

  /** The context runs and its clock is seen going. */
  private async goes(run: Run): Promise<boolean> {
    const { context } = run, from = context.currentTime;
    for (let look = 0; look < LOOKS && context.state === 'running'; look++) {
      await this.wait(run, null, LOOK_MS, false);
      if (context.state === 'running' && context.currentTime > from) return true;
    }
    return false;
  }

  /** `work`, at most `ms`; a device that comes or goes ends the wait too (`stirred`). */
  private wait<T>(run: Run, work: Promise<T> | null, ms: number, stirred = true): Promise<T | undefined> {
    return new Promise(resolve => {
      let over = false;
      const finish = (value?: T) => { if (over) return; over = true; this.ports.timers.clear(timer); run.stir = null; resolve(value); };
      const timer = this.ports.timers.set(() => finish(), ms);
      if (stirred) run.stir = () => finish();
      void work?.then(finish, () => finish());
    });
  }
}
