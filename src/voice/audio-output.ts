/**
 * One warm, reused Web Audio output per window (R02; 2026-11-05 freeze).
 *
 * Creating an AudioContext and waiting for its output device to run is the only
 * unbounded step in the Bailian path, and it used to happen for every utterance
 * (and every reply segment) *before* the synthesis request was even sent, then
 * the context was closed again. This owner pays the device start once, keeps the
 * context while speech is active, suspends it only after a long idle period, and
 * measures how long each cold or suspended start took.
 *
 * The start itself is bounded (2026-11-04, she went mute after a start in a hidden
 * window): a start that has not run within AUDIO_OUTPUT_START_TIMEOUT_MS is given up and
 * whoever waited fails through the usual playback error path. A start still waiting when
 * the window becomes visible again is asked again at once, and one that was given up while
 * the window was hidden is retried once when it is shown.
 *
 * How a start waits, and why a context is built only once: the head of ./output-parts.ts.
 */
import { uiText } from '../foundation/ui-language';
import { OutputWake, startWakeTone } from './output-wake/wake';
import { OutputSink, sinkOf } from './output-sink'; // I-177 batch 2: the user's 「听」 list
import { untilCarried } from './output-move'; // 2026-12-23: a reading that begins while the wanted output still opens
import { OutputRecovery } from './output-recovery'; // 2026-12-21: the device under her voice failed
import { MediaWake, createInaudibleElement, DEVICE_WAKE_LIMIT_MS, inaudibleSupported } from './media-wake'; // 2026-12-01: wakes the browser's sound service before the first context
import type { OutputWhere } from '../../shared/voice/journal-entries';
import { OutputBus } from './output-bus'; // I-177 batch 2: her voice ducks while the user starts talking over her
import { AUDIO_CONTEXT_BUILD_MEASURE, AUDIO_CONTEXT_MUTE_BUILD_MS, AUDIO_CONTEXT_MUTE_GAP_MS, AUDIO_CONTEXT_MUTE_MAX_REBUILDS, AUDIO_OUTPUT_BROKEN_AFTER_FAILURES, AUDIO_OUTPUT_IDLE_MS,
  AUDIO_OUTPUT_RETRY_MS, AUDIO_OUTPUT_START_TIMEOUT_MS, defaultAudioTimers, documentVisibility, quietClose, SINK_GRACE_MS, SINK_STRANDED_MS,
  type AudioOutputLease, type AudioOutputTimers, type AudioOutputVisibility, type OutputInterruption } from './output-parts';
export * from './output-parts';
export type { SharedAudioOutputOptions } from './output-options';
import type { PendingStart, SharedAudioOutputOptions } from './output-options';
import { outputDelayMs } from './playback-clock';
import { HerPlace } from './stand-in/place'; // 2026-12-24: the next output of her list while the first one opens

export class SharedAudioOutput {
  private context: AudioContext | null = null;
  /** The browser broke the current context (error event, or wedged): replace it before the next start. */
  private broken = false;
  /** Starts in a row on the current context that used their whole budget with the window visible. */
  private failedStarts = 0;
  private pending: PendingStart | null = null;
  private holders = 0;
  private idle: unknown = null;
  private replacing: unknown = null;
  private disposed = false;
  /** A start failed or was given up while the window was hidden: try once more when it is shown. */
  private retryOnVisible = false;
  private unwatch: (() => void) | null = null;
  /** The idle suspend asked of this context and not settled yet (the context still reads "running" meanwhile). */
  private suspending: { context: AudioContext; done: Promise<void> } | null = null;
  /** How long the most recent device start (create or resume) took, for diagnostics. */
  lastStartMs: number | undefined;
  /** Contexts this output has built (the stall the window shows), and how long the last build blocked. */
  builds = 0;
  lastBuildMs: number | undefined;
  /** The context was built in about 10 s or more (probably a silent output): replaced once when idle. Cleared by that build. */
  private muteSuspect = false;
  private muteRebuilds = 0;
  private muteBuiltAt = -Infinity;
  /** The current context is suspected to be silent (tests, diagnostics). */
  get suspectedMute(): boolean { return this.muteSuspect; }
  /** How long her sound is still on its way to the room after it was stopped here (ms; a Bluetooth headset: 200–300); 0: no output, or it does not say. */
  get delayMs(): number { const context = this.usable(); return context ? outputDelayMs(context) : 0; }

