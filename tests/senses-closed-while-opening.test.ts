// What was turned off ends what is open or still opening, and nothing taken after it is used (docs/claude/2026-12-22-review-senses-windows.md).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { captureProactiveFrames } from '../electron/senses/proactive-capture';
import { smallPictureOnly } from '../electron/senses/own-accord-frames';
import { noteReadingSwitched, noteRuntimeSwitched, onSwitched, splitSwitchedBy } from '../electron/senses/switch-hand';
import { PermissionBundle, type BundleFacts, type BundlePorts } from '../electron/unbound/permission-bundle';
import { GLANCE_MAX_CHARS } from '../shared/senses/camera-glance';
import { switchWatchTogether } from '../shared/senses/watch-together-switch';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { jpegOf } from './helpers/jpeg-of';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { AudioReadingClient } = await import('../src/voice/AudioReadingClient');
const SCREEN = jpegOf(320, 200, 'screen'), CAMERA = jpegOf(320, 240, 'camera');
const settle = () => new Promise(resolve => setImmediate(resolve));

for (const [name, during, left] of [
  ['the screen switched off while the screen frame opened', (s: { screen: boolean }) => { s.screen = false; }, ['camera']],
  ['the screen switched off while the camera frame opened', (s: { late: () => void; screen: boolean }) => { s.late = () => { s.screen = false; }; }, ['camera']],
  ['「别看」 said while the camera frame opened', (s: { late: () => void; held: boolean }) => { s.late = () => { s.held = true; }; }, ['screen']],
  ['nothing switched', () => {}, ['screen', 'camera']],
] as const) {
  test(`her own look: ${name}`, async () => {
    const s = { screen: true, held: false, late: () => {} };
    const frames = await captureProactiveFrames({
      screenOn: () => s.screen,
      smallScreen: async () => { (during as (value: typeof s) => void)(s); return SCREEN; },
      media: { sharesCameraFrames: () => true, state: { get cameraHeld() { return s.held; }, cameraOwner: 'controls' } },
      smallCamera: async () => { s.late(); return { source: 'camera', dataUrl: CAMERA }; },
    }, new AbortController().signal);
    assert.deepEqual(frames.map(frame => frame.source), left);
  });
}

test('her own look: a picture heavier than a small frame can be is refused, whatever its size in pixels', () => {
  const heavy = `data:image/jpeg;base64,${Buffer.concat([Buffer.from(SCREEN.split(',')[1]!, 'base64'), Buffer.alloc(160_000)]).toString('base64')}`;
  assert.ok(heavy.length > GLANCE_MAX_CHARS);
  assert.equal(smallPictureOnly(heavy), null);
});

test('和她一起看 turned on leaves the user\'s "off" on the screen and the sound; the screen goes off again with it', async () => {
  const facts: BundleFacts = { camera: false, images: false, microphone: false, screen: false, listen: false, face: false };
  let saved: string[] = ['screen', 'listen'];
  const ports: BundlePorts = {
    read: () => ({ ...facts }), face: () => ({ supported: false, installed: false, enrolled: 0 }),
    set: async (item, on) => { facts[item] = on; }, save: async () => {}, saveOff: async items => { saved = [...items]; }, out: () => false, every: () => () => {},
  };
  const bundle = new PermissionBundle(ports, null, ['screen', 'listen']);
  const stop = onSwitched(note => bundle.switched(note));
  // The page's two requests go through the host's own reading of the mark.
  const api = {
    setRuntimeState: async (value: unknown) => {
      const { by, request } = splitSwitchedBy(value);
      facts.screen = (request as { screenSharing: boolean }).screenSharing;
      const reply = { screenSharing: facts.screen };
      noteRuntimeSwitched(by, request, reply);
      return reply as never;
    },
    setAudioReadingIntent: async (value: unknown) => {
      const { by, request } = splitSwitchedBy(value), intent = request as { source: string; purpose: string; enabled: boolean };
      facts.listen = intent.enabled;
      noteReadingSwitched(by, intent, facts.listen);
      return {} as never;
    },
  };
  try {
    await switchWatchTogether(api, { screen: false, dialogue: false });
    assert.deepEqual(bundle.turnedOff, ['screen', 'listen']);
    assert.deepEqual(saved, ['screen', 'listen'], 'nothing was written over it');
    await switchWatchTogether(api, { screen: true, dialogue: true });
    await bundle.settled();
    assert.equal(facts.screen, false);
    assert.deepEqual(bundle.turnedOff, ['screen', 'listen']);
  } finally { stop(); }
});

