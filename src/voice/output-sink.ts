/**
 * I-177 batch 2 (docs/claude/2026-11-22-i177-batch2.md): her cloud voice plays on the highest available output of the user's 「听」 list.
 * (plan v2: "听"那一列管她所有的声音).
 *
 * Drama 3 and Bailian (and everything else on the window's shared output: feeding cues, the waiting hum, her short call sounds, the I-150
 * wake tone) go through one AudioContext per window (./audio-output.ts). `AudioContext.setSinkId` (Chromium 110+, Electron 45 is Chromium
 * 140) moves that whole context to another output device, so routing it moves all of them together, the wake tone included.
 *
 * `OutputSink.align(context)` asks `choose()` for the device wanted now (null or '' = the system default: an empty list, or none of its
 * entries plugged in), compares with the context's current sink and switches only when they differ. A switch that fails or takes longer
 * than SINK_SWITCH_TIMEOUT_MS never holds her voice: it falls back to the system default (a device that disappeared ends up there too, on
 * the next check). Aligns on one context run one after another. The free system voice (speechSynthesis) cannot be routed and keeps the
 * system output; the settings page says so.
 *
 * 2026-12-21 (docs/claude/2026-12-21-voice-follows-headphones.md, "19：39闪退了"): `setSinkId` waits for the device ON the window's main thread, and when a sleeping
 * device needs more than Chromium's 10 s authorization limit the page is stopped by the browser at the first sound (measured: 13 s frozen,
 * then render-process-gone, exit code 0x80000003). So a context is only ever moved to a device that is proven awake: `prepare(id)` plays
 * something inaudible on it first (./media-wake.ts wakeDevice, asynchronous, nothing stalls). Until then she stays where she can be heard.
 */