  /** I-150: the inaudible wake tone before she speaks; null on a private output. */
  private readonly waker: OutputWake | null;
  /** I-177 batch 2: the output device from the user's list, and the duck stage in front of the output. */
  private readonly sink: OutputSink | null;
  /** 2026-12-01: the inaudible media element that wakes the browser's sound service before the first context is built (./media-wake.ts); null on a private output. */
  private readonly media: MediaWake | null;
  /** 2026-12-21: one recovery per context after the browser reported its device failed. */
  private readonly recovery: OutputRecovery;
  /** 2026-12-24: where a line of hers plays while the first output still opens (./stand-in/place.ts). */
  private readonly place: HerPlace;
  private readonly leases = new Set<AudioOutputLease>();
  /** The clock of the context as it was last known to matter (a reading took it, a recovery ended): what `where` compares with. */
  private seen: { context: AudioContext; time: number; at: number } | null = null;
  /** A rebuild is waiting for the media element (never two at once). */
  private replaceGate = false;
  /** Only on a shared output (a private per-player one is never ducked: it is not the window's voice). */
  readonly bus: OutputBus | null;

  constructor(private readonly options: SharedAudioOutputOptions = {}) {
    const wake = options.wake;
    this.waker = wake === false || (wake === undefined && options.idleMs !== undefined && options.idleMs <= 0) ? null : new OutputWake({
      ...(typeof wake === 'object' ? wake : {}), now: () => this.now(),
      timers: { set: (callback, ms) => this.timers.set(callback, ms), clear: handle => this.timers.clear(handle) }, held: () => this.leases.size > 0,
      start: context => {
        const signal = typeof wake === 'object' && wake.start ? wake.start(context) : startWakeTone(context);
        const media = this.media;
        if (!signal || !media?.supported) return signal;
        void media.hold(); // 2026-12-01: the inaudible media element plays as long as the tone does (it keeps the browser's output stream open)
        return { startedAt: signal.startedAt, stop: () => { try { signal.stop(); } finally { media.release(); } } };
      },
    });
    this.media = options.media !== undefined ? options.media
      : options.idleMs !== undefined && options.idleMs <= 0 ? null
        : new MediaWake({ supported: inaudibleSupported, create: createInaudibleElement, opened: options.opened, now: () => this.now(), timers: { set: (callback, ms) => this.timers.set(callback, ms), clear: handle => this.timers.clear(handle) } });
    this.sink = options.sink ? new OutputSink({ prepare: id => this.media?.wakeDevice(id) ?? null, ...options.sink }) : null;
    this.bus = options.idleMs !== undefined && options.idleMs <= 0 ? null : new OutputBus();
    this.place = new HerPlace({ stand: options.standIn, slow: options.slow, now: () => this.now(), timers: this.timers, resting: () => this.waker?.resting === true, starting: () => this.pending !== null, start: () => this.running(),
      up: () => { const context = this.usable(); return !!context && context.state === 'running' && !this.pending && !this.suspendingNow(context) && !this.place.dozes(sinkOf(context)); } });
    this.recovery = new OutputRecovery({ now: () => this.now(), timers: { set: (callback, ms) => this.timers.set(callback, ms), clear: handle => this.timers.clear(handle) },
      align: async context => { await this.suspendingNow(context); await this.routed(context); }, wake: (id, limitMs) => this.media?.wakeDevice(id, limitMs) ?? null, current: context => !this.disposed && this.context === context });
  }

  private now(): number { return this.options.now?.() ?? performance.now(); }
  private get timers(): AudioOutputTimers { return this.options.timers ?? defaultAudioTimers; }
  private get idleMs(): number { return this.options.idleMs ?? AUDIO_OUTPUT_IDLE_MS; }
  private get startTimeoutMs(): number { return this.options.startTimeoutMs ?? AUDIO_OUTPUT_START_TIMEOUT_MS; }
  private get visibility(): AudioOutputVisibility | null {
    return this.options.visibility === undefined ? documentVisibility() : this.options.visibility;
  }
  private hidden(): boolean { try { return this.visibility?.hidden() === true; } catch { return false; } }