function soundClient() {
  let capture: (state: unknown) => void = () => {};
  let answer: () => void = () => {};
  const released: string[] = [], acked: string[] = [];
  const system = {
    active: false, setPcmListener() {}, dispose() {},
    setEnabled: () => new Promise<void>(resolve => { answer = resolve; }),
    releaseOwned: async () => { released.push('released'); },
  };
  const api = new Proxy({}, { get: (_target, name) => (...args: unknown[]) => {
    if (name === 'onAudioCaptureState') { capture = args[0] as typeof capture; return () => {}; }
    if (String(name).startsWith('on')) return () => {};
    if (name === 'ackAudioCapture') { acked.push((args[0] as { phase: string }).phase); return Promise.resolve(true); }
    return Promise.resolve(null);
  } });
  // no-pet-ok: the existing owner value and names of her window
  const client = new AudioReadingClient(null, { api: api as never, owner: 'pet', media: { pushVoicePcm() {}, microphoneReady() {} } as never,
    system: system as never, onMusicEnabled() {}, onError() {} });
  // no-pet-ok: the existing owner value and names of her window
  const slot = (revision: number, on: boolean) => capture({ revision, slots: { 'system-audio': on ? { id: 'sys-1', source: 'system-audio', owner: 'pet', revision, chat: false, dance: false, ambient: null } : null, microphone: null } });
  return { client, slot, released, acked, answer: () => answer() };
}

test('the computer\'s sound switched off while it is still opening is released at once, not when the open answers', async () => {
  const s = soundClient();
  s.slot(1, true); await settle();
  s.slot(2, false); await settle();
  assert.ok(s.released.length > 0, 'the open under way is told to end');
  s.answer(); await settle();
  assert.deepEqual(s.acked, ['released'], 'and it is never said to be ready');
  s.client.dispose();
});

/** Her window's receiver joined to the real capture host; the sound's open and release answer when the test says. */
function soundWithHost(t: TestContext, releaseFails = 0, untold = 0) {
  // The rhythm is on: the window asks for frames; none need to run here.
  const frames = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: () => 0 });
  t.after(() => { if (frames) Object.defineProperty(globalThis, 'requestAnimationFrame', frames); else Reflect.deleteProperty(globalThis, 'requestAnimationFrame'); });
  let capture: (state: unknown) => void = () => {};
  const opens: (() => void)[] = [], waited: boolean[] = [], acked: { phase: string; taken: boolean }[] = [], errors: string[] = [];
  let failing = releaseFails, opening = false;
  const system = {
    active: false, setPcmListener() {}, dispose() {},
    // As SystemAudioInput: no second open while the first has not answered.
    setEnabled() { assert.equal(opening, false, 'two opens at once'); opening = true; return new Promise<void>(resolve => { opens.push(() => { opening = false; resolve(); }); }); },
    releaseOwned: async (waitForOpening = true) => { waited.push(waitForOpening); if (failing-- > 0) throw Error('still held'); },
  };
  let ids = 0;
  // no-pet-ok: the existing owner value and names of her window
  const host = new AudioCaptureHost({ available: () => true, publish: state => capture(structuredClone(state)), lost() {}, id: () => `sys-${++ids}` });
  const api = new Proxy({}, { get: (_target, name) => (...args: unknown[]) => {
    if (name === 'onAudioCaptureState') { capture = args[0] as typeof capture; return () => {}; }
    if (String(name).startsWith('on')) return () => {};
    // no-pet-ok: the existing owner value and names of her window
    if (name === 'ackAudioCapture' && (args[0] as { phase: string }).phase !== 'ready' && untold-- > 0) return Promise.reject(Error('not told'));
    // no-pet-ok: the existing owner value and names of her window
    if (name === 'ackAudioCapture') { const taken = host.ack('pet', args[0]); acked.push({ phase: (args[0] as { phase: string }).phase, taken }); return Promise.resolve(taken); }
    return Promise.resolve(null);
  } });
  // no-pet-ok: the existing owner value and names of her window
  const client = new AudioReadingClient(null, { api: api as never, owner: 'pet', media: { pushVoicePcm() {}, microphoneReady() {} } as never,
    system: system as never, onMusicEnabled() {}, onError: (message: string) => { errors.push(message); } });
  return { client, host, system, opens, waited, acked, errors };
}

test('switched off while it is opening, the capture host hears it at once; asked for again, one new capture opens after the old open answers', async t => {
  const s = soundWithHost(t);
  s.host.setDance(true); await settle();
  s.host.setDance(false); await settle();
  assert.deepEqual(s.acked, [{ phase: 'released', taken: true }], 'the open has not answered yet');
  assert.deepEqual(s.waited, [false], 'and the release did not wait for it');
  s.host.setDance(true); await settle();
  assert.equal(s.host.getState().slots['system-audio']?.id, 'sys-2', 'a new capture straight away, not queued behind the old one');
  assert.equal(s.opens.length, 1, 'its open waits for the old one');
  s.opens[0]!(); await settle();
  assert.equal(s.opens.length, 2);
  s.system.active = true; s.opens[1]!(); await settle();
  assert.deepEqual(s.acked, [{ phase: 'released', taken: true }, { phase: 'ready', taken: true }]);
  assert.equal(s.host.opening('system-audio'), false);
  s.client.dispose();
});

