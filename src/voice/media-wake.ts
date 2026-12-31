/**
 * 2026-12-01 (coordinator's measurements, blank Electron 45 page): a cold sound engine makes the first `new AudioContext()` block the window for
 * 13 s and end on an empty output (sampleRate 44100, no system audio session: the clock runs, the mouth moves, no sound). If an inaudible
 * HTMLAudioElement is already playing, its authorization is asynchronous (the page never stalls, 139 ms at most), the engine wakes in the
 * background (13.6 s), and a context built while it plays takes 49 ms and is real (48000, a session).
 *
 * So the first context is built only once this element is playing (src/voice/audio-output.ts `warm()` and the first start), with a limit
 * (READY_LIMIT_MS) after which the old direct build happens: she must never be left without a voice because this did not come up. The same
 * element is held while the wake tone plays (I-150 / chat typing): the browser stops an output stream after about 30 s of digital silence;
 * this keeps one open. The tone and the element start and stop together (the tone's clock still times the cold hold of her first sound).
 *
 * The element is only the inaudible signal: a 30 Hz tone at 16/32768 (about -66 dBFS), looped, from a blob (the page's media-src already allows
 * blob:; nothing is relaxed). It is never "her speaking": no mouth, lip-sync level, bubble, ducking or speech hold ever sees it. `play()` refused
 * or no element (a test, an old shell): everything runs the old way. Pure: the element, clock and timers are injected.
 */
export interface MediaWakeElement {
  play(): Promise<void>;
  pause(): void;
  readonly currentTime: number;
  setSinkId?(sinkId: string): Promise<void>;
}
export interface MediaWakePorts {
  /** This shell can play one at all (Audio, Blob and object URLs exist). */
  supported(): boolean;
  /** A fresh inaudible looping element; null when it could not be made. */
  create(): MediaWakeElement | null;
  now(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  readyLimitMs?: number;
  /** 2026-12-22: an output ('' = the system default) went from asked to playing in `ms`, a wait behind another one of this window taken off (./output-hold/output-pace.ts). */
  opened?(id: string, ms: number): void;
}

/** 2026-12-21: longest one device may take to wake before the voice stays where it is (13.4 s measured on sleeping laptop speakers, 37 s once while they were being closed). */
export const DEVICE_WAKE_LIMIT_MS = 60_000;
/**
 * After this long without `playing` a context is built anyway (never leave her without a voice); refused (not merely slow), at once.
 * 2026-12-21: 30 s was too short: laptop speakers in deep sleep took 58 s, and the build that did not wait for the rest held the window for 28 s.
 */
export const MEDIA_WAKE_READY_LIMIT_MS = 120_000;
const POLL_MS = 100;
const MOVED_S = 0.02;

export class MediaWake {
  private element: MediaWakeElement | null = null;
  private holds = 0;
  private ready: Promise<boolean> | null = null;
  private up = false;
  private sink = '';
  /** Openings under way, for each output, and when each output last came up: one that waited behind another (the browser has one audio thread) is only charged with its own time. */
  private readonly opening = new Map<string, number>();
  private readonly cameUp = new Map<string, number>();
  /** Times it came up and gave up (tests, diagnostics). */
  ups = 0;
  gaveUp = 0;
  constructor(private readonly ports: MediaWakePorts) {}

  /** The element is playing and its clock goes. */
  get playing(): boolean { return this.up; }
  /** There is an element to play at all (false in a shell without Audio: everything then runs the old way, synchronously). */
  get supported(): boolean { try { return this.ports.supported(); } catch { return false; } }

  /** Take the element (starting it if needed). Resolves true when it is playing, false when it could not within the limit or was refused. Never rejects. */
  hold(): Promise<boolean> {
    this.holds++;
    return this.ready ??= this.begin();
  }

  /** Let go of one hold; with none left the element stops (the browser may close the output stream again). */
  release(): void {
    this.holds = Math.max(0, this.holds - 1);
    if (this.holds > 0) return;
    this.ready = null; this.up = false;
    try { this.element?.pause(); } catch { /* gone */ }
    this.element = null;
  }

