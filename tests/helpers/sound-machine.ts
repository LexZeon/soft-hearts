// A computer's sound as the page meets it, on a clock the test moves (tests/sound-orders.test.ts). What was measured on real speakers
// (docs/claude/2026-12-22-sound-device-wait.md, 2026-12-23-call-silent-on-speaker.md) and matters for who waits for whom:
//  - the browser has ONE audio thread: opening and closing an output, listing devices and opening a microphone stand in one line there;
//  - an output nobody plays on is closed 30 s after its last sound; a sleeping one needs seconds to open and to close again;
//  - `new AudioContext()` (whatever its sink, also `none`) and `setSinkId` ask the device ON THE PAGE'S THREAD: on a sleeping one the window
//    stands still. That is `machine.knocks`, and there may never be one;
//  - a context can say 'running' while its clock stands: the device under it is still opening;
//  - ids and names are blank until a microphone is open in the page;
//  - `newsInLine` (how Chromium is believed to work; not measured): that a device failed, came or went is told by the same thread, so while an output opens the page hears
//    nothing of it. What it can see at once is the context's clock standing still.
// Everything is installed as the page's own globals, so the product runs as it ships (its default timers, element and contexts).

export interface FakeOutput { id: string; label: string; openMs: number; closeMs: number; plugged: boolean }
interface Stream { sink: string; up: boolean; on: string; lost(device: string): void; stood?(): void; ticket: number }
type Listener = (event: { type: string }) => void;

const SILENCE_CLOSES_MS = 30_000;

class Emitter {
  private readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, run: Listener): void { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type)!.add(run); }
  removeEventListener(type: string, run: Listener): void { this.listeners.get(type)?.delete(run); }
  emit(type: string): void { for (const run of [...this.listeners.get(type) ?? []]) run({ type }); }
}

