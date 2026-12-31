// 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): after the sound devices have rested, the first touch of Windows' sound service waits 10 to
// 20 s. Nothing may spend that wait on the window's thread, the call may not claim to listen before it does, and a reading waits instead of failing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MediaWake, type MediaWakeElement } from '../src/voice/media-wake';
import { soundServiceReady } from '../src/voice/sound-ready';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { VOICE_CALL_TEXT } from '../shared/voice/voice-call';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { t as translate } from '../shared/foundation/ui-language';
import { listeningContext } from '../src/senses/listening-context';
import { busyMic } from './helpers/busy-mic';
import { manualClock } from './helpers/manual-clock';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('a graph that only listens is built only after the sound service has answered', async () => {
  const g = globalThis as Record<string, any>, before = g.AudioContext;
  let built = 0, answer!: () => void;
  g.AudioContext = class { constructor() { built++; } };
  try {
    const made = listeningContext(new Promise<void>(resolve => { answer = resolve; }));
    await Promise.resolve();
    assert.equal(built, 0, 'building it now would hold the window for as long as the device takes');
    answer(); await made;
    assert.equal(built, 1);
  } finally { g.AudioContext = before; }
});

test('the wait for the sound service is one inaudible element, shared by whoever asks meanwhile, and stopped after', async () => {
  const clock = manualClock(0);
  let made = 0, paused = 0, played!: () => void, time = 0;
  const media = new MediaWake({ supported: () => true, now: clock.now, timers: clock.timers, create: (): MediaWakeElement => {
    made++; return { play: () => new Promise<void>(resolve => { played = resolve; }), pause: () => { paused++; }, get currentTime() { return time; } };
  } });
  let done = 0;
  void soundServiceReady(media, clock.timers).then(() => done++); void soundServiceReady(media, clock.timers).then(() => done++);
  await flush(); clock.advance(13_000); await flush();
  assert.equal(done, 0); assert.equal(made, 1);
  played(); await flush(); time = 0.2; clock.advance(200); await flush();
  assert.equal(done, 2); assert.equal(paused, 0, 'still playing while the waiters build: what was measured is a graph built while it plays');
  clock.advance(2_000); await flush();
  assert.equal(paused, 1, 'nothing keeps an audio stream open');
});

test('she listens as soon as the microphone is open: the frame reader builds no audio graph at all', async () => {
  const mic = busyMic();
  let built = 0; const g = globalThis as Record<string, any>, Context = g.AudioContext;
  g.AudioContext = class extends Context { constructor() { super(); built++; } };
  try {
    await mic.input.apply(mic.descriptor());
    for (let i = 0; i < 100 && !mic.pcm.length; i++) { mic.say(40, 0.5); await mic.settle(); } // a busy machine needs more turns than one
    assert.ok(mic.pcm.length > 0, 'heard');
    assert.equal(built, 0, 'a graph would have waited for the sound service');
  } finally { await mic.done(); }
});

test('a resting device that takes longer than the start limit: the reading waits for it and sounds, it does not fail', async () => {
  const clock = manualClock(0);
  let wake!: () => void, up = true;
  const context = { state: 'suspended', currentTime: 0, sinkId: '', addEventListener() {}, createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }), destination: {},
    resume: () => new Promise<void>(resolve => { if (up) { context.state = 'running'; resolve(); } }), async suspend() {}, async close() {} };
  const media = { supported: false, wakeForBuild: () => null, setSink() {}, reset() {}, hold: async () => true, release() {},
    wakeDevice: () => new Promise<{ awake: boolean; release(): void }>(resolve => { wake = () => { up = true; resolve({ awake: true, release() {} }); }; }) };
  const output = new SharedAudioOutput({ createContext: () => context as never, media: media as never, wake: false, visibility: null, now: clock.now, timers: clock.timers });
  (await output.acquire()).release();
  up = false; context.state = 'suspended'; // a long quiet: the context rests and its device sleeps
  let got: unknown = null, failed: unknown = null;
  void output.acquire().then(lease => { got = lease; }, error => { failed = error; });
  await flush(); clock.advance(30_000); await flush();
  assert.equal(failed, null, 'thirty seconds of a sleeping device is waiting, not a failure'); assert.equal(got, null);
  wake(); await flush(); await flush();
  assert.ok(got, 'read once the device is up');
  output.dispose();
});

/** A shared output whose context rests and whose device never answers, with the wait for a build held in the test's hand. */
function restingOutput() {
  const clock = manualClock(0);
  const made: any[] = [];
  let buildReady!: () => void, asked = 0, up = true;
  const make = () => {
    const listeners: ((event: { type: string }) => void)[] = [];
    const context = { state: 'suspended', currentTime: 0, sinkId: '', addEventListener: (_: string, run: (event: { type: string }) => void) => { listeners.push(run); },
      createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }), destination: {}, async suspend() {}, async close() {},
      resume: () => new Promise<void>(resolve => { if (up) { context.state = 'running'; resolve(); } }),
      breaks: () => { context.state = 'closed'; for (const run of listeners) run({ type: 'statechange' }); } };
    made.push(context); return context;
  };
  const media = { supported: false, setSink() {}, reset() {}, hold: async () => true, release() {}, wakeDevice: () => new Promise<never>(() => {}),
    wakeForBuild: () => { if (!made.length) return null; asked++; return new Promise<{ awake: boolean; release(): void }>(resolve => { buildReady = () => resolve({ awake: true, release() {} }); }); } };
  const output = new SharedAudioOutput({ createContext: () => make() as never, media: media as never, wake: false, visibility: null, now: clock.now, timers: clock.timers });
  return { clock, made, output, asked: () => asked, ready: () => buildReady(), sleep: () => { up = false; made[0].state = 'suspended'; }, deviceUp: () => { up = true; } };
}