  /** The output is closed (the window goes): stop at once, whatever holds there are. */
  reset(): void { this.holds = 1; this.release(); }

  /** The output moved to another device: the element follows it (the 「听」 list), else it would wake the wrong one. Failures change nothing. */
  setSink(id: string): void {
    this.sink = id;
    const element = this.element;
    if (element?.setSinkId) { try { void Promise.resolve(element.setSinkId(id)).catch(() => {}); } catch { /* unsupported */ } }
  }

  /**
   * 2026-12-21: wake one output device ('' = the system default) with an element of its own, before a context is moved there (./output-sink.ts):
   * the element's `setSinkId` and `play` are asynchronous (a sleeping device took 13.4 s, the page never stalled), the context's own `setSinkId` is not.
   * null: this shell has no element to play. A device that is gone, refused or does not come up in time: `awake` false. Never rejects.
   */
  wakeDevice(id: string, limitMs: number = DEVICE_WAKE_LIMIT_MS): Promise<{ awake: boolean; release(): void }> | null {
    if (!this.supported) return null;
    let element: MediaWakeElement | null = null;
    try { element = this.ports.create(); } catch { element = null; }
    const release = () => { try { element?.pause(); } catch { /* gone */ } element = null; };
    if (!element) return Promise.resolve({ awake: false, release });
    return this.bring(element, id, limitMs, true, () => element !== null).then(awake => { if (!awake) release(); return { awake, release }; });
  }

  /**
   * 2026-12-21: before a context is built. The system default has to be awake whatever the 「听」 list says: 2026-12-22, measured: every audio graph a page
   * makes asks the browser for the DEFAULT output's format, on the page's own thread, also one that is told to open somewhere else (`sinkId`, even
   * `none`), and a sleeping device answers after 13 s. `id`: the output the context is for; it is woken first (a quick one is up before the slow one is
   * asked), and `at` says where the context may open: there, or on the default when it did not come up.
   */
  wakeForBuild(id = ''): Promise<{ awake: boolean; at: string; release(): void }> | null {
    if (!id) return this.wakeDefault('');
    const own = this.wakeDevice(id);
    if (!own) return null;
    return own.then(async chosen => {
      const base = await this.wakeDefault(chosen.awake ? id : '');
      return { awake: base?.awake === true, at: base?.at ?? '', release: () => { base?.release(); chosen.release(); } };
    });
  }
  private wakeDefault(at: string): Promise<{ awake: boolean; at: string; release(): void }> | null {
    return this.wakeDevice('', this.ports.readyLimitMs ?? MEDIA_WAKE_READY_LIMIT_MS)?.then(device => { if (device.awake) this.ups++; else this.gaveUp++; return { ...device, at }; }) ?? null;
  }

  private begin(): Promise<boolean> {
    let element: MediaWakeElement | null = null;
    try { element = this.ports.create(); } catch { element = null; }
    if (!element) return Promise.resolve(false);
    this.element = element;
    const held = () => this.element === element;
    return this.bring(element, this.sink, this.ports.readyLimitMs ?? MEDIA_WAKE_READY_LIMIT_MS, false, held).then(ok => {
      if (!held()) return false; // let go of while it opened
      if (ok) { this.up = true; this.ups++; } else { this.gaveUp++; }
      return ok;
    });
  }

