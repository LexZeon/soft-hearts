// A browser whose default microphone has two names, as Windows' has (tests/mic-cover.test.ts, tests/mic-again.test.ts): streams bring 10 ms frames on one
// clock, can be held back as they are behind a speaker that is opening, and can be ended by the browser or by pulling the device out.
import assert from 'node:assert/strict';
import { MicrophoneInput } from '../../src/senses/MicrophoneInput';
import { SPEAKER_ASK_MS, SPEAKER_TOLD_MS } from '../../src/senses/speaker-wait';
import { micDescriptor } from './busy-mic';

export const RATE = 16000, BLOCK_MS = 256;
const FRAME_MS = 10;
/** The timers of the browser that stands now: they run in `pause` alone, in their order, with every answer in between. A real pause was too short on a busy machine. */
let timers: { at: number; run: () => void }[] | null = null, passed = 0;
const answers = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
export const pause = async (ms: number): Promise<void> => {
  if (!timers) return new Promise(resolve => setTimeout(resolve, ms));
  await answers();
  for (const end = passed + ms; ;) {
    const next = timers.reduce<(typeof timers)[number] | null>((first, one) => one.at <= end && (!first || one.at < first.at) ? one : first, null);
    if (!next) { passed = end; return; }
    timers.splice(timers.indexOf(next), 1); passed = Math.max(passed, next.at); next.run(); await answers();
  }
};
export interface Stream { echo: boolean; device: string; group: string; /** Ours. */ stopped: boolean; /** The browser's. */ over: boolean; cancelled: boolean; kept: any[]; wake: (() => void) | null; track: any; stream: any; ended: Set<() => void> }

export const DEVICES = [{ kind: 'audioinput', deviceId: 'default', groupId: 'card', label: 'Default - Microphone (Card)' },
  { kind: 'audioinput', deviceId: 'mic-1', groupId: 'card', label: 'Microphone (Card)' }, { kind: 'audiooutput', deviceId: 'default', groupId: 'card', label: 'Default - Speakers (Card)' }];

/** A second microphone, with one name only. */
export const USB = { kind: 'audioinput', deviceId: 'usb', groupId: 'usb', label: 'USB' };