  /**
   * Build this window's context now, if there is none, without waiting on it (2026-11-05). Building is the step that can
   * block the window for seconds, so the caller picks a moment where that shows least (while the model loads). Nothing
   * is resumed here; if the browser starts the new context, the usual idle period suspends it. Returns whether it built.
   */
  warm(): boolean {
    if (this.disposed || this.pending || this.usable()) return false;
    const waking = this.wakeToBuild();
    if (waking) {
      this.warming = true;
      // 2026-12-01: a cold sound engine blocks the first `new AudioContext()` for 13 s and ends on an empty output; with the inaudible media
      // element already playing the build takes ~50 ms and is real (./media-wake.ts). Started here, not waited for: the build follows when it
      // plays, or after its limit (the old direct build; she is never left without a voice). Nothing blocks, so this returns false now.
      void waking.then(device => { this.warming = false; try { if (!this.disposed && !this.pending && !this.usable()) this.warmNow(device.at); } finally { this.place.over(); device.release(); } });
      return false;
    }
    return this.warmNow();
  }

  /**
   * 2026-12-22: the output her list gives, and what a build needs awake before it (./media-wake.ts wakeForBuild). The new context opens on that output at
   * once (`at`), instead of on the system default and a move after. null: no element here, built directly.
   */
  private wakeToBuild(): ReturnType<MediaWake['wakeForBuild']> {
    const media = this.media;
    if (!this.sink || !media?.supported) return media?.wakeForBuild() ?? null;
    const wanted = this.sink.want();
    const stood = this.place.before(wanted);
    return wanted.then(async id => {
      await stood;
      const device = (await media.wakeForBuild(id)) ?? { awake: false, at: '', release() {} };
      if (device.awake) this.place.answered();
      return device;
    });
  }

  private warmNow(at = ''): boolean {
    try { this.build(at); } catch { return false; }
    // a built context is not a running device. On the user's machine the first
    // resume() pays the cold device start (6.5 s measured), and when that was the first reading's resume she was silent for
    // that long and the user's next message cancelled her. Starting the device here, off the speaking moment, moves that
    // wait to init (resume is asynchronous: no frame stall). A start given up while hidden is retried when shown.
    this.prewarm();
    this.scheduleIdle();
    return true;
  }

  /**
   * Start the device early without holding it (chat send, preview click). Once it runs, the
   * usual idle period starts unless someone holds it by then, so a prewarm that no speech
   * follows (failed or cancelled reply, read-aloud off) does not keep the device running (X-088).
   */
  prewarm(): void { if (!this.disposed) void this.running().then(() => this.scheduleIdle(), () => {}); }

  /**
   * I-150: speech is coming on this output (a chat was sent, a reply or her own line starts, a preview): start the device as
   * prewarm() does and play the inaudible wake tone on it until KEEP_AFTER after the last use (./output-wake/wake.ts). Never
   * builds a context (building is what froze her, 2026-11-05): without one there is nothing to wake. `still`: asked again when the output is up.
   */
  wake(lead = true, still?: () => boolean): void {
    const context = this.usable();
    if (this.disposed || !this.waker) return;
    // c642 22: asked while the context is still being built: asked again once it is there (build()). Never a reason to build one.
    if (!context) { if (this.warming || this.pending) this.asked = { lead, still }; return; }
    this.waker.request(context.state === 'running' && !this.pending && !this.suspendingNow(), lead, still);
    // The tone starts at once on the running output (as before); routing runs beside it and restarts it, cold, if the device changes.
    void this.running().then(running => { this.waker?.running(running); this.scheduleIdle(); if (this.sink) void this.routed(running); }, () => {});
  }

  /** I-177 batch 2: a device was plugged or unplugged (`devices`), or the list changed: put the context on the wanted output now (2026-12-21: a resting one too, so it wakes on the right device). */
  sinkChanged(devices = true): void {
    const context = this.usable();
    if (devices) this.sink?.changed();
    if (!this.disposed && context && this.sink) void this.routed(context);
    this.recovery.stir();
  }

  /** I-177 batch 2: her voice quieter (level below 1) or back (1), eased over `ms`; only the volume, never a stop. */
  duck(level: number, ms: number): void { this.bus?.set(level, ms); this.place.duck(level); }

  /** I-177 batch 2: `context` on the wanted output. A move wakes the new device from cold (its first sound waits for the lead). Never rejects. */
  private async routed(context: AudioContext): Promise<AudioContext> {
    if (!this.sink) return context;
    if (!this.sink.moving) this.moveBegan = this.now(); // whoever began the move: one short wait for it, not one for every sentence
    if ((await this.sink.align(context)) !== 'moved' || this.context !== context) return context;
    this.media?.setSink(sinkOf(context)); // the media element follows the 「听」 list too
    this.waker?.moved(); if (context.state === 'running') this.waker?.running(context);
    return context;
  }