  /**
   * `element` on `sink`, playing, its clock seen going. `exact`: on that device or not at all (else a refused device leaves it on the default). `held`: somebody still wants
   * it. The device can take half a minute to answer `setSinkId`; let go of meanwhile, the element is not started after it (2026-12-23: nobody was left to stop it).
   */
  private bring(element: MediaWakeElement, sink: string, limit: number, exact: boolean, held: () => boolean): Promise<boolean> {
    const started = this.ports.now(), alone = !this.opening.get(sink);
    this.opening.set(sink, (this.opening.get(sink) ?? 0) + 1);
    return new Promise<boolean>(resolve => {
      let done = false, timer: unknown = null, poll: unknown = null;
      const finish = (ok: boolean) => {
        if (done) return; done = true;
        if (timer !== null) this.ports.timers.clear(timer);
        if (poll !== null) this.ports.timers.clear(poll);
        this.opening.set(sink, this.opening.get(sink)! - 1);
        const now = this.ports.now(), behind = [...this.cameUp].reduce((last, [other, at]) => other === sink ? last : Math.max(last, at), started);
        if (ok) this.cameUp.set(sink, now);
        if (ok && alone) { try { this.ports.opened?.(sink, now - behind); } catch { /* a measurement never holds the sound */ } }
        resolve(ok);
      };
      timer = this.ports.timers.set(() => { timer = null; finish(false); }, limit);
      let first: number | null = null;
      const watch = () => {
        poll = null;
        if (done) return;
        if (!held()) { finish(false); return; }
        let time = 0;
        try { time = element!.currentTime; } catch { finish(false); return; }
        // Moved either way: it is a 1 s loop, and a page busy at its start (the model loading) first looks when a lap has just ended. From there the
        // clock only ever reads less, and waiting for more held her first words back for the whole limit (measured on a first start, 2026-12-12).
        if (first === null) first = time;
        else if (Math.abs(time - first) > MOVED_S) { finish(true); return; }
        if (this.ports.now() - started >= limit) { finish(false); return; }
        poll = this.ports.timers.set(watch, POLL_MS);
      };
      const play = () => {
        if (!held()) { finish(false); return; }
        let played: Promise<void>;
        try { played = Promise.resolve(element!.play()); } catch { finish(false); return; }
        // Refused (no gesture allowed, a bad source): the old way.
        played.then(() => { if (!done) watch(); }, () => finish(false));
      };
      if (!sink) { play(); return; }
      if (!element.setSinkId) { if (exact) finish(false); else play(); return; }
      // On its device first, then play: played before, it would come up on another device and say nothing about this one.
      let set: Promise<void>;
      try { set = Promise.resolve(element.setSinkId(sink)); } catch { set = Promise.reject(new Error('sink')); }
      set.then(() => { if (!done) play(); }, () => { if (exact) finish(false); else if (!done) play(); });
    });
  }
}

/**
 * The real element: a 1 s loop of a 30 Hz tone at 16/32768 (8 kHz, 16-bit mono WAV, whole cycles so the loop is seamless), played from a blob.
 * Null where there is no `Audio` / `Blob` / `URL.createObjectURL` (tests in Node).
 */
export function inaudibleSupported(): boolean {
  const g = globalThis as { Audio?: unknown; Blob?: unknown; URL?: { createObjectURL?: unknown } };
  return !!g.Audio && !!g.Blob && typeof g.URL?.createObjectURL === 'function';
}
export function createInaudibleElement(): MediaWakeElement | null {
  const g = globalThis as { Audio?: new (src?: string) => HTMLAudioElement; Blob?: typeof Blob; URL?: typeof URL };
  if (!inaudibleSupported() || !g.Audio || !g.Blob || !g.URL) return null;
  const rate = 8000, samples = rate, bytes = new Uint8Array(44 + samples * 2), view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.round(16 * Math.sin((2 * Math.PI * 30 * i) / rate)), true);
  const url = g.URL.createObjectURL(new g.Blob([bytes], { type: 'audio/wav' }));
  const audio = new g.Audio(url);
  audio.loop = true;
  return {
    play: () => audio.play(),
    pause: () => { audio.pause(); try { g.URL!.revokeObjectURL(url); } catch { /* gone */ } audio.removeAttribute('src'); },
    get currentTime() { return audio.currentTime; },
    setSinkId: (audio as HTMLAudioElement & { setSinkId?(id: string): Promise<void> }).setSinkId?.bind(audio),
  };
}
