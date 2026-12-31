// the session lets the app's own two windows, main frame only, see and choose their sound outputs,
// and nothing else gets wider. The real guardSession with a stand-in Electron; then what the page does with a list where the outputs have names
// and the microphones have none (what Electron 45 gives, docs/claude/2026-12-24-speaker-permission.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import module from 'node:module';
import { allowsSpeakerSelection } from '../electron/safety/speaker-permission';
import { deviceSetKey, labelsKnown, namesKnown, playbackKind, type DeviceInfo } from '../shared/voice/call-devices';
import { CALL_DEVICES_STORAGE_KEY, emptyCallDeviceState, localCallDeviceStorage } from '../shared/voice/call-device-storage';
import { DeviceSources } from '../shared/senses/device-sources';
import { CallMicAdvisor, chooseCallOutput } from '../src/voice/voice-call/call-mic';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { MediaWake } from '../src/voice/media-wake';
import { manualClock } from './helpers/manual-clock';
import { until } from './helpers/until';

const NAME = 'speaker-selection';
/** Everything else Electron 45 names (session.setPermissionCheckHandler / setPermissionRequestHandler), and nonsense. */
const OTHERS = ['clipboard-read', 'media', 'display-capture', 'geolocation', 'notifications', 'midi', 'midiSysex', 'mediaKeySystem', 'pointerLock', 'fullscreen', 'openExternal', 'hid', 'serial', 'usb', 'bluetooth',
  'storage-access', 'top-level-storage-access', 'window-management', 'idle-detection', 'fileSystem', 'local-fonts', 'keyboardLock', 'accessibility-events', 'background-sync', 'sensors', 'speaker', 'speaker-selection ', 'Speaker-Selection', '', 'unknown'];

test('the rule: this one permission, the main frame, an own window; anything else no', () => {
  assert.equal(allowsSpeakerSelection(NAME, true, true), true);
  assert.equal(allowsSpeakerSelection(NAME, false, true), false, 'a frame inside the page');
  assert.equal(allowsSpeakerSelection(NAME, true, false), false, 'another window');
  assert.equal(allowsSpeakerSelection(NAME, undefined as never, true), false, 'a frame nobody described');
  for (const other of [...OTHERS, 'clipboard-sanitized-write']) assert.equal(allowsSpeakerSelection(other, true, true), false, other);
});

type Check = (contents: { id: number } | null, permission: string, origin: string, details: { isMainFrame: boolean; mediaType?: string }) => boolean;
type Request = (contents: { id: number }, permission: string, answer: (yes: boolean) => void, details: { isMainFrame: boolean; mediaTypes?: string[] }) => void;
/** electron/wiring/shell-wiring.ts itself, with its two windows (ids 1 and 2) and every sense off. */
async function guard(): Promise<{ check: Check; request: Request; windows: Array<{ gone: boolean; webContents: { id: number } }> }> {
  const electron = new URL('./helpers/app-stand-in/electron.ts', import.meta.url).href;
  const hooks = module.registerHooks({ resolve: (specifier, context, next) => specifier === 'electron' ? { url: electron, shortCircuit: true } : specifier === 'original-fs' ? { url: 'node:fs', shortCircuit: true } : next(specifier, context) });
  try {
    (globalThis as Record<string, unknown>).__dirname ??= '.';
    const shell = await import('../electron/wiring/shell-wiring');
    const { session } = await import(electron) as { session: { defaultSession: unknown } };
    let check: Check | null = null, request: Request | null = null;
    session.defaultSession = { setDisplayMediaRequestHandler() {}, setPermissionCheckHandler(handler: Check) { check = handler; }, setPermissionRequestHandler(handler: Request) { request = handler; } };
    const windows = [1, 2].map(id => ({ gone: false, isDestroyed() { return this.gone; }, webContents: { id, isDestroyed: () => false } }));
    shell.wireShell({ get controls() { return windows[0]; }, get pet() { return windows[1]; } } as never); // no-pet-ok: the port's existing name
    shell.guardSession({ systemAudio: { displayStreams: () => null }, stopSystemAudio() {}, allowsOwnedMedia: () => false } as never, () => false);
    return { check: check!, request: request!, windows };
  } finally { hooks.deregister(); }
}
const asked = (request: Request, id: number, permission: string, details: { isMainFrame: boolean; mediaTypes?: string[] }) => { let answer: boolean | null = null; request({ id }, permission, yes => { answer = yes; }, details); return answer; };