  /** A reading is about to start: on the wanted device if that is quick; on the present one meanwhile; after a longer wait only when that one does not carry her (./output-move.ts). */
  private async routedForNow(context: AudioContext, sink: OutputSink): Promise<void> {
    const move = this.routed(context);
    await untilCarried({ move, now: () => this.now(), timers: this.timers, graceMs: Math.max(0, this.moveBegan + SINK_GRACE_MS - this.now()), limitMs: SINK_STRANDED_MS,
      time: () => context.currentTime, here: () => sink.proves(context, this.waking), over: () => this.usable() !== context });
  }
  private moveBegan = -Infinity;
  /** The running context, on the output her first sound belongs on. One that failed during that wait (nobody holds it yet, so nobody is told) is not handed out. */
  private async ready(): Promise<AudioContext> {
    for (let tries = 0; ; tries++) {
      const context = await this.running();
      if (!this.sink) return context;
      await this.routedForNow(context, this.sink);
      if (tries >= 2 || (this.usable() === context && context.state === 'running')) return context;
    }
  }

  /**
   * The browser reported the device under `context` failed (chosen or the default, whatever else is under way): one recovery, which a second report joins.
   * Whoever speaks waits with the sound; a start that waits on this context waits for the outcome.
   */
  private recover(context: AudioContext): void {
    if (this.recovery.working(context)) return;
    const working = this.recovery.start(context);
    this.look(context); this.tell(context, 'held');
    void working.then(up => {
      if (this.disposed || this.context !== context) return;
      if (!up) { this.lost(); return; }
      this.waker?.running(context); this.look(context);
      this.tell(context, 'back'); this.scheduleIdle();
    });
    if (this.pending) this.attempt(this.pending); // after the line above: it hears the outcome second
  }

  /** The current context will not play again (closed by the browser, or no recovery): whoever speaks moves to a new one at once, otherwise it is replaced while nothing plays. */
  private lost(): void {
    const context = this.context;
    this.broken = true;
    if (this.pending) this.attempt(this.pending);
    if (context) this.tell(context, 'lost');
    this.replaceWhenIdle();
  }

  private tell(context: AudioContext, how: OutputInterruption): void { for (const lease of [...this.leases]) if (lease.context === context) { try { lease.interrupted?.(how); } catch { /* one holder never stops another */ } } }
  private look(context: AudioContext): void { this.seen = { context, time: context.currentTime, at: this.now() }; }
  /** The clock has not moved since it was last looked at, over a second ago. */
  private stands(context: AudioContext): boolean { const seen = this.seen; return seen?.context === context && context.currentTime <= seen.time && this.now() - seen.at > 1_000; }

  /**
   * 2026-12-21: what this page can honestly say about where her voice comes out, a closed word for the record of a reading ("played" alone claimed too much):
   * 'silent': no device runs under it (the clock is not going, or the context was built on an empty output); 'moving': another device is wanted and not up yet;
   * 'chosen': a device of the 「听」 list; 'default': the system's. A page cannot know a volume at zero, a muted speaker or an ear with no earbud in it.
   */
  get where(): OutputWhere {
    if (this.place.away) return 'chosen';
    const context = this.context; // the real one, whatever this owner plans to do with it
    if (!context || context.state !== 'running' || this.muteSuspect || this.stands(context)) return 'silent';
    return this.sink?.moving ? 'moving' : sinkOf(context) ? 'chosen' : 'default';
  }

  /** The clock of the system's speaker while her sound really runs on it; null: she is somewhere else, or was quiet so long that the browser closed it (its clock goes on without a device). */
  get speakerClock(): number | null { return this.where === 'default' && this.waker?.resting === false ? this.context!.currentTime : null; }

  /** 2026-12-24: a line of hers plays on the stand-in: the microphone's echo cancelling knows nothing of that output. */
  get standsIn(): boolean { return this.place.away; }

  /** I-150: context time (s) before which her first sound on `context` waits for the wake; -Infinity when the output is warm. */
  wakeReadyAt(context: AudioContext): number { return this.waker?.readyAt(context) ?? -Infinity; }

  /** I-150: milliseconds a first sound starting now (the system voice) still waits for the wake; 0 when warm. */
  wakeHoldMs(): number { return this.waker?.holdMs() ?? 0; }

  /** 2026-12-01: the context clock for the device watch (./device-watch.ts); null when there is no usable context. Never builds one. */
  clockProbe(): { running: boolean; time: number } | null {
    const clock = this.place.clock; // her line plays on the stand-in
    if (clock !== null) return { running: true, time: clock };
    const context = this.usable();
    return context ? { running: context.state === 'running' && !this.pending && !this.suspendingNow(context), time: context.currentTime } : null;
  }

