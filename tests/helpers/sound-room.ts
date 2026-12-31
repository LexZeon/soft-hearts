import assert from 'node:assert/strict';
import { SharedAudioOutput } from '../../src/voice/audio-output';
import { MediaWake, type MediaWakeElement } from '../../src/voice/media-wake';

/** A fake clock whose timers run in order, with every promise settled between them. */
export function clock() {
  let now = 0, ids = 0;
  const due = new Map<number, { at: number; callback: () => void }>();
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  return {
    now: () => now, settle,
    set(callback: () => void, ms: number) { const id = ++ids; due.set(id, { at: now + Math.max(0, ms), callback }); return id; },
    clear(handle: unknown) { due.delete(handle as number); },
    async advance(ms: number) {
      const target = now + ms;
      await settle();
      for (;;) {
        const next = [...due.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        due.delete(next[0]); now = Math.max(now, next[1].at); next[1].callback();
        await settle();
      }
      now = target; await settle();
    },
  };
}

interface Source { buffer: { duration: number } | null; onended: (() => void) | null; connect(): void; disconnect(): void; start(at: number, offset?: number): void; stop(at?: number): void }

/**
 * A window with the sound service of 2026-12-21: every device wakes after its own time; a media element waits for it, and a context's resume waits for it too, and its
 * setSinkId to a device nobody woke is the dead page (a context built on a sleeping default: the frozen one). `gone`: the device is not
 * there. Ids: '' = the system default. A context's clock goes only while it runs; what is scheduled on it sounds by that clock (`sounded()`: seconds of sound that came out so far).
 */
export function room(wanted: () => string | null | Promise<string | null>, wakesAfter: Record<string, number | 'gone' | 'never'> = {}, present: (id: string) => boolean | Promise<boolean> = () => true) {
  const c = clock(), awake = new Set<string>(['']), log: string[] = [];
  let dead = false, frozen = 0;
  let sounded = 0;
  const elements: { sink: string; playing: boolean }[] = [];
  const wake = (id: string): Promise<void> => {
    const after = wakesAfter[id] ?? 0;
    if (after === 'gone') return Promise.reject(new Error('NotFoundError'));
    if (after === 'never') return new Promise(() => {});
    return awake.has(id) ? Promise.resolve() : new Promise(resolve => { c.set(() => { awake.add(id); resolve(); }, after); });
  };
  const create = (): MediaWakeElement => {
    const state = { sink: '', playing: false }; let from = 0;
    elements.push(state);
    return {
      setSinkId: id => wake(id).then(() => { state.sink = id; }),
      play: () => wake(state.sink).then(() => { state.playing = true; from = c.now(); }),
      pause: () => { state.playing = false; },
      get currentTime() { return state.playing ? (c.now() - from) / 1000 : 0; },
    };
  };
  const make = (sinkId: string) => {
    const listeners: Array<[string, (e: Event) => void]> = [];
    let went = 0, since = c.now(), state: AudioContextState = 'running';
    const time = () => went + (state === 'running' ? (c.now() - since) / 1000 : 0);
    const ctx = {
      sinkId, destination: {},
      /** 'wedged': resume never brings it back though the device is fine; 'stands': it says running and its clock does not go. */
      health: 'well' as 'well' | 'wedged' | 'stands',
      get state(): AudioContextState { return state; },
      set state(next: AudioContextState) { went = time(); since = c.now(); state = next; },
      get currentTime() { return ctx.health === 'stands' ? went : time(); },
      createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
      createBuffer: (_channels: number, frames: number, rate: number) => { const samples = new Float32Array(frames); return { duration: frames / rate, getChannelData: () => samples }; },
      createBufferSource: () => {
        let begin = Infinity, end = Infinity, out = 0, over = false;
        const source: Source = {
          buffer: null, onended: null, connect() {}, disconnect() {},
          start(at, offset = 0) { begin = at; end = at + source.buffer!.duration - offset; look(); },
          stop(at = 0) { end = Math.min(end, Math.max(at, ctx.currentTime)); },
        };
        const look = () => {
          if (over || state === 'closed') return;
          const now = Math.max(0, Math.min(ctx.currentTime, end) - begin);
          sounded += Math.max(0, now - out); out = Math.max(out, now);
          if (ctx.currentTime < end) { c.set(look, 5); return; }
          over = true; source.onended?.();
        };
        return source;
      },
      addEventListener: (type: string, listener: (e: Event) => void) => { listeners.push([type, listener]); },
      resume: () => {
        if (ctx.health === 'wedged') return new Promise<void>(() => {});
        if (!awake.has(ctx.sinkId)) log.push(`resumed on ${ctx.sinkId || 'default'} while it slept`);
        return wake(ctx.sinkId).then(() => { if (state !== 'closed') ctx.state = 'running'; });
      },
      suspend: async () => { ctx.state = 'suspended'; }, close: async () => { ctx.state = 'closed'; },
      setSinkId: async (id: string) => {
        if (!awake.has(id)) { dead = true; log.push(`dead page: ${id || 'default'} was asleep`); throw new Error('render-process-gone'); }
        log.push(`moved to ${id || 'default'} at ${c.now()}`); ctx.sinkId = id;
      },
      fire(type: string) { for (const [on, listener] of listeners) if (on === type) listener({ type } as Event); },
    };
    return ctx;
  };
  const contexts: ReturnType<typeof make>[] = [];
  const media = new MediaWake({ supported: () => true, create, now: c.now, timers: c });
  const audio = new SharedAudioOutput({ createContext: (sinkId = '') => { if (!awake.has('')) frozen++; const ctx = make(sinkId); contexts.push(ctx); return ctx as unknown as AudioContext; }, now: c.now, timers: c, visibility: null, wake: false, media,
    sink: { choose: async () => wanted(), present: async id => present(id) } });
  return { c, audio, media, log, awake, elements, contexts, sounded: () => sounded, get ctx() { return contexts.at(-1)!; }, built: () => contexts.length, dead: () => dead, frozen: () => frozen,
    /** As the browser does it (Chromium 140 audio_context.cc HandleRenderError): the event first, the context stopped after it; a stopped one only gets the event. */
    fail() { const ctx = contexts.at(-1)!, ran = ctx.state === 'running'; ctx.fire('error'); if (ran) ctx.state = 'suspended'; },
    async open() { audio.warm(); await c.advance(300); assert.equal(contexts.length, 1); log.length = 0; } };
}
export type Room = ReturnType<typeof room>;

/** A reading asks for the output: how long it waited, and its lease. */
export async function reading(r: Room, atMost = 60_000) {
  const from = r.c.now(); let lease: Awaited<ReturnType<SharedAudioOutput['acquire']>> | null = null, at = 0;
  void r.audio.acquire().then(value => { lease = value; at = r.c.now(); });
  while (!lease && r.c.now() - from < atMost) await r.c.advance(50);
  assert.ok(lease, 'the reading got the output');
  return { waited: at - from, lease: lease as unknown as { release(): void } };
}