export function soundMachine(outputs: FakeOutput[], random: () => number, newsInLine = false) {
  // --- the clock and the page's timers
  let now = 1_000, serial = 0;
  const waiting = new Map<number, { at: number; run: () => void }>();
  const later = (run: () => void, ms = 0): number => { waiting.set(++serial, { at: now + Math.max(0, Number(ms) || 0), run }); return serial; };
  const real = { setImmediate: globalThis.setImmediate };
  const settle = () => new Promise<void>(resolve => real.setImmediate(resolve));
  /** Time passes; after every timer everything that follows from it has happened before the next one. */
  async function pass(ms: number): Promise<void> {
    const until = now + ms;
    await settle();
    for (;;) {
      let next = -1, at = Infinity;
      for (const [id, one] of waiting) if (one.at < at) { at = one.at; next = id; }
      if (next < 0 || at > until) break;
      const { run } = waiting.get(next)!; waiting.delete(next);
      now = Math.max(now, at); run();
      await settle();
    }
    now = until; await settle();
  }

  // --- the outputs and the one audio thread
  let standard = outputs[0].id, standing = false, switched = -Infinity; // `switched`: another default this very moment, before anybody can have looked again
  const jobs: { ms(): number; done(): void }[] = [], streams = new Set<Stream>(), open = new Set<string>(), closing = new Map<string, number>(), knocks: string[] = [];
  const output = (id: string) => outputs.find(one => one.id === id), stands = (sink: string) => sink || standard;
  const awake = (id: string) => open.has(id) && !!output(id)?.plugged;
  function work(): void {
    if (standing || !jobs.length) return;
    standing = true;
    const job = jobs.shift()!;
    later(() => { standing = false; try { job.done(); } finally { work(); } }, job.ms());
  }
  const onThread = <T>(ms: () => number, value: () => T): Promise<T> => new Promise<T>((resolve, reject) => { jobs.push({ ms, done: () => { try { resolve(value()); } catch (error) { reject(error as Error); } } }); work(); });
  const latest = new WeakMap<Stream, Promise<void>>();
  /** Asks for an output; it is up when the thread has opened it. Rejects when it is gone. */
  function play(stream: Stream): Promise<void> {
    const ticket = ++stream.ticket; stream.up = false; streams.add(stream);
    const mine: Promise<void> = onThread(() => { const device = output(stands(stream.sink)); return !device?.plugged ? 5 : open.has(device.id) ? 30 : device.openMs; }, () => {
      if (!streams.has(stream) || stream.ticket !== ticket) return undefined;
      const id = stands(stream.sink);
      if (!output(id)?.plugged) { if (!stream.sink) return void later(() => { if (streams.has(stream) && stream.ticket === ticket) void play(stream).catch(() => {}); }, 500); throw new Error('NotFoundError'); }
      open.add(id); stream.up = true; stream.on = id;
    }).then(() => streams.has(stream) && stream.ticket !== ticket ? latest.get(stream) : undefined);
    latest.set(stream, mine); return mine;
  }
  function stop(stream: Stream): void {
    streams.delete(stream); stream.up = false; stream.ticket++;
    const id = stream.on; if (!id || [...streams].some(one => one.up && one.on === id)) return;
    const turn = (closing.get(id) ?? 0) + 1; closing.set(id, turn);
    later(() => { // the browser keeps it a moment, then the thread closes it
      if (closing.get(id) !== turn || !open.has(id) || [...streams].some(one => stands(one.sink) === id)) return;
      void onThread(() => { if ([...streams].some(one => stands(one.sink) === id)) return 1; open.delete(id); return output(id)?.closeMs ?? 0; }, () => {});
    }, 1_000);
  }
  /** What the page's thread asks at once: a sleeping output holds the window. */
  const knock = (what: string, id: string) => { if (!awake(id) && now - switched > 150) knocks.push(`${what} at ${now} ms`); };

  // --- the page's pieces
  const elements = new Set<object>(), contexts = new Set<FakeContext>(), tracks = new Set<FakeTrack>();
  class FakeAudio {
    loop = false; private readonly stream: Stream = { sink: '', up: false, on: '', ticket: 0, lost: () => { this.stream.up = false; } }; private time = 0; private looked = now;
    /** A 1 s loop; it stands still while its output is not open. */
    get currentTime(): number { if (this.stream.up) this.time = (this.time + (now - this.looked) / 1_000) % 1; this.looked = now; return this.time; }
    async setSinkId(id: string): Promise<void> { await onThread(() => 5, () => { if (id && !output(id)?.plugged) throw new Error('NotFoundError'); }); this.stream.sink = id; if (elements.has(this)) await play(this.stream); }
    async play(): Promise<void> { elements.add(this); await play(this.stream); }
    pause(): void { elements.delete(this); stop(this.stream); }
    removeAttribute(): void {}
  }
  const node = () => ({ connect() {}, disconnect() {} });
  const param = (value: number) => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  class FakeContext extends Emitter {
    state = 'suspended'; sampleRate = 48_000; readonly destination = node(); sinkId: unknown;
    private readonly silent: boolean; private readonly stream: Stream; private time = 0; private since = now; private quiet: number | null = null; private sounding = 0;
    constructor(options?: { sinkId?: unknown }) {
      super();
      this.silent = typeof options?.sinkId === 'object'; this.sinkId = this.silent ? options!.sinkId : options?.sinkId ?? '';
      const sink = this.silent ? '' : String(this.sinkId);
      knock(`new AudioContext(${this.silent ? 'none' : sink})`, standard); if (sink) knock('new AudioContext on its own output', sink);
      this.stream = { sink, up: false, on: '', ticket: 0, stood: () => { this.tick(); this.stream.up = false; }, lost: () => { this.tick(); this.stream.up = false; this.emit('error'); queueMicrotask(() => { if (this.state === 'running') { this.tick(); this.state = 'suspended'; } }); } };
      contexts.add(this);
    }
    /** The clock goes: on an open output, or (nothing to hear, the output closed for it) on the browser's own. */
    private goes(): boolean { return this.state === 'running' && (this.silent || this.stream.up || this.parked); }
    private parked = false; private back: number | null = null;
    private tick(): void { if (this.goes()) this.time += (now - this.since) / 1_000; this.since = now; }
    get currentTime(): number { this.tick(); return this.time; }
    /** What is played now comes out of a real output. */
    get heard(): string | null { return this.state === 'running' && this.stream.up && output(this.stream.on)?.plugged ? this.stream.on : null; }
    async resume(): Promise<void> {
      if (this.state === 'closed') throw new Error('InvalidStateError');
      if (this.state === 'running') return;
      if (!this.silent) await play(this.stream); else await Promise.resolve();
      if ((this.state as string) === 'closed') throw new Error('InvalidStateError');
      this.tick(); this.parked = false; this.state = 'running'; this.rest();
    }
    async suspend(): Promise<void> { await onThread(() => 5, () => {}); if (this.state === 'running') { this.tick(); this.state = 'suspended'; stop(this.stream); } }
    async close(): Promise<void> { if (this.state === 'closed') return; this.tick(); this.state = 'closed'; contexts.delete(this); stop(this.stream); }
    async setSinkId(id: string): Promise<void> { knock(`setSinkId(${id})`, stands(id)); this.tick(); const old = this.stream.sink; this.stream.sink = id;
      // Refused (gone by the time the thread gets to it): it stays on the output it had.
      if (this.state === 'running') await play(this.stream).catch(error => { if (this.stream.sink === id && this.state === 'running') { this.stream.sink = old; void play(this.stream).catch(() => this.stream.lost('')); } throw error; });
      this.tick(); this.sinkId = id; }
    /** 30 s without a sound: the browser closes the output under it; the clock goes on. */
    private rest(): void {
      if (this.quiet !== null) { waiting.delete(this.quiet); this.quiet = null; }
      if (this.silent || this.sounding > 0) return;
      this.quiet = later(() => { this.quiet = null; if (this.state !== 'running' || this.sounding > 0) return; this.tick(); this.parked = true; stop(this.stream); }, SILENCE_CLOSES_MS);
    }
    sounds(on: boolean): void {
      this.tick(); this.sounding += on ? 1 : -1;
      if (on && this.parked && this.state === 'running' && this.back === null) this.back = later(() => { this.back = null; if (!this.parked || this.state !== 'running') return; this.tick(); this.parked = false; void play(this.stream).then(() => this.tick(), () => this.stream.lost('')); }, 15);
      this.rest();
    }
    createOscillator() { let on = false; const stopped = { ...node(), frequency: param(0), onended: null as (() => void) | null, start: () => { on = true; this.sounds(true); }, stop: () => { if (on) { on = false; this.sounds(false); } later(() => stopped.onended?.(), 50); } }; return stopped; }
    createGain() { return { ...node(), gain: param(1) }; }
    createMediaStreamSource() { return node(); }
    createScriptProcessor() { return { ...node(), onaudioprocess: null }; }
    createAnalyser() { return { ...node(), fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0, getFloatTimeDomainData(to: Float32Array) { to.fill(0.1); }, getFloatFrequencyData(to: Float32Array) { to.fill(-20); } }; }
  }
  class FakeTrack extends Emitter {
    readyState = 'live'; readonly kind = 'audio';
    constructor(readonly source: 'microphone' | 'computer') { super(); tracks.add(this); }
    stop(): void { this.readyState = 'ended'; tracks.delete(this); }
  }
  const streamOf = (track: FakeTrack) => ({ getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] });
  class FakeProcessor {
    readable: { getReader(): object };
    constructor({ track }: { track: FakeTrack }) {
      let reading = true;
      this.readable = { getReader: () => ({ cancel: async () => { reading = false; }, read: () => new Promise(resolve => { later(() => resolve(!reading || track.readyState === 'ended' ? { done: true }
        : { done: false, value: { numberOfFrames: 4_096, sampleRate: 16_000, timestamp: (now - 256) * 1_000, copyTo(to: Float32Array) { to.fill(0.2); }, close() {} } }), 256); }) }) };
    }
  }
  const devices = new Emitter(), page = Object.assign(new Emitter(), { visibilityState: 'visible', hidden: false, hasFocus: () => true }); page.visibilityState = 'visible'; page.hidden = false;
  const list = () => {
    const known = [...tracks].some(track => track.source === 'microphone'), row = (kind: string, id: string, label: string, group: string) => ({ kind, deviceId: known ? id : '', groupId: known ? group : '', label: known ? label : '' });
    const plugged = outputs.filter(one => one.plugged), own = output(standard);
    return [row('audioinput', 'default', 'Default - Desk Microphone', 'mic'), row('audioinput', 'desk', 'Desk Microphone', 'mic'),
      ...(known ? [...(own?.plugged ? [row('audiooutput', 'default', `Default - ${own.label}`, own.id)] : []), ...plugged.map(one => row('audiooutput', one.id, one.label, one.id))] : plugged.length ? [row('audiooutput', '', '', '')] : [])];
  };
  const media = Object.assign(devices, {
    enumerateDevices: () => onThread(() => 20, list),
    getUserMedia: () => onThread(() => 80, () => streamOf(new FakeTrack('microphone'))),
    getDisplayMedia: () => onThread(() => 120, () => streamOf(new FakeTrack('computer'))),
  });
  const kept: Record<string, string> = {};
  const activity: { listen: (view: object) => void }[] = [];
  const desktop = { onUserActivity: (listen: (view: object) => void) => { activity.push({ listen }); }, getUserActivity: async () => ({ enabled: true }),
    onSystemAudioState: () => () => {}, setSystemAudioSharing: async (active: boolean) => ({ active }) };

  const globals: Record<string, unknown> = {
    performance: { now: () => now, measure() {} }, setTimeout: (run: () => void, ms?: number) => later(run, ms), clearTimeout: (id: number) => { waiting.delete(id); },
    setInterval: (run: () => void, ms: number) => { const again = () => { later(again, ms); run(); }; return later(again, ms); }, clearInterval: () => {},
    requestAnimationFrame: (run: (at: number) => void) => later(() => run(now), 100), cancelAnimationFrame: (id: number) => { waiting.delete(id); },
    Audio: FakeAudio, AudioContext: FakeContext, MediaStreamTrackProcessor: FakeProcessor, navigator: { mediaDevices: media }, document: page, window: { desktop },
    localStorage: { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; } },
  };
  const before = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const url = URL.createObjectURL, revoke = URL.revokeObjectURL;
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  URL.createObjectURL = () => 'blob:tone'; URL.revokeObjectURL = () => {};

  const told = () => later(() => { if (newsInLine) void onThread(() => 20, () => devices.emit('devicechange')); else devices.emit('devicechange'); }, random() * 600);
  /** The device under this stream is gone: it stands at once, and the page is told now or when the thread gets to it (no more, if the stream is elsewhere by then). */
  const fails = (stream: Stream, id: string) => {
    if (!newsInLine) { stream.lost(id); return; }
    const { ticket } = stream; if (stream.stood) stream.stood(); else stream.up = false;
    void onThread(() => 1, () => { if (streams.has(stream) && stream.ticket === ticket) stream.lost(id); });
  };
  return {
    pass, knocks, kept, devices, open, now: () => now,
    plug(id: string, on: boolean): void {
      const device = output(id)!; if (device.plugged === on) return;
      device.plugged = on;
      if (!on) {
        open.delete(id);
        if (standard === id) { standard = outputs.find(one => one.plugged)?.id ?? id; switched = now; }
        // A stream on the default moves with it (the browser does that by itself, or reports a failure first); one on this very output fails.
        for (const stream of [...streams]) if (stream.on === id && stream.up) { if (stream.sink || random() < 0.5) fails(stream, id); else void play(stream).catch(() => {}); }
      }
      told();
    },
    /** The system's default is another one now. */
    prefer(id: string): void { if (standard === id || !output(id)?.plugged) return; standard = id; switched = now; for (const stream of [...streams]) if (!stream.sink) void play(stream).catch(() => {}); told(); },
    user(view: object): void { for (const one of activity) one.listen({ enabled: true, ...view }); },
    out(on: boolean): void { page.visibilityState = on ? 'hidden' : 'visible'; page.hidden = on; page.emit('visibilitychange'); },
    get standard() { return standard; },
    /** Everything that is still held: outputs with a stream, elements playing, microphones and computer sound, graphs that only listen. */
    get held() { return { streams: streams.size, elements: elements.size, tracks: tracks.size, listening: [...contexts].filter(one => typeof one.sinkId === 'object').length }; },
    restore(): void { for (const [key, value] of before) if (value) Object.defineProperty(globalThis, key, value); else delete (globalThis as Record<string, unknown>)[key]; URL.createObjectURL = url; URL.revokeObjectURL = revoke; },
  };
}
export type SoundMachine = ReturnType<typeof soundMachine>;
/** The page's context as the test looks at it. */
export type HeardContext = AudioContext & { readonly heard: string | null; sounds(on: boolean): void };