  /**
   * 2026-12-22: the output under her voice is slow to open and she is wanted (./output-hold/hold.ts): the inaudible tone goes on and the idle rest is left
   * out until this is taken back. A resting one is started now, so that it is up before she is needed.
   */
  keep(on: boolean): void {
    if (this.kept === on || this.disposed) return;
    this.kept = on;
    this.waker?.keep(on);
    if (on) { this.cancelIdle(); this.wake(false); } else this.scheduleIdle();
  }
  private kept = false;
  private warming = false;
  private asked: { lead: boolean; still?: () => boolean } | null = null;
  /** The output her context is on ('' = the system default); null without one. */
  get output(): string | null { const context = this.usable(); return context ? sinkOf(context) : null; }

  /** I-150: the wake tone is playing (tests, diagnostics). */
  get waking(): boolean { return this.waker?.active === true; }

  /** Hold a running context. The caller must release it exactly once. */
  async acquire(): Promise<AudioOutputLease> {
    if (this.disposed) throw new Error(uiText('语音播放器已关闭。'));
    this.options.used?.();
    const before = this.now(); // how long she waits for her device counts from here, whoever is asked to stand in meanwhile
    const wasRunning = !!this.usable() && this.context!.state === 'running' && !this.pending && !this.suspendingNow();
    const instead = this.options.standIn ? await this.place.take() : null;
    if (instead) return instead;
    if (this.disposed) throw new Error(uiText('语音播放器已关闭。'));
    this.holders++;
    this.waker?.use(true);
    this.cancelIdle();
    let context: AudioContext;
    try { context = await this.ready(); }
    catch (error) { this.holders--; this.waker?.use(false); this.scheduleIdle(); throw error; }
    let released = false;
    let destination: AudioNode | undefined;
    try { destination = this.bus?.input(context); } catch { destination = undefined; }
    this.look(context);
    const lease: AudioOutputLease = {
      context,
      destination,
      limited: !!destination && this.bus?.limited === true,
      startMs: wasRunning ? 0 : Math.max(0, this.now() - before),
      release: () => {
        if (released) return;
        released = true;
        this.leases.delete(lease);
        this.holders = Math.max(0, this.holders - 1);
        this.waker?.use(false);
        this.scheduleIdle();
      },
    };
    this.leases.add(lease);
    return lease;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelIdle();
    this.close();
    this.retryOnVisible = false;
    this.place.dispose();
    this.watch();
  }

  /** The current context if a start may use it: not closed, not broken by the browser. */
  private usable(): AudioContext | null {
    const context = this.context;
    return context && !this.broken && context.state !== 'closed' ? context : null;
  }

  /** Build the window's context (the one step that blocks the window), replacing a closed or broken one. */
  private build(at = ''): AudioContext {
    this.cancelReplace();
    this.waker?.halt(); // a tone on the old context goes with it
    this.bus?.detach(); // and the duck stage (the new context gets its own at the same level)
    const before = this.now();
    const context = this.construct(at);
    this.lastBuildMs = Math.max(0, this.now() - before);
    // 2026-12-01: a build that took about as long as Chromium's 10 s output-device authorization limit very likely ended on an empty output
    // (the clock runs, the mouth moves, no sound). It is replaced once, while nothing plays or waits (replaceWhenIdle), when the engine is warm.
    if (this.muteSuspect) { this.muteSuspect = false; this.muteRebuilds++; }
    this.muteBuiltAt = this.now();
    if (this.lastBuildMs >= AUDIO_CONTEXT_MUTE_BUILD_MS) {
      if (this.muteRebuilds < AUDIO_CONTEXT_MUTE_MAX_REBUILDS) this.muteSuspect = true;
      else { try { console.warn('audio output: the context was slow to build again; kept (probably silent)'); } catch { /* no console */ } } // nothing more is tried: the current one stays
    }
    this.builds++;
    const old = this.context;
    this.context = context; this.broken = false; this.failedStarts = 0;
    if (old && this.suspending?.context === old) this.suspending = null;
    if (old && old !== context) quietClose(old);
    this.media?.setSink(sinkOf(context)); // where the new one opened
    this.follow(context);
    void this.sink?.want().then(id => { if (this.context === context && id !== sinkOf(context)) void this.routed(context); }); // another one chosen while the first one was being woken
    const asked = this.asked; this.asked = null;
    if (this.kept || asked) void Promise.resolve().then(() => this.wake(asked?.lead ?? false, asked?.still)); // the tone that keeps it open went with the old one
    return context;
  }