/** Every sample says when it was made (seconds / 1000). `blank`: the names cannot be read until a microphone was opened once. */
export function browser(options: { plain?: 'fails'; hold?: 'main'; devices?: typeof DEVICES; blank?: boolean } = {}) {
  const g = globalThis as Record<string, any>, before = ['MediaStreamTrackProcessor', 'navigator', 'performance', 'setTimeout', 'clearTimeout'].map(key => [key, Object.getOwnPropertyDescriptor(g, key)] as const);
  let time = 1000, devices = [...options.devices ?? DEVICES]; const held: (() => void)[] = [], heldLists: (() => void)[] = [], waits: number[] = [];
  const parked: (() => void)[] = [];
  /** `step`: every answer (a stream, the list, the choice) waits to be let through one by one. `refuse`: these devices do not open. `deny`: nothing does any more (the host says no).
   * `clock`: how far the streams' own clock is off (the real one never is: tests/mic-cover.test.ts, the last). */
  const mode = { quiet: false, hold: options.hold === 'main', holdList: false, fail: false, taken: false, step: false, refuse: [] as string[], deny: false, clock: 0 };
  const step = async () => { if (mode.step) await new Promise<void>(resolve => { parked.push(resolve); }); };
  const streams: Stream[] = [], asked: any[] = [];
  /** Waits of a second and more are written down (not those of the question about the speaker, src/senses/speaker-wait.ts) and take a hundredth of it. */
  g.setTimeout = (run: () => void, ms = 0, ...rest: unknown[]) => { if (ms >= 1000 && ms !== SPEAKER_ASK_MS && ms !== SPEAKER_TOLD_MS - SPEAKER_ASK_MS) waits.push(ms); const one = { at: passed + (ms >= 1000 ? ms / 100 : ms), run: () => run(...rest as []) }; timers!.push(one); return one; };
  g.clearTimeout = (one: any) => { const at = timers?.indexOf(one) ?? -1; if (at >= 0) timers!.splice(at, 1); };
  timers = [];
  Object.defineProperty(g, 'performance', { configurable: true, value: { now: () => time } });
  // As the real one does (measured): a second request by the same name gets the processing of the stream that is open.
  const make = (wanted: boolean, device: string): Stream => {
    const echo = mode.taken && wanted ? false : streams.find(one => !one.stopped && !one.over && one.device === device)?.echo ?? wanted;
    const one = { echo, device, group: devices.find(known => known.deviceId === device)?.groupId ?? device, stopped: false, over: false, cancelled: false, kept: [] as any[], wake: null as (() => void) | null, ended: new Set() } as unknown as Stream;
    one.track = { stop() { one.stopped = true; one.wake?.(); }, addEventListener(_: string, ended: () => void) { one.ended.add(ended); }, removeEventListener(_: string, ended: () => void) { one.ended.delete(ended); }, get readyState() { return one.stopped || one.over ? 'ended' : 'live'; },
      getSettings: () => ({ echoCancellation: echo, deviceId: device, groupId: one.group }), one };
    one.stream = { getTracks: () => [one.track], getAudioTracks: () => [one.track] };
    streams.push(one);
    return one;
  };
  Object.defineProperty(g, 'navigator', { configurable: true, value: { mediaDevices: {
    enumerateDevices: async () => { if (mode.holdList) await new Promise<void>(resolve => { heldLists.push(resolve); }); await step(); return options.blank && !streams.length ? devices.map(one => ({ ...one, deviceId: '', label: '' })) : devices; },
    getUserMedia: async ({ audio }: { audio: any }) => {
      asked.push(audio);
      if (!audio.echoCancellation && options.plain === 'fails') throw Error('one stream only');
      if (audio.echoCancellation && mode.fail) throw Error('that one will not open');
      // As the real one does (measured): while the cancelling one waits for the speaker, whatever is asked for after it waits too.
      if (mode.hold && (audio.echoCancellation || held.length)) await new Promise<void>(resolve => { held.push(resolve); });
      await step();
      const inputs = devices.filter(one => one.kind === 'audioinput'), device = audio.deviceId?.exact ?? inputs[0]?.deviceId; // unnamed: the system's default, the first of the list
      if (mode.deny) throw new DOMException('Permission denied', 'NotAllowedError');
      if (mode.refuse.includes(device) || !inputs.some(one => one.deviceId === device)) throw new DOMException('', 'OverconstrainedError'); // not plugged in
      return make(audio.echoCancellation, device).stream;
    } } } });
  g.MediaStreamTrackProcessor = class { readable; constructor({ track }: { track: any }) { const one: Stream = track.one;
    if (one.over || one.stopped) throw new TypeError('Input track cannot be ended'); // as the real one does (measured)
    this.readable = { getReader: () => ({
    read: async () => { while (!one.cancelled && !one.kept.length && !one.over) await new Promise<void>(resolve => { one.wake = resolve; }); return one.cancelled || !one.kept.length ? { done: true } : { done: false, value: one.kept.shift() }; },
    cancel: async () => { one.cancelled = true; one.wake?.(); } }) }; } };
  /** Time passes; `hearing` of the streams get its sound. */
  const run = async (ms: number, hearing: Stream[], busy = false) => { // busy: the window reads none of it until woken
    for (let t = 0; t < ms; t += FRAME_MS) {
      const from = time; time += FRAME_MS;
      for (const one of hearing) if (!one.stopped && !one.over) {
        one.kept.push({ numberOfFrames: 160, sampleRate: RATE, timestamp: (from + mode.clock) * 1000, copyTo(to: Float32Array) { for (let s = 0; s < 160; s++) to[s] = mode.quiet ? 0 : (from + s * 1000 / RATE) / 1e5; }, close() {} });
        if (!busy) one.wake?.();
      }
      if (!busy) await new Promise(resolve => setImmediate(resolve));
    }
    if (!busy) await pause(80); // the reader's clock is known after 50 ms
  };
  /** The browser ends this one by itself, as it does one that brought no sound for 15 s. */
  const end = (one: Stream) => { if (one.stopped) return; one.over = true; one.wake?.(); for (const tell of [...one.ended]) tell(); }; // a track we stopped says nothing
  /** The device is pulled out: it leaves the list, then its streams end. */
  const unplug = (group = 'card') => { devices = devices.filter(one => one.groupId !== group); for (const one of streams) if (one.group === group && !one.stopped) end(one); };
  return { streams, asked, waits, run, mode, end, unplug, later: (ms: number) => { time += ms; }, now: () => time, release: () => { for (const go of [...held.splice(0), ...heldLists.splice(0)]) go(); }, releaseFirst: () => held.shift()?.(),
    /** With `step`: how many answers wait, and letting the first of them through. */
    waiting: () => parked.length, letOne: () => parked.shift()?.(), step,
    /** The streams that listen at this moment. */
    open: () => streams.filter(one => !one.stopped && !one.over),
    restore: () => { timers = null; for (const [key, value] of before) if (value) Object.defineProperty(g, key, value); else delete g[key]; } };
}

export function microphone(options: Parameters<typeof browser>[0] = {}) {
  const errors: string[] = [], b = browser(options), heard: number[] = [], acks: string[] = [], whys: (string | undefined)[] = [], ready: boolean[] = [], her = { until: -Infinity }, pick: { device: string | null; known: boolean; gate: Promise<void> | null } = { device: null, known: true, gate: null };
  const input = new MicrophoneInput({ owner: 'controls', micChoice: async () => { const { device } = pick, known = pick.known || !!options?.blank && b.streams.length > 0; if (known) await pick.gate; /* blank names are there after the first grant */ await b.step(); return { deviceId: device, labelsKnown: known }; }, herSoundUntil: () => her.until, acknowledge: async value => { acks.push(value.phase); whys.push(value.why); return true; }, onError: message => { errors.push(message); },
    onReady: value => { ready.push(value); }, onPcm: samples => { for (const sample of samples) heard.push(sample * 1e5); } });
  const start = async () => { await input.apply(micDescriptor()); await pause(20); };
  return { ...b, input, heard, errors, acks, whys, ready, her, pick, start, done: async () => { Object.assign(b.mode, { hold: false, holdList: false, step: false }); while (b.waiting()) b.letOne(); const off = input.dispose(); b.release(); await off; b.restore(); } };
}
/** Every sample follows the one before it: nothing missing, nothing twice (2 ms is what two clocks of one browser may differ by). */
export function unbroken(heard: number[]): void {
  for (let i = 1; i < heard.length; i++) { const step = heard[i] - heard[i - 1]; assert.ok(step > -2 && step < 2, `a jump of ${step.toFixed(1)} ms at sample ${i}`); }
}