test('a release that fails while it is opening says nothing: the host keeps the sound as held until a release works', async t => {
  const s = soundWithHost(t, 1);
  s.host.setDance(true); await settle();
  s.host.setDance(false); await settle();
  s.host.setDance(true); await settle();
  assert.deepEqual(s.acked, []);
  assert.equal(s.host.getState().slots['system-audio'], null, 'nothing new while the old one may still be held');
  assert.equal(s.errors.length, 1);
  s.opens[0]!(); await settle();
  assert.deepEqual(s.acked, [{ phase: 'released', taken: true }]);
  assert.equal(s.opens.length, 2);
  s.client.dispose();
});

test('the host could not be told that the computer\'s sound is closed: told again, and it opens again (review c634, 17: as the microphone)', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = soundWithHost(t, 0, 1);
  s.host.setDance(true); await settle(); s.system.active = true; s.opens[0]!(); await settle();
  s.host.setDance(false); await settle(); s.host.setDance(true); await settle();
  assert.equal(s.opens.length, 1, 'the host does not know yet');
  t.mock.timers.tick(1_000); await settle();
  assert.equal(s.opens.length, 2); s.opens[1]!(); await settle();
  assert.deepEqual([s.acked.map(ack => ack.phase), s.errors], [['ready', 'released', 'ready'], []]);
  s.client.dispose();
});

test('the host cannot be told at all that the computer\'s sound is closed: said once, in words the user can read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = soundWithHost(t, 0, 99);
  s.host.setDance(true); await settle(); s.system.active = true; s.opens[0]!(); await settle();
  s.host.setDance(false); await settle();
  for (const wait of [1_000, 4_000]) { t.mock.timers.tick(wait); await settle(); }
  assert.deepEqual(s.errors, ['电脑的声音已经不听了，但没能告诉后台。再打开可能没有反应，重启应用就好。']);
  s.client.dispose();
});

test('a window closing while the computer\'s sound is still opening releases it too', async () => {
  const s = soundClient();
  s.slot(1, true); await settle();
  s.client.dispose();
  assert.ok(s.released.length > 0);
});

test('a microphone switched off while it is opening is not opened a second time', async t => {
  let opened = 0, stopped = 0;
  const answers: (() => void)[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: () => new Promise(resolve => {
    opened++;
    answers.push(() => resolve({ getTracks: () => [{ stop: () => { stopped++; }, addEventListener() {}, removeEventListener() {} }] }));
  }) } } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'navigator', previous); });
  // no-pet-ok: the existing owner value and names of her window
  const microphone = new MicrophoneInput({ owner: 'pet', acknowledge: async () => true, onPcm: () => {}, onError: () => {},
    micChoice: async () => opened ? { deviceId: 'headset', labelsKnown: true } : { deviceId: null, labelsKnown: false } });
  // no-pet-ok: the existing owner value and names of her window
  const work = microphone.apply({ id: 'mic-1', source: 'microphone', owner: 'pet', revision: 1, chat: true, dance: false, ambient: null });
  await settle();
  void microphone.apply(null);
  answers[0]!();
  await settle();
  answers[1]?.();
  await work;
  assert.equal(opened, 1);
  assert.equal(stopped, 1);
});

test('switched off and on five times while the first open has not answered: no capture is left held, and the last one opens', async t => {
  const s = soundWithHost(t);
  s.host.setDance(true); await settle();
  for (let turn = 0; turn < 5; turn++) { s.host.setDance(false); await settle(); s.host.setDance(true); await settle(); }
  assert.equal(s.host.getState().slots['system-audio']?.id, 'sys-6', 'every capture in between was let go of');
  assert.deepEqual(s.acked, Array.from({ length: 5 }, () => ({ phase: 'released', taken: true })));
  assert.equal(s.opens.length, 1, 'the ones in between are never opened');
  s.opens[0]!(); await settle();
  s.system.active = true; s.opens[1]!(); await settle();
  assert.equal(s.host.opening('system-audio'), false);
  assert.deepEqual(s.acked.at(-1), { phase: 'ready', taken: true });
  s.client.dispose();
});

test('asked for again and switched off before its open could start: the host is not left waiting for it', async t => {
  const s = soundWithHost(t);
  s.host.setDance(true); await settle();
  for (const on of [false, true, false]) { s.host.setDance(on); await settle(); }
  s.opens[0]!(); await settle();
  s.host.setDance(true); await settle();
  assert.equal(s.host.getState().slots['system-audio']?.id, 'sys-3');
  assert.equal(s.opens.length, 2);
  s.client.dispose();
});