  private construct(at: string): AudioContext {
    if (this.options.createContext) return this.options.createContext(at);
    const start = performance.now();
    const context = new AudioContext({ latencyHint: 'interactive', ...(at ? { sinkId: at } : {}) } as AudioContextOptions);
    try { performance.measure(AUDIO_CONTEXT_BUILD_MEASURE, { start, end: performance.now() }); } catch { /* Diagnostics only. */ }
    return context;
  }

  /**
   * The browser closing this context (not this owner's own close) marks it for replacement: at once for a start that is waiting on it or a
   * reading on it (they need a device either way), otherwise while nothing plays. A failed device (`error`) is recovered first.
   */
  private follow(context: AudioContext): void {
    const target = context as Partial<EventTarget>;
    if (typeof target.addEventListener !== 'function') return;
    const broke = (event: Event) => {
      if (this.disposed || this.context !== context || this.broken) return;
      if (event.type === 'statechange' && context.state !== 'closed') return;
      if (event.type === 'error' && context.state !== 'closed') this.recover(context); else this.lost();
    };
    try { target.addEventListener('statechange', broke); target.addEventListener('error', broke); } catch { /* Best effort. */ }
  }

  private running(): Promise<AudioContext> {
    if (this.disposed) return Promise.reject(new Error(uiText('语音播放器已关闭。')));
    const pending = this.pending;
    if (pending) {
      // A start that waited through a hidden window is asked again once the window is visible.
      if (pending.hidden && !this.hidden()) this.restart(pending);
      return pending.promise;
    }
    const existing = this.usable();
    // A suspend in flight still reads "running": the request goes through a start that waits for it and resumes.
    if (existing && existing.state === 'running' && !this.suspendingNow() && !this.place.dozes(sinkOf(existing))) return Promise.resolve(existing);
    let resolve!: (context: AudioContext) => void, reject!: (error: Error) => void;
    const promise = new Promise<AudioContext>((done, fail) => { resolve = done; reject = fail; });
    const began = this.now();
    const start: PendingStart = { promise, resolve, reject, began, deadline: began + this.startTimeoutMs, context: null, attempt: 0, timer: null, built: false, hidden: false };
    this.pending = start;
    this.attempt(start);
    this.watch();
    return promise;
  }

  /**
   * One attempt: resume this window's context and wait for it to run. Every attempt of one start shares its budget: a
   * retry gets what is left of it, never a new one. Only when there is no usable context (none built yet, or the browser
   * closed or broke it) is one built here, and that build time is added to the budget.
   */
  private attempt(pending: PendingStart): void {
    if (pending.gated) return;
    pending.hidden = this.hidden();
    if (pending.timer !== null) { this.timers.clear(pending.timer); pending.timer = null; }
    // No usable context: the device a new one opens is woken before it is built, or the build holds the window for 13 s. A failed one: its recovery first.
    // Both inside this start's budget extended by the wait; meanwhile her bubble goes on its own pace (src/voice/device-watch.ts).
    // A resting context that went: the long wait granted to its device goes with it.
    if (pending.resting && this.usable() !== pending.resting) pending.deadline = Math.min(pending.deadline, this.now() + this.startTimeoutMs);
    const waking = this.usable() || pending.built || pending.woken ? null : this.wakeToBuild();
    const resting = this.usable(), dozing = !!resting && this.place.dozes(sinkOf(resting));
    const slowRest = !!resting && !pending.resting && !pending.built && (dozing || (resting.state !== 'running' && this.place.slow(sinkOf(resting))));
    const gate: Promise<unknown> | null = this.recovery.working(resting) ?? waking ?? (slowRest && this.place.free ? this.place.before(Promise.resolve(sinkOf(resting))) : null);
    if (gate) {
      pending.gated = true; pending.attempt++; if (waking) pending.woken = true;
      const waitFrom = this.now();
      void waking?.then(device => { pending.at = device.at; });
      void gate.then(() => {
        pending.deadline += Math.max(0, this.now() - waitFrom); pending.gated = false;
        try { if (this.pending === pending) this.attempt(pending); } finally { void waking?.then(device => device.release()); }
      });
      return;
    }
    let context = this.usable();
    if (!context) {
      if (pending.built) { this.settle(pending, new Error(uiText('音频输出未就绪，请点击试听后重试。'))); return; }
      pending.built = true;
      const before = this.now();
      try { context = this.build(pending.at); } catch (error) { this.settle(pending, error); return; }
      pending.deadline += Math.max(0, this.now() - before);
    }
    const attempt = ++pending.attempt;
    const current = () => this.pending === pending && pending.attempt === attempt;
    pending.context = context;
    // 2026-12-22: a context that rests needs its device again before resume() can answer, and a sleeping one can take longer than the budget: the
    // reading used to fail and stay silent. Asked beside the resume (no wait of its own); the budget starts over once the device answers.
    const device = (context.state !== 'running' || dozing) && !pending.resting && !pending.built ? this.media?.wakeDevice(sinkOf(context)) : null;
    if (device) {
      const asked = context;
      pending.resting = asked; pending.deadline += DEVICE_WAKE_LIMIT_MS;
      void device.then(woke => { woke.release(); return this.woke(pending, asked, woke.awake); });
    }
    const suspending = this.suspendingNow(context);
    const target = context;
    pending.timer = this.timers.set(() => {
      pending.timer = null;
      if (current()) this.settle(pending, new Error(uiText('音频输出未就绪，请点击试听后重试。')));
    }, Math.max(0, pending.deadline - this.now()));
    void (async () => {
      // A late idle suspend lands first; the resume below then runs the device again.
      if (suspending) await suspending;
      if (device && dozing) await new Promise<void>(() => {}); // it 'runs' already: the answer of its device starts the next attempt
      if (target.state !== 'running') await target.resume();
      if (target.state !== 'running') throw new Error(uiText('音频输出未就绪，请点击试听后重试。'));
    })().then(() => { if (current()) this.settle(pending, null); }, error => { if (current()) this.refused(pending, error); });
  }

