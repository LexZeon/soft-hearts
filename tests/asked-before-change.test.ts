/**
 * 2026-12-24 (review c628, finding 8, and the same fault beside it): something is asked, the world changes, and the answer to the old question comes back.
 * After a change only what was asked after it counts. Fake devices, contexts and microphone: no sound, no real device.
 * docs/claude/2026-12-24-review-c628-sink.md.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { OutputSink, type AwakeDevice } from '../src/voice/output-sink';
import { KnownOutputs } from '../src/voice/output-hold/known-outputs';
import { OutputPace } from '../src/voice/output-hold/output-pace';
import { CallMicAdvisor, localCallDeviceStorage, type CallBarPorts } from '../src/voice/voice-call/call-mic';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import type { DeviceInfo } from '../shared/voice/call-devices';

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const idleTimers = { set: () => 0, clear() {} };
const contextOn = (id: string) => {
  const context = { sinkId: id, setSinkId: async (next: string) => { context.sinkId = next; } };
  return context as unknown as AudioContext;
};
const awake = (): AwakeDevice => ({ awake: true, release() {} });

test('a device change and the list answers, in every order: only a list asked after the last change proves the old output', async () => {
  let orders = 0;
  // A path is a list of steps: 'change', or the number of the question that is answered now ("it is there").
  const run = async (path: Array<'change' | number>): Promise<Array<'change' | number>> => {
    const questions: Array<{ after: number; answer(present: boolean): void; done: boolean }> = [], wake = deferred<AwakeDevice>();
    const context = contextOn('old');
    let changes = 0, proven = 0;
    const sink = new OutputSink({ choose: async () => 'new', prepare: () => wake.promise, timers: idleTimers,
      present: () => new Promise<boolean>(resolve => { questions.push({ after: changes, answer: resolve, done: false }); }) });
    const move = sink.align(context);
    await flush();
    for (const step of path) {
      if (step === 'change') { changes++; sink.changed(); void sink.align(context); } // as SharedAudioOutput.sinkChanged does
      else { const q = questions[step]; q.done = true; q.answer(true); if (step === questions.length - 1) proven = q.after; }
      await flush();
      assert.equal(sink.proves(context, false), proven === changes, `after ${path.join(' ')}`);
      assert.equal(sink.proves(context, true), true, 'the wake tone plays: the clock is the device\'s own');
    }
    const next: Array<'change' | number> = questions.flatMap((q, i) => q.done ? [] : [i]);
    if (changes < 2) next.push('change');
    wake.resolve(awake()); await move;
    return next;
  };
  const walk = async (path: Array<'change' | number>) => {
    const next = await run(path);
    if (!next.length) orders++;
    for (const step of next) await walk([...path, step]);
  };
  await walk([]);
  assert.ok(orders > 10, `${orders} orders`);
});

test('another output chosen while the choice is being asked for: she does not wait for the sleeping one that is not wanted any more', async () => {
  let wanted = 'speakers';
  const asks: Array<() => void> = [];
  let slowList = false;
  const context = contextOn('old'), speakers = deferred<AwakeDevice>();
  const sink = new OutputSink({ timers: idleTimers,
    choose: () => { const value = wanted; if (!slowList) return Promise.resolve(value); return new Promise<string>(resolve => asks.push(() => resolve(value))); },
    prepare: id => id === 'speakers' ? speakers.promise : Promise.resolve(awake()) });
  slowList = true;
  const first = sink.align(context);
  await flush();
  wanted = 'headphones'; slowList = false;
  const second = sink.align(context); // plugged in while the first list is still on its way
  await flush();
  asks.shift()!();
  await flush();
  assert.equal((context as unknown as { sinkId: string }).sinkId, 'headphones', 'not behind the speakers, which take a minute to wake');
  speakers.resolve(awake()); await first; await second;
});

test('the default is timed while a device comes or goes: the time is not written to the one that is the default now', async () => {
  const kept: Record<string, string> = {};
  const pace = new OutputPace({ getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } });
  const output = (id: string, label: string): DeviceInfo[] => [{ kind: 'audiooutput', deviceId: 'default', groupId: id, label: `Default - ${label}` }, { kind: 'audiooutput', deviceId: id, groupId: id, label }];
  let now = 1_000_000, list = output('spk', 'Speakers');
  const known = new KnownOutputs(pace, async () => list, () => now);
  now += 13_000; list = output('buds', 'Headphones'); await known.changed(); // plugged in while the speakers were opening
  await known.opened('', 13_400);
  assert.deepEqual([pace.of('buds'), known.paceOf('')], [null, null]);
  now += 700_000; await known.opened('', 13_400);
  assert.equal(pace.of('buds'), 'slow', 'one timed after the change counts');
});

test('Claude\'s reading of a device set comes back after another device was plugged in: no card about the old set', async () => {
  const device = (kind: 'audioinput' | 'audiooutput', label: string): DeviceInfo => ({ kind, deviceId: label, groupId: label, label });
  const first = [device('audiooutput', 'Speakers (Realtek(R) Audio)'), device('audioinput', 'Microphone Array (Realtek(R) Audio)'), device('audioinput', 'USB Mic')];
  let devices = first;
  const cards: string[] = [], answer = deferred<unknown>(), stored = new Map<string, string>();
  const bar: CallBarPorts = { line() {}, card: text => cards.push(text), clear() {} };
  const advisor = new CallMicAdvisor({ read: async () => devices, now: () => 0, bar, ask: () => answer.promise,
    storage: localCallDeviceStorage({ getItem: key => stored.get(key) ?? null, setItem: (key, value) => { stored.set(key, value); } }) });
  await advisor.callStarted();
  await flush();
  const before = cards.length;
  devices = [...first, device('audioinput', 'Webcam Mic')];
  answer.resolve({ kinds: {}, pairs: {}, inputOrder: ['USB Mic'], outputOrder: ['Speakers (Realtek(R) Audio)'], headsetMicOnly: false });
  await flush();
  assert.equal(cards.length, before);
});

function microphone(t: TestContext) {
  const opened: string[] = [], gates: Array<() => void> = [];
  let hold = false;
  const stream = (id: string) => { const tracks = [{ id, stop() {}, addEventListener() {}, removeEventListener() {} }]; return { getTracks: () => tracks, getAudioTracks: () => tracks }; };
  const node = () => ({ connect() {}, disconnect() {}, gain: { value: 1 }, onaudioprocess: null });
  const context = { state: 'running', sampleRate: 48000, destination: {}, resume: async () => {}, close: async () => {}, createMediaStreamSource: node, createScriptProcessor: node, createGain: node };
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async (c: { audio: { deviceId?: { exact: string } } }) => {
    const id = c.audio.deviceId?.exact ?? 'default';
    opened.push(id);
    if (hold) await new Promise<void>(resolve => gates.push(resolve));
    return stream(id);
  } } } });
  (globalThis as { AudioContext?: unknown }).AudioContext = function () { return context; };
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'navigator', saved); delete (globalThis as { AudioContext?: unknown }).AudioContext; });
  const state = { chosen: null as string | null };
  // no-pet-ok: the existing owner word
  const input = new MicrophoneInput({ owner: 'pet', acknowledge: async () => true, onPcm() {}, onError: message => { throw Error(message); }, micChoice: async () => ({ deviceId: state.chosen, labelsKnown: true }) });
  // no-pet-ok: the existing owner word
  const on = () => input.apply({ id: 'm1', revision: 1, source: 'microphone', owner: 'pet', chat: true, ambient: false, dance: false } as never);
  return { input, on, state, opened, block: (value: boolean) => { hold = value; }, release: async () => { gates.shift()!(); await flush(); } };
}

test('another microphone chosen while the first one is still opening: it moves to the newer choice', async t => {
  const mic = microphone(t);
  mic.state.chosen = 'array'; mic.block(true);
  const starting = mic.on();
  await flush();
  mic.state.chosen = 'usb';
  await mic.input.reselect();
  mic.block(false); await mic.release(); await starting; await flush();
  assert.deepEqual(mic.opened, ['array', 'usb']);
  await mic.input.dispose();
});

test('a second choice while the microphone is moving to the first: it ends on the second', async t => {
  const mic = microphone(t);
  await mic.on();
  mic.state.chosen = 'usb'; mic.block(true);
  const moving = mic.input.reselect();
  await flush();
  mic.state.chosen = 'pods';
  await mic.input.reselect();
  mic.block(false); await mic.release(); await moving; await flush();
  assert.deepEqual(mic.opened, ['default', 'usb', 'pods']);
  await mic.input.dispose();
});

test('the old answer arrives after the change and before anything was asked again: it proves nothing, neither there nor gone', async () => {
  for (const there of [true, false]) {
    const wake = deferred<AwakeDevice>(), old = deferred<boolean>(), context = contextOn('old');
    const sink = new OutputSink({ choose: async () => 'new', prepare: () => wake.promise, present: () => old.promise, timers: idleTimers });
    const move = sink.align(context);
    await flush();
    sink.changed();
    old.resolve(there); await flush();
    assert.equal(sink.proves(context, false), false);
    assert.equal(sink.left(context), false, '"gone" from before the change counts no more than "there"');
    wake.resolve(awake()); await move;
  }
});

test('a time left out because of a device change still counts as "open here": the quick start right after is not written down as a quick one', async () => {
  const kept: Record<string, string> = {};
  const pace = new OutputPace({ getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; } });
  const list: DeviceInfo[] = [{ kind: 'audiooutput', deviceId: 'default', groupId: 'g', label: 'Default - Speakers' }, { kind: 'audiooutput', deviceId: 'spk', groupId: 'g', label: 'Speakers' }];
  let now = 1_000_000;
  const known = new KnownOutputs(pace, async () => list, () => now);
  now += 13_000; await known.changed(); // a microphone plugged in while the speakers were opening
  await known.opened('', 13_400);
  now += 20_000; await known.opened('', 100); // still open: says nothing about how long a closed one takes
  assert.equal(pace.of('spk'), null);
});