/** What this file needs of an AudioContext (TypeScript's DOM types do not have AudioContext.setSinkId yet). */
export interface SinkContext { setSinkId?(sinkId: string): Promise<void>; readonly sinkId?: unknown }
export type SinkResult = 'same' | 'moved' | 'unsupported';
/** The answer of `prepare`: something inaudible is playing on the device (until `release`), or it could not be made to. */
export interface AwakeDevice { readonly awake: boolean; release(): void }
export interface OutputSinkOptions {
  /** The output device id wanted now; null or '' = the system default. Rejecting counts as the default. */
  choose(): Promise<string | null>;
  /** 2026-12-21: wake that device ('' = the system default) before the context moves to it. null: this shell cannot (no `Audio`), the move is made directly. */
  prepare?(id: string): Promise<AwakeDevice> | null;
  /** Is the device the context plays on now still there? Absent or unknown: yes. */
  present?(id: string): Promise<boolean>;
  timeoutMs?: number;
  /** 2026-12-01: longest `choose()` may take (it can list devices, which has no limit of its own); then the context stays where it is. */
  chooseTimeoutMs?: number;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

/** Longest a device switch may take before it is given up (and the system default used). */
export const SINK_SWITCH_TIMEOUT_MS = 3000;
/**
 * Longest the choice of the wanted device may take (2026-12-01, voice slow on a cold machine): `choose()` lists the devices
 * (enumerateDevices) when the user has a 「听」 list, and that call has no time limit; one that hung kept her voice held for good
 * (SharedAudioOutput.acquire waits for the align). After this long the context stays on the device it is on.
 */
export const SINK_CHOOSE_TIMEOUT_MS = 2000;

/** This window's AudioContext can be routed to a chosen output (Electron 45: yes). */
export function sinkSupported(context: unknown = (globalThis as { AudioContext?: { prototype?: unknown } }).AudioContext?.prototype): boolean {
  return !!context && typeof (context as SinkContext).setSinkId === 'function';
}

const currentSink = (context: SinkContext): string => typeof context.sinkId === 'string' ? context.sinkId : '';

/** The device a context plays on ('' = the system default). */
export const sinkOf = (context: AudioContext): string => currentSink(context as unknown as SinkContext);

export class OutputSink {
  private chain: Promise<unknown> = Promise.resolve();
  /** Switches made and fallbacks to the default, for tests and diagnostics (no device names). */
  readonly stats = { moved: 0, fallbacks: 0, asleep: 0 };
  /** A move is under way: she is not (yet) on the device that is wanted. */
  get moving(): boolean { return this.open > 0; }
  private open = 0;
  /**
   * The device `context` is on while a move is under way is gone. Asked before the other one is woken (2026-12-23): the browser has one audio thread, and a list asked for
   * after that comes when the device is up, up to half a minute later. No answer yet: still there.
   */
  left(context: AudioContext): boolean { return this.moving && this.gone === context as unknown; }
  /**
   * A device came or went, whatever else is under way (2026-12-23). From now on only a list asked for after this counts: an answer to a question asked before it says
   * nothing about the devices there are now (2026-12-24, review c628). The `align` that follows asks again, at once: its own turn comes after the move, when it
   * may only find the context on the wanted output and return (review c629). The answer may not come until the other device is up.
   */
  changed(): void { if (this.moving) this.changes++; }
  /** The context of the move under way, and the changes there had been when its last question was asked. */
  private on: SinkContext | null = null;
  private askedAfter = 0;
  /**
   * The clock of `context` going means that the device under it is there. `sounding`: something plays on it (the wake tone), so that clock is the device's own; after a
   * long silence the browser closes the device and moves the clock by itself, which proves nothing once a device came or went.
   */
  proves(context: AudioContext, sounding: boolean): boolean { return !this.left(context) && (sounding || this.answered === this.changes); }
  /** Devices that came or went during a move, and how many of those the last answer was asked after. */
  private changes = 0;
  private answered = 0;
  private gone: SinkContext | null = null;
  private asked = 0;
  private lookBehind(context: SinkContext): void {
    const asked = ++this.asked, changes = this.askedAfter = this.changes;
    void this.stranded(context as unknown as AudioContext).then(gone => { if (asked === this.asked && changes === this.changes) { this.gone = gone ? context : null; this.answered = changes; } });
  }
  /** Calls of `align`: one that comes while the choice is being asked for finds nobody waiting to hear it. */
  private calls = 0;
  /** Ends a wait for a device to wake, so that the choice is looked at again (set while one is waited for). */
  private askAgain: (() => void) | null = null;
  constructor(private readonly options: OutputSinkOptions) {}

  /** Put `context` on the wanted output. Never rejects. */
  align(context: AudioContext): Promise<SinkResult> {
    this.calls++;
    this.askAgain?.(); // a sleeping device can take a minute: the choice made now must not stand in line behind it
    if (this.moving && this.askedAfter !== this.changes) this.lookBehind(this.on!);
    const run = this.chain.then(() => this.once(context as unknown as SinkContext), () => this.once(context as unknown as SinkContext));
    this.chain = run.catch(() => undefined);
    return run.catch(() => 'same' as const);
  }

  /** The device `context` plays on now is still there (unknown counts as yes). */
  async stranded(context: AudioContext): Promise<boolean> {
    try { return this.options.present ? !(await this.options.present(currentSink(context as unknown as SinkContext))) : false; } catch { return false; }
  }

  private async once(context: SinkContext): Promise<SinkResult> {
    if (!sinkSupported(context)) return 'unsupported';
    const before = currentSink(context);
    let heard = this.calls, wanted = await this.wanted(before);
    if (wanted === before) return 'same';
    this.open++; this.on = context; this.gone = null; this.lookBehind(context);
    try {
      for (let tries = 0; ; tries++) {
        const moved = await this.wakeAndSwitch(context, wanted, wanted, heard);
        if (moved === 'moved') { this.stats.moved++; return 'moved'; }
        if (moved === 'failed') break;
        if (moved === 'replaced') tries--; // somebody chose again while it woke: not the device's doing
        // The device woke, but meanwhile another one is wanted (unplugged, the list changed): that one, a few times at most.
        heard = this.calls; wanted = await this.wanted(before);
        if (wanted === before) return 'same';
        if (tries >= 2) break;
      }
      // The chosen device refused, hung or never woke: the system default, never silence on a device that is gone.
      this.stats.fallbacks++;
      if (wanted !== '' && currentSink(context) !== '' && await this.wakeAndSwitch(context, '', wanted, heard, true) === 'moved') { this.stats.moved++; return 'moved'; }
      return currentSink(context) === before ? 'same' : 'moved';
    } finally { this.open--; }
  }