test('the session: the two windows may, no other window, frame, destroyed window or page-less request may', async () => {
  const { check, request, windows } = await guard();
  for (const id of [1, 2]) assert.equal(check({ id }, NAME, 'file://', { isMainFrame: true }), true, `window ${id}`);
  for (const id of [1, 2]) assert.equal(check({ id }, NAME, 'file://', { isMainFrame: false }), false, `a frame inside window ${id}`);
  for (const id of [0, 3, 99]) assert.equal(check({ id }, NAME, 'file://', { isMainFrame: true }), false, `another window (${id}): a card, the input box, the full screen, any window to come`);
  assert.equal(check(null, NAME, 'file://', { isMainFrame: true }), false, 'nobody asks');
  for (const id of [1, 2, 3]) for (const isMainFrame of [true, false]) assert.equal(asked(request, id, NAME, { isMainFrame }), false, 'the browser never asks the request handler for it: it stays shut');
  windows[1].gone = true;
  assert.equal(check({ id: 2 }, NAME, 'file://', { isMainFrame: true }), false, 'a window that is gone');
});

test('nothing else got wider: with every sense off, both handlers refuse all the rest', async () => {
  const { check, request } = await guard();
  for (const id of [1, 2]) for (const permission of OTHERS) {
    for (const mediaType of [undefined, 'audio', 'video', 'unknown']) assert.equal(check({ id }, permission, 'file://', { isMainFrame: true, mediaType }), false, `check ${permission} ${mediaType}`);
    for (const mediaTypes of [undefined, [], ['audio'], ['video'], ['audio', 'video']]) assert.equal(asked(request, id, permission, { isMainFrame: true, mediaTypes }), false, `request ${permission} ${mediaTypes}`);
  }
});

const d = (kind: DeviceInfo['kind'], deviceId: string, label: string, groupId = label && `g-${label}`): DeviceInfo => ({ kind, deviceId, label, groupId });
const OUTPUTS = [d('audiooutput', 'default', 'Default - Speakers (Made Up)', 'g-spk'), d('audiooutput', 'spk', 'Speakers (Made Up)', 'g-spk'), d('audiooutput', 'mon', 'Monitor (Made Up)')];
const BLANKS = [d('audioinput', '', ''), d('videoinput', '', '')];
const MICS = [d('audioinput', 'default', 'Default - Array (Made Up)', 'g-arr'), d('audioinput', 'arr', 'Array (Made Up)', 'g-arr'), d('audioinput', 'usb', 'USB Mic (Made Up)')];
/** What her windows read after an ordinary start now. */
const AT_START = [...OUTPUTS, ...BLANKS];
function box(prefs: Partial<ReturnType<ReturnType<typeof localCallDeviceStorage>['load']>['prefs']> = {}, plugged?: { microphones: string[]; cameras: string[] }) {
  const kept = new Map<string, string>([[CALL_DEVICES_STORAGE_KEY, JSON.stringify({ prefs: { inputOrder: [], outputOrder: [], hintOff: false, ...prefs }, plugged })]]);
  return localCallDeviceStorage({ getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); } });
}

test('each kind\'s names count for themselves: named outputs do not make the microphones known', () => {
  assert.equal(namesKnown(AT_START, 'audiooutput'), true);
  assert.equal(namesKnown(AT_START, 'audioinput'), false);
  assert.equal(labelsKnown(AT_START), false);
  assert.equal(labelsKnown([...OUTPUTS, ...MICS]), true);
  assert.equal(playbackKind(AT_START, []), 'speakers', 'what she plays on can be read without a microphone');
  assert.equal(playbackKind(BLANKS, []), 'unknown');
});

test('a list with no microphone row hides nothing: the outputs\' names count there, and only there', () => {
  assert.equal(labelsKnown(OUTPUTS), true);
  assert.equal(labelsKnown(OUTPUTS.map(device => ({ ...device, label: '' }))), false);
});

test('the output the user chose holds from the start, before any microphone was opened', async () => {
  assert.equal(await chooseCallOutput(async () => AT_START, box({ outputOrder: ['Monitor (Made Up)'], outputBy: 'you' })), 'mon');
  assert.equal(await chooseCallOutput(async () => AT_START, box({ outputOrder: ['Speakers (Made Up)'], outputBy: 'you' })), null, 'it is the system default');
  assert.equal(await chooseCallOutput(async () => BLANKS, box({ outputOrder: ['Monitor (Made Up)'], outputBy: 'you' })), null, 'without the permission: the default, as it was');
});