test('the resting context breaks while a reading waits for its device: the sound service is woken before another is built', async () => {
  const it = restingOutput();
  (await it.output.acquire()).release();
  it.sleep();
  let got: any = null;
  void it.output.acquire().then(lease => { got = lease; }, () => {});
  await flush(); it.clock.advance(3_000);
  it.made[0].breaks(); await flush(); // headphones pulled, or a device error nothing recovers from
  assert.equal(it.made.length, 1, 'building now would hold the window for as long as the device takes');
  assert.equal(it.asked(), 1);
  it.deviceUp(); it.ready(); await flush(); await flush();
  assert.equal(got?.context, it.made[1]);
  it.output.dispose();
});

test('and the long wait for the old device goes with the old context: a new one that hangs is given up as usual', async () => {
  const it = restingOutput();
  (await it.output.acquire()).release();
  it.sleep();
  let failed: unknown = null;
  void it.output.acquire().catch(error => { failed = error; });
  await flush(); it.made[0].breaks(); await flush();
  it.ready(); await flush(); await flush(); // built; its device never runs
  it.clock.advance(11_000); await flush();
  assert.ok(failed, 'ten seconds, not the two minutes granted to the old device');
  it.output.dispose();
});

test('a call says 在接通 until her microphone really listens', async t => {
  const g = globalThis as Record<string, any>, document = g.document;
  t.after(() => { g.document = document; });
  const node = (): any => ({ children: [] as unknown[], hidden: false, textContent: '', classList: { toggle() {} }, setAttribute() {}, append(...n: unknown[]) { this.children.push(...n); }, replaceChildren() {}, querySelector: () => null, remove() {}, ownerDocument: { createElement: node } });
  g.document = { createElement: node, body: node() };
  let push: (view: unknown) => void = () => {};
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => name === 'getVoiceCall' ? Promise.resolve({ on: false, owner: null, since: null, ended: null, fillers: null })
    : name === 'onVoiceCall' ? (push = args[0] as typeof push, () => {}) : Promise.resolve(null) });
  let looked = 0;
  const controls = new CallControls({ windowKind: 'controls', api: api as never, audio: { duck() {}, sinkChanged() { looked++; } } as never, voice: () => DEFAULT_SETTINGS.voice,
    media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => false, notify() {} });
  const slot = node(); await controls.init(slot);
  const mark = slot.children[1], on = { on: true, owner: 'controls', since: 1, ended: null, fillers: null }, off = { on: false, owner: null, since: null, ended: 'user', fillers: null };
  push(on);
  assert.equal(mark.textContent, VOICE_CALL_TEXT.connecting);
  controls.voiceLine(translate('voice.capture.opening'));
  assert.equal(mark.textContent, VOICE_CALL_TEXT.connecting, 'opening the microphone is not hearing');
  assert.equal(looked, 1);
  controls.voiceLine(translate('voice.capture.listening'));
  assert.equal(looked, 2, 'the outputs have names from here on: the one of her list is looked for now, not at her first word');
  assert.equal(mark.textContent, VOICE_CALL_TEXT.listening);
  // Already listening when the call is pressed: the same status is not reported again, and it must not stay 「在接通」.
  push(off); push(on);
  assert.equal(mark.textContent, VOICE_CALL_TEXT.listening);
  push(off); // the call's timers end with it
});

test('the small window point says the same as the line beside the button', async t => {
  const g = globalThis as Record<string, any>, document = g.document;
  t.after(() => { g.document = document; });
  const body: any[] = [];
  const node = (): any => { const attributes: Record<string, string> = {}; return { attributes, hidden: false, title: '', textContent: '', classList: { toggle() {} }, setAttribute: (name: string, value: string) => { attributes[name] = value; }, append() {}, replaceChildren() {}, querySelector: () => null, remove() {} }; };
  g.document = { createElement: node, body: { append: (dot: any) => body.push(dot) } };
  let push: (view: unknown) => void = () => {};
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => name === 'getVoiceCall' ? Promise.resolve({ on: false, owner: null, since: null, ended: null, fillers: null })
    : name === 'onVoiceCall' ? (push = args[0] as typeof push, () => {}) : Promise.resolve(null) });
  // no-pet-ok: the existing window kind value
  const controls = new CallControls({ windowKind: 'pet', api: api as never, audio: { duck() {}, sinkChanged() {} } as never, voice: () => DEFAULT_SETTINGS.voice,
    media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => false, notify() {} });
  await controls.init(null);
  const dot = body[0];
  push({ on: true, owner: 'pet', since: 1, ended: null, fillers: null }); // no-pet-ok: the existing window kind value
  assert.equal(dot.title, VOICE_CALL_TEXT.connecting); assert.equal(dot.attributes['aria-label'], VOICE_CALL_TEXT.connecting);
  controls.voiceLine(translate('voice.capture.listening'));
  assert.equal(dot.title, VOICE_CALL_TEXT.listening); assert.equal(dot.attributes['aria-label'], VOICE_CALL_TEXT.listening);
  push({ on: false, owner: null, since: null, ended: 'user', fillers: null });
});