  /** The output wanted now ('' = the system default), for a context that is about to be built. Never rejects. */
  want(): Promise<string> { return this.wanted(''); }

  /** `before`: the answer when the list does not come in time. */
  private async wanted(before: string): Promise<string> { try { return (await this.chosen(before)) ?? ''; } catch { return ''; } }

  /**
   * Wake `id`, check that it is still the one wanted, and only then move the context there. The browser has one audio thread: while it opens this very
   * device it lists none, so no answer in time is not another choice (2026-12-23: she spoke again meanwhile, and the wake of the user's own output was dropped).
   * `heard`: the calls there had been when `choice` was asked for. One more since: it is asked again before the wait, or the newer choice would stand in line behind a
   * sleeping device (2026-12-24).
   */
  private async wakeAndSwitch(context: SinkContext, id: string, choice: string, heard: number, settled = false): Promise<'moved' | 'failed' | 'changed' | 'replaced'> {
    const waking = this.options.prepare?.(id) ?? null;
    if (!waking) return await this.switch(context, id) ? 'moved' : 'failed';
    const answer = waking.catch((): AwakeDevice => ({ awake: false, release() {} }));
    let device: AwakeDevice | null = null;
    while (!device) {
      if (heard === this.calls) {
        device = await Promise.race([answer, new Promise<null>(resolve => { this.askAgain = () => resolve(null); })]);
        this.askAgain = null;
        if (device) break;
      }
      heard = this.calls;
      this.lookBehind(context); // a device came or went, or she speaks again
      if (await this.wanted(choice) !== choice) { void answer.then(late => late.release()); return 'replaced'; }
    }
    try {
      if (!device.awake) { this.stats.asleep++; return 'failed'; } // never setSinkId to a device that is not running: that is the frozen, then dead, page
      if (!settled && await this.wanted(id) !== id) return 'changed';
      return await this.switch(context, id) ? 'moved' : 'failed';
    } finally { device.release(); }
  }

  /** `choose()` within SINK_CHOOSE_TIMEOUT_MS; past that the device the context is on now (a throw counts as the default, as before). */
  private chosen(current: string): Promise<string | null> {
    return new Promise<string | null>(resolve => {
      let done = false;
      const timer = this.timers.set(() => finish(current), this.options.chooseTimeoutMs ?? SINK_CHOOSE_TIMEOUT_MS);
      const finish = (id: string | null) => { if (done) return; done = true; this.timers.clear(timer); resolve(id); };
      try { Promise.resolve(this.options.choose()).then(id => finish(id), () => finish('')); } catch { finish(''); }
    });
  }

  private get timers(): NonNullable<OutputSinkOptions['timers']> {
    return this.options.timers ?? { set: (callback: () => void, ms: number) => setTimeout(callback, ms), clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  }

  private switch(context: SinkContext, id: string): Promise<boolean> {
    const timers = this.timers;
    return new Promise<boolean>(resolve => {
      let done = false;
      const finish = (ok: boolean) => { if (done) return; done = true; timers.clear(timer); resolve(ok); };
      const timer = timers.set(() => finish(false), this.options.timeoutMs ?? SINK_SWITCH_TIMEOUT_MS);
      try { Promise.resolve(context.setSinkId!(id)).then(() => finish(true), () => finish(false)); } catch { finish(false); }
    });
  }
}