  /** The resting device answered: the budget starts over. Not up and gone (not merely slow): the graph moves to the output her list gives now, with that one's own time. */
  private async woke(pending: PendingStart, context: AudioContext, awake: boolean): Promise<void> {
    const waiting = () => this.pending === pending && this.usable() === context;
    const again = (ms: number) => { if (waiting()) { pending.deadline = this.now() + ms; this.attempt(pending); } };
    again(this.startTimeoutMs);
    if (awake || !this.sink || !waiting() || !await this.sink.stranded(context) || !waiting()) return;
    again(this.startTimeoutMs + DEVICE_WAKE_LIMIT_MS);
    await this.routed(context);
    again(this.startTimeoutMs);
  }

  /** resume() was refused: ask the same context again shortly (a closed one is replaced at once), inside the budget. */
  private refused(pending: PendingStart, error: unknown): void {
    if (!this.usable()) { this.attempt(pending); return; }
    if (pending.deadline - this.now() <= AUDIO_OUTPUT_RETRY_MS) { this.settle(pending, error); return; }
    if (pending.timer !== null) { this.timers.clear(pending.timer); pending.timer = null; }
    const attempt = pending.attempt;
    pending.timer = this.timers.set(() => {
      pending.timer = null;
      if (this.pending === pending && pending.attempt === attempt) this.attempt(pending);
    }, AUDIO_OUTPUT_RETRY_MS);
  }

  /** The window is visible again while a start still waits: ask the same context again for the same waiters. */
  private restart(pending: PendingStart): void { this.attempt(pending); }

  private settle(pending: PendingStart, failure: unknown): void {
    if (this.pending !== pending) return;
    if (pending.timer !== null) { this.timers.clear(pending.timer); pending.timer = null; }
    this.pending = null; this.place.over(); // up, or given up: her next line is on the first one
    const context = pending.context;
    if (failure === null && context) {
      this.retryOnVisible = false; this.place.answered();
      if (context === this.context) this.failedStarts = 0;
      this.lastStartMs = Math.max(0, this.now() - pending.began);
      this.watch();
      pending.resolve(context);
      return;
    }
    // A failed start keeps its context: the next request resumes the same one (building another is what froze her).
    // Only a context that could not start, again and again, with the window visible counts as broken by the browser.
    const hidden = pending.hidden || this.hidden();
    if (context && context === this.context && !hidden && ++this.failedStarts >= AUDIO_OUTPUT_BROKEN_AFTER_FAILURES) this.broken = true;
    this.retryOnVisible = !this.disposed && hidden;
    this.watch();
    pending.reject(failure instanceof Error ? failure : new Error(String(failure)));
    this.replaceWhenIdle();
  }