test('the user\'s chosen microphone still holds: the outputs\' names do not end the second look once the microphone is open', async () => {
  let open = false;
  const advisor = new CallMicAdvisor({ read: async () => open ? [...OUTPUTS, ...MICS] : AT_START, storage: box({ inputOrder: ['USB Mic (Made Up)'] }), now: () => 0, bar: { line() {}, card() {}, clear() {} } });
  assert.deepEqual(await advisor.choice(), { deviceId: null, labelsKnown: false }, 'MicrophoneInput looks again');
  open = true;
  assert.deepEqual(await advisor.choice(), { deviceId: 'usb', labelsKnown: true });
});

test('output names alone are not written down as a device set and not sent to be judged; a call waits for the microphones\' names', async () => {
  const sent: unknown[] = [], storage = box(); let open = false, waits = 0;
  const advisor = new CallMicAdvisor({ read: async () => open ? [...OUTPUTS, ...MICS] : AT_START, storage, now: () => 0, bar: { line() {}, card() {}, clear() {} },
    ask: async devices => { sent.push(devices); return null; }, wait: async () => { waits++; } });
  assert.equal(await advisor.devicesChanged(), null);
  assert.equal(await advisor.suggestionNow(), null);
  assert.equal(await advisor.callStarted(), null);
  assert.equal(waits, 1);
  await new Promise(resolve => setTimeout(resolve, 5)); // pause-ok: nothing comes
  assert.deepEqual([sent, storage.load().seen, storage.load().asked], [[], {}, []], 'nothing kept, nothing sent');
  open = true;
  assert.ok(await advisor.callStarted());
  await until(() => sent.length >= 1 && Object.keys(storage.load().seen).length >= 1);
  assert.equal(sent.length, 1); assert.deepEqual(Object.keys(storage.load().seen), [deviceSetKey([...OUTPUTS, ...MICS])]);
});

test('the microphones and cameras last seen stay in the menus of the windows that cannot read names', async () => {
  const storage = box({}, { microphones: ['USB Mic (Made Up)'], cameras: ['Camera (Made Up)'] }); let list = AT_START;
  const sources = new DeviceSources({ enumerate: async () => list, storage, watch: () => () => {}, deviceChange: () => () => {} });
  const reading = await sources.read();
  assert.deepEqual([reading.microphones, reading.cameras, reading.known], [['USB Mic (Made Up)'], ['Camera (Made Up)'], { microphone: false, camera: false }]);
  assert.deepEqual(storage.load().plugged, { microphones: ['USB Mic (Made Up)'], cameras: ['Camera (Made Up)'] });
  list = [...OUTPUTS, d('audioinput', '', ''), d('videoinput', 'cam', 'Other Camera (Made Up)')]; // a camera was opened, no microphone
  await sources.read();
  assert.deepEqual(storage.load().plugged, { microphones: ['USB Mic (Made Up)'], cameras: ['Other Camera (Made Up)'] });
});

test('from the very start: the first sound output of a window is made on the one the user chose, which the page could not find without the names', async t => {
  const rows = (named: boolean): DeviceInfo[] => named ? [{ kind: 'audiooutput', deviceId: 'default', groupId: 'g1', label: 'Default - Alpha' }, { kind: 'audiooutput', deviceId: 'a', groupId: 'g1', label: 'Alpha' }, { kind: 'audiooutput', deviceId: 'b', groupId: 'g2', label: 'Beta' }]
    : [{ kind: 'audiooutput', deviceId: '', groupId: '', label: '' }];
  const storage = { load: () => ({ ...emptyCallDeviceState(), prefs: { inputOrder: [], outputOrder: ['Beta', 'Alpha'], hintOff: false } }), save() {} };
  for (const [named, at] of [[true, 'b'], [false, '']] as const) {
    const made: string[] = [], clock = manualClock(0);
    const media = new MediaWake({ supported: () => true, now: clock.now, timers: clock.timers, create: () => { let time = 0; return { async setSinkId() {}, async play() {}, pause() {}, get currentTime() { return time += 0.05; } }; } });
    const audio = new SharedAudioOutput({ media, now: clock.now, timers: clock.timers, visibility: null, wake: false, sink: { choose: () => chooseCallOutput(async () => rows(named), storage), timers: clock.timers },
      createContext: sinkId => { made.push(sinkId); return { sinkId, state: 'running', currentTime: 0, addEventListener() {}, async suspend() {}, async close() {}, async setSinkId() {} } as never; } });
    t.after(() => audio.dispose());
    audio.warm(); for (let i = 0; i < 40 && !made.length; i++) { clock.advance(20); for (let k = 0; k < 3; k++) await new Promise<void>(resolve => setImmediate(resolve)); }
    assert.deepEqual(made, [at]);
  }
});