  /**
   * A closed or broken context is rebuilt while nothing holds or waits for the output, in a task of its own, so the
   * stall does not land on a reading; while a reading holds it, this waits for the release.
   */
  private replaceWhenIdle(): void {
    const context = this.context;
    if (this.disposed || !context || (!this.broken && !this.muteSuspect && context.state !== 'closed') || this.holders > 0 || this.pending || this.replacing !== null || this.replaceGate) return;
    this.replacing = this.timers.set(() => {
      this.replacing = null;
      const rebuild = (at = '') => {
        const current = this.context;
        if (this.disposed || !current || (!this.broken && !this.muteSuspect && current.state !== 'closed') || this.holders > 0 || this.pending) return;
        try { this.build(at); } catch { return; }
        this.scheduleIdle();
      };
      const waking = this.wakeToBuild();
      if (!waking) { rebuild(); return; }
      // 2026-12-01: a replacement is built like the first context: with something inaudible already playing on the device it opens (./media-wake.ts).
      this.replaceGate = true;
      // A probably silent context is only replaced when that really plays: without it the build can stall the window 13 s again and end silent again.
      void waking.then(device => {
        this.replaceGate = false;
        const suspectOnly = this.muteSuspect && !this.broken && this.context?.state !== 'closed';
        try { if (device.awake || !suspectOnly) rebuild(device.at); else this.muteSuspect = false; } finally { this.place.over(); device.release(); }
      });
    }, this.muteSuspect ? Math.max(0, this.muteBuiltAt + AUDIO_CONTEXT_MUTE_GAP_MS - this.now()) : 0);
  }

  private cancelReplace(): void {
    if (this.replacing !== null) { this.timers.clear(this.replacing); this.replacing = null; }
  }

  /** Listen for visibility only while a start waits or a hidden failure awaits its retry (no listener otherwise). */
  private watch(): void {
    const wanted = !this.disposed && (this.pending !== null || this.retryOnVisible);
    if (wanted && !this.unwatch) {
      try { this.unwatch = this.visibility?.subscribe(() => this.visibilityChanged()) ?? null; } catch { this.unwatch = null; }
    } else if (!wanted && this.unwatch) {
      const unwatch = this.unwatch; this.unwatch = null;
      try { unwatch(); } catch { /* Best effort. */ }
    }
  }

  private visibilityChanged(): void {
    if (this.disposed) return;
    const pending = this.pending;
    if (this.hidden()) { if (pending) pending.hidden = true; return; }
    if (pending) { if (pending.hidden) this.restart(pending); return; }
    if (this.retryOnVisible) { this.retryOnVisible = false; this.watch(); this.prewarm(); }
  }

  private scheduleIdle(): void {
    if (this.disposed || this.holders > 0) return;
    this.cancelIdle();
    if (this.idleMs <= 0) { this.close(); return; }
    this.replaceWhenIdle();
    if (this.kept) return;
    this.idle = this.timers.set(() => {
      this.idle = null;
      const context = this.context;
      if (this.holders > 0 || !context || this.pending || this.suspendingNow(context)) return;
      if (context.state !== 'running' || typeof context.suspend !== 'function') return;
      this.waker?.halt();
      let done: Promise<void>;
      try { done = Promise.resolve(context.suspend()).catch(() => {}); } catch { return; }
      const suspending = { context, done: done.then(() => { if (this.suspending === suspending) this.suspending = null; }) };
      this.suspending = suspending;
    }, this.idleMs);
  }

  /** The suspend in flight on `context` (the current one when omitted), if any. */
  private suspendingNow(context = this.context): Promise<void> | null {
    const suspending = this.suspending;
    return suspending && context && suspending.context === context ? suspending.done : null;
  }

  private cancelIdle(): void {
    if (this.idle !== null) { this.timers.clear(this.idle); this.idle = null; }
  }

  /** dispose(), or a private context (idleMs 0) that is idle: the only places this owner closes a context. */
  private close(): void {
    const context = this.context, pending = this.pending;
    this.waker?.halt();
    this.media?.reset();
    this.bus?.detach();
    this.context = null;
    this.pending = null;
    this.suspending = null;
    this.broken = false;
    this.seen = null;
    this.failedStarts = 0;
    this.retryOnVisible = false;
    this.cancelReplace();
    if (pending) {
      if (pending.timer !== null) { this.timers.clear(pending.timer); pending.timer = null; }
      pending.reject(new Error(uiText('语音播放器已关闭。')));
    }
    if (context) quietClose(context);
    this.watch();
  }
}
