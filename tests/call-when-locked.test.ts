// The user locks the screen while her microphone is on (docs/claude/2026-12-28-call-when-locked.md). No screen is locked and no device is opened:
// synthetic system events, a fake clock, the real decision, the real capture and runtime hosts, the real window parts. The whole app: tests/call-when-locked-app.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { LockedScreen, lockedBy, presenceWhileLocked, type LockEvent } from '../electron/senses/locked-screen';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MediaRuntime, callGlancesRevoked } from '../electron/senses/media-runtime';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import { OpeningHost } from '../electron/brain/opening-host';
import { callLockedNote } from '../shared/voice/call-locked-note';
import { VOICE_CALL_TEXT, type VoiceCallView } from '../shared/voice/voice-call';
import { t as copy, setUiLanguage } from '../shared/foundation/ui-language';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AudioCaptureState } from '../shared/senses/audio-capture';
import type { RuntimeState } from '../shared/foundation/runtime-state';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { CameraHere } from '../src/senses/camera-here';
import { mountBottomBar } from '../src/stage/window-controls/bottom-bar';
import { userActivityStatus } from '../src/senses/UserActivityPanel';
import { wiringNodes, wiringOption } from './helpers/wiring-source';
import { mic } from './helpers/call-mic';
import { smallWindow } from './helpers/i259-small-window';

const HERS = 'pet' as const; // no-pet-ok: the companion window's name in every capture and call message
const MINUTE = 60_000;

/** The decision over a fake clock; `closed` is what the devices were told. */
function rig(options: { idle?: () => number; hears?: boolean; call?: number | null } = {}) {
  const on = new Map<LockEvent, () => void>(), w = { now: 1_000_000, asked: 0, hears: options.hears ?? true, call: options.call === undefined ? 7 : options.call as number | null, closed: [] as boolean[], idle: options.idle ?? (() => 3) };
  const screen = new LockedScreen({ on: (event, then) => { on.set(event, then); }, idleSeconds: () => { w.asked++; return w.idle(); }, hears: () => w.hears, call: () => w.call,
    rest: value => { w.closed.push(value); }, now: () => w.now });
  return { screen, w, tell: (event: LockEvent) => on.get(event)!() };
}

// ---------------------------------------------------------------- whose lock it is

test('touched within a minute: the user locked it; longer: the computer did; no usable answer: as if the user had', () => {
  assert.equal(lockedBy(0), 'user'); assert.equal(lockedBy(60), 'user');
  assert.equal(lockedBy(61), 'computer'); assert.equal(lockedBy(600), 'computer');
  for (const nothing of [null, NaN, -1, Infinity]) assert.equal(lockedBy(nothing), 'user', String(nothing));
  assert.equal(lockedBy(700, 300), 'user', 'untouched since before the computer slept: the number tells nothing');
  assert.equal(lockedBy(120, 300), 'computer', 'touched after it woke, then left alone');
});

test('the user locks it: closed at once, opened when unlocked; the system was asked once', () => {
  const { screen, w, tell } = rig();
  assert.equal(w.asked, 0, 'nothing is asked before a lock');
  tell('lock-screen');
  assert.deepEqual(w.closed, [true]); assert.equal(screen.resting, true); assert.equal(w.asked, 1);
  tell('lock-screen'); screen.switched();
  assert.deepEqual([w.closed.length, w.asked], [1, 1], 'locked already: nothing again');
  tell('unlock-screen');
  assert.deepEqual(w.closed, [true, false]); assert.equal(screen.resting, false);
  tell('unlock-screen'); assert.equal(w.closed.length, 2);
});

test('the computer locks itself: she goes on hearing', () => {
  const { screen, w, tell } = rig({ idle: () => 300 });
  tell('lock-screen'); screen.switched();
  assert.deepEqual(w.closed, []); assert.equal(screen.resting, false);
  tell('unlock-screen'); assert.deepEqual(w.closed, []);
});

test('no answer, or nonsense: closed', () => {
  for (const idle of [() => { throw new Error('no'); }, () => NaN, () => -5]) {
    const { w, tell } = rig({ idle }); tell('lock-screen'); assert.deepEqual(w.closed, [true]);
  }
});

test('nothing hears: the system is not asked, not even once; a microphone turned on behind that lock waits for the unlock', () => {
  const { screen, w, tell } = rig({ hears: false });
  tell('lock-screen'); screen.switched(); tell('unlock-screen'); tell('lock-screen');
  assert.equal(w.asked, 0); assert.deepEqual(w.closed, []);
  w.hears = true; screen.switched();
  assert.deepEqual(w.closed, [true]); assert.equal(w.asked, 0);
  tell('unlock-screen'); assert.deepEqual(w.closed, [true, false]);
});

test('asleep behind the locked screen and awake again: still closed until it is unlocked; a lock while it goes to sleep is not asked about', () => {
  const { screen, w, tell } = rig();
  tell('lock-screen'); tell('suspend'); w.now += 60 * MINUTE; tell('resume');
  assert.equal(screen.resting, true); assert.deepEqual(w.closed, [true]);
  tell('unlock-screen'); assert.deepEqual(w.closed, [true, false]);
  const lid = rig({ idle: () => 900 }); lid.tell('suspend'); lid.tell('lock-screen');
  assert.deepEqual([lid.w.closed, lid.w.asked], [[true], 0], 'the lid was closed: a sleeping computer hears nothing until it is unlocked');
  const woke = rig({ idle: () => 900 }); woke.tell('suspend'); woke.w.now += 10 * MINUTE; woke.tell('resume'); woke.w.now += 2_000; woke.tell('lock-screen');
  assert.deepEqual(woke.w.closed, [true], 'untouched since before the sleep: it cannot be told');
});

test('what she is told: once, the hours of the lock, only in the same call; never how it was told apart', () => {
  const { screen, w, tell } = rig();
  tell('lock-screen'); const from = w.now; w.now += 5 * MINUTE;
  assert.equal(screen.takeUnheard(), null, 'still locked');
  tell('unlock-screen');
  assert.deepEqual(screen.takeUnheard(), { from, to: w.now }); assert.equal(screen.takeUnheard(), null, 'once');
  tell('lock-screen'); w.call = 8; tell('unlock-screen'); assert.equal(screen.takeUnheard(), null, 'another call');
  tell('lock-screen'); tell('unlock-screen'); w.call = 9; assert.equal(screen.takeUnheard(), null);
  const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).getTime();
  assert.equal(callLockedNote({ from: at(28, 9, 5), to: at(28, 9, 20) }, null, null, new Date(at(28, 9, 30))), '\n（从 09:05 到 09:20，用户的电脑锁着屏，这段时间你没有听到用户这边的声音。）');
  assert.match(callLockedNote({ from: at(28, 23, 50), to: at(29, 0, 10) }), /从 12 月 28 日 23:50 到 12 月 29 日 00:10/u);
  assert.match(callLockedNote({ from: at(28, 9, 5), to: at(28, 9, 20) }, 'en', null, new Date(at(28, 9, 30))), /From 09:05 to 09:20 the user's screen was locked/);
  assert.equal(callLockedNote(null), ''); assert.equal(callLockedNote({ from: 5, to: 1 }), '');
});

// ---------------------------------------------------------------- the microphone's one capture (host)

function capture() {
  let sequence = 0; const published: AudioCaptureState[] = [], lost: string[] = [], timers: (() => void)[] = [];
  const host = new AudioCaptureHost({ available: () => true, publish: state => { published.push(structuredClone(state)); }, lost: source => { lost.push(source); }, id: () => `capture-${++sequence}`,
    later: fn => { timers.push(fn); return () => { const at = timers.indexOf(fn); if (at >= 0) timers.splice(at, 1); }; } });
  const mine = () => host.getState().slots.microphone;
  const newest = () => [...published].reverse().find(state => state.slots.microphone)!.slots.microphone!;
  return { host, lost, timers, mine, ready: () => host.ack(mine()!.owner, { id: mine()!.id, source: 'microphone', revision: mine()!.revision, phase: 'ready' }),
    released: () => host.ack(newest().owner, { id: newest().id, source: 'microphone', revision: newest().revision, phase: 'released' }) };
}

test('locked: the microphone\'s capture is given up, none opens, nothing is reported lost and no opening is timed; unlocked: what is still asked for opens', async () => {
  const c = capture();
  c.host.setChat('controls'); c.host.setDance(true, 'microphone'); c.ready();
  const system = c.host.setDance(true, 'system-audio').slots['system-audio']!.id;
  c.host.rest(true);
  assert.equal(c.mine(), null, 'the device is asked back at once, not only its sound dropped');
  assert.equal(c.host.getState().slots['system-audio']!.id, system, '一起听 is another device');
  assert.equal(c.released(), true);
  assert.doesNotThrow(() => { c.host.setChat('controls'); c.host.setDance(true, 'microphone'); }, 'asked for behind the lock: it waits'); assert.equal(c.mine(), null, 'none opens behind the lock');
  const reading = await Promise.race([c.host.acquire({ scopeId: 's', source: 'microphone', epoch: 1, signal: new AbortController().signal }).then(() => 'open', () => 'refused'), new Promise(done => setImmediate(done, 'asked for'))]);
  assert.deepEqual([reading, c.mine()], ['refused', null]);
  assert.equal(c.host.opening('microphone'), false); assert.deepEqual(c.lost, []);
  assert.equal(c.timers.length, 1, 'only the system sound\'s own opening is timed');
  c.host.rest(false);
  assert.deepEqual([c.mine()?.owner, c.mine()?.chat, c.mine()?.dance], ['controls', true, true]);
});

test('turned off behind the lock: nothing opens at the unlock; the window still releasing: it opens after that', () => {
  const off = capture(); off.host.setChat('controls'); off.ready(); off.host.rest(true); off.released(); off.host.setChat(null); off.host.rest(false);
  assert.equal(off.mine(), null);
  const slow = capture(); slow.host.setChat('controls'); slow.ready(); const first = slow.mine()!.id; slow.host.rest(true); slow.host.rest(false);
  assert.equal(slow.mine(), null, 'the old one is not closed yet');
  slow.released(); assert.ok(slow.mine() && slow.mine()!.id !== first); assert.deepEqual(slow.lost, []);
});

test('a reading of the microphone comes back to the caller', async () => {
  const c = capture(); const open = c.host.acquire({ scopeId: 's', source: 'microphone', epoch: 1, signal: new AbortController().signal }); c.ready(); await open;
  assert.equal(c.host.rest(true)?.scopeId, 's'); assert.equal(c.mine(), null);
});

// ---------------------------------------------------------------- the switches and the camera (host)

const FRAME = 'data:image/jpeg;base64,AAAA';
test('locked: no switch moves, no camera frame is taken or kept, no window may open the camera; unlocked: all as it was', () => {
  const states: RuntimeState[] = [], runtime = new MediaRuntime(next => { states.push(next); });
  runtime.update({ voiceInput: true, cameraSharing: true, cameraImages: true }, 'controls');
  runtime.publishCamera('controls', FRAME); assert.ok(runtime.cameraAttachment());
  const before = { ...runtime.state };
  assert.equal(runtime.holdForLock(true), true); assert.equal(runtime.holdForLock(true), false);
  assert.deepEqual({ ...runtime.state, locked: undefined }, { ...before, locked: undefined }); assert.equal(states.at(-1)!.locked, true);
  assert.equal(runtime.cameraAttachment(), null); assert.equal(runtime.sharesCameraFrames(), false);
  assert.throws(() => runtime.publishCamera('controls', FRAME));
  assert.equal(runtime.allowsMedia('controls', 'video'), false); assert.equal(runtime.allowsMedia('controls', 'video', true), false, 'nor the camera page\'s own preview');
  assert.equal(callGlancesRevoked(before, runtime.state), true, 'a look under way in the call is dropped');
  assert.equal(runtime.update({ voiceInput: true }, 'controls').locked, true, 'a changed switch does not unlock it');
  assert.equal(runtime.holdForLock(false), true); assert.deepEqual(runtime.state, before);
  assert.equal(runtime.cameraAttachment(), null, 'a frame from before the lock is not used again'); assert.equal(runtime.allowsMedia('controls', 'video'), true);
});

test('「别看」 before the lock: still 「别看」 after it; a page that is loaded anew behind the lock stays closed', () => {
  const runtime = new MediaRuntime(() => {}); runtime.update({ cameraSharing: true, cameraImages: true }, 'controls'); runtime.holdCamera(true);
  runtime.holdForLock(true); runtime.holdForLock(false);
  assert.equal(runtime.state.cameraHeld, true); assert.throws(() => runtime.publishCamera('controls', FRAME));
  runtime.holdForLock(true); assert.equal(runtime.reset().locked, true); assert.equal(runtime.state.cameraSharing, false);
});

// ---------------------------------------------------------------- the window: the camera, the words, the lines

test('the window closes the camera itself and opens it again; one that was off or turned off meanwhile stays off', async t => {
  const tracks: { stopped: boolean }[] = [], frames: (string | null)[] = [];
  const names = ['navigator', 'window', 'document'] as const, original = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  t.after(() => { for (const [name, was] of original) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });
  const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  put('navigator', { mediaDevices: { getUserMedia: async () => { const track = { stopped: false, stop() { this.stopped = true; }, addEventListener() {}, removeEventListener() {} }; tracks.push(track); return { getTracks: () => [track], getVideoTracks: () => [track] }; } } });
  put('window', { desktop: { onCameraSample: () => () => {}, publishCameraFrame: async (frame: string | null) => { frames.push(frame); } } });
  put('document', { createElement: () => ({ videoWidth: 640, videoHeight: 480, play: async () => {}, pause() {}, getContext: () => ({ drawImage() {} }), toDataURL: () => FRAME }) });
  const camera = new CameraHere({ windowKind: 'controls', failed: error => { throw error; }, status() {} }); t.after(() => camera.dispose());
  const state = (over: Partial<RuntimeState>): RuntimeState => ({ voiceInput: false, voiceOwner: null, screenSharing: false, cameraSharing: true, cameraImages: true, cameraOwner: 'controls', ...over });
  await camera.apply(state({})); assert.deepEqual(tracks.map(track => track.stopped), [false]);
  await camera.apply(state({ locked: true })); assert.deepEqual(tracks.map(track => track.stopped), [true], 'the device, not only its pictures');
  camera.again(); assert.equal(tracks.length, 1, 'another camera chosen meanwhile is not opened behind the lock');
  await camera.apply(state({})); assert.deepEqual(tracks.map(track => track.stopped), [true, false]);
  await camera.apply(state({ locked: true })); await camera.apply(state({ locked: true, cameraSharing: false, cameraOwner: null })); await camera.apply(state({ cameraSharing: false, cameraOwner: null }));
  assert.equal(tracks.length, 2); assert.ok(tracks.every(track => track.stopped));
});

const LISTENS: RuntimeState = { voiceInput: true, voiceOwner: 'controls', cameraSharing: false, cameraOwner: null, screenSharing: false };
test('half said when it locks: not sent, the host hears the end of it; what still arrives counts for nothing; after the unlock a new sentence is sent', async () => {
  await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS);
    m.feed(0.002, 20); m.feed(0.2, 25); await m.settle();
    const spoke = m.signals.filter(signal => signal === 'speech-start').length; assert.equal(spoke, 1);
    await m.media.applyRuntime({ ...LISTENS, locked: true }); await m.settle();
    assert.equal(m.submits.length, 0); assert.equal(m.signals.at(-1) === 'endpoint' || m.signals.includes('endpoint'), true, 'nobody waits for the rest of it');
    assert.equal(m.statuses.at(-1), copy('voice.capture.locked'));
    m.feed(0.2, 25); m.feed(0.002, 60); await m.settle(); await m.runTimers();
    assert.deepEqual([m.submits.length, m.signals.filter(signal => signal === 'speech-start').length], [0, spoke], 'nothing after the lock is heard');
    m.media.microphoneReady(false); assert.equal(m.statuses.at(-1), copy('voice.capture.locked'), 'closing: not 「在接通」');
    await m.media.applyRuntime(LISTENS); m.media.microphoneReady(true); await m.settle();
    assert.notEqual(m.statuses.at(-1), copy('voice.capture.locked'));
    m.feed(0.002, 20); m.feed(0.2, 25); m.feed(0.002, 60); await m.settle(); await m.runTimers();
    assert.equal(m.submits.length, 1);
  });
});

test('a sentence already ended before the lock is still sent', async () => {
  await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS);
    m.feed(0.002, 20); m.feed(0.2, 25); m.feed(0.002, 60);
    await m.media.applyRuntime({ ...LISTENS, locked: true }); await m.settle(); await m.runTimers();
    assert.equal(m.submits.length, 1);
  });
});

async function panel(t: Parameters<typeof smallWindow>[0], windowKind: 'pet' | 'controls') { // no-pet-ok: the window kind
  const w = smallWindow(t), states: { inCall: boolean; locked?: true }[] = [];
  let push!: (view: VoiceCallView) => void;
  const call = new CallControls({
    windowKind, voice: () => DEFAULT_SETTINGS.voice, audio: { duck() {}, sinkChanged() {} } as never,
    api: { getVoiceCall: async () => ({ on: false, owner: null, since: null, ended: null, fillers: null }), onVoiceCall: (fn: typeof push) => { push = fn; } } as never,
    media: () => ({ setCall() {}, setEchoGuard() {}, tellHearing() {} }), replyBusy: () => false, notify() {}, onBarState: state => { states.push(state); },
  });
  await call.init(w.byId('voice-action-slot') as unknown as HTMLElement); call.advisor = null;
  return { call, push, states, says: () => (call as unknown as { mark: HTMLElement }).mark.textContent };
}
for (const kind of [HERS, 'controls'] as const) {
  test(`the ${kind === HERS ? 'window with the microphone' : 'other window'} says 「锁屏了，先不听」 while it is locked, and 「在听」 again after`, async t => {
    const p = await panel(t, kind), view: VoiceCallView = { on: true, owner: HERS, since: 1, ended: null, fillers: null };
    p.push(view); p.call.voiceLine(copy('voice.capture.listening')); assert.equal(p.says(), VOICE_CALL_TEXT.listening, kind);
    p.push({ ...view, locked: true, micWaiting: true }); if (kind === HERS) p.call.voiceLine(copy('voice.capture.locked'));
    assert.equal(p.says(), VOICE_CALL_TEXT.locked, kind);
    if (kind === HERS) assert.equal(p.states.at(-1)!.locked, true, 'the talk box is told');
    p.push(view); if (kind === HERS) p.call.voiceLine(copy('voice.capture.listening'));
    assert.equal(p.says(), VOICE_CALL_TEXT.listening, kind);
    assert.ok(ENGLISH_UI_COPY[VOICE_CALL_TEXT.title]);
  });
}

test('the talk box says it too, in Chinese and English', () => {
  const input = { placeholder: '', value: '', addEventListener() {} }, bar = { classList: { add() {}, toggle() {} }, ownerDocument: { createElement: () => ({ setAttribute() {} }) }, prepend() {} };
  const words = { base: 'base', first: 'first', waiting: 'waiting', listening: 'listening', her: 'her', locked: VOICE_CALL_TEXT.locked };
  const mounted = mountBottomBar({ bar, input, form: { addEventListener() {} } } as never, () => words, null);
  mounted.call({ inCall: true, herTurn: false, waiting: true, locked: true }); assert.equal(input.placeholder, '锁屏了，先不听');
  mounted.call({ inCall: true, herTurn: false, waiting: false }); assert.equal(input.placeholder, 'listening');
  try { setUiLanguage('en'); assert.equal(copy('voice.capture.locked'), 'Screen locked · not listening'); } finally { setUiLanguage('zh-CN'); }
});

// ---------------------------------------------------------------- the call goes on; she starts nothing

test('a lock hangs nothing up; the user\'s own 「多久没人说话就挂断」 goes on counting', async () => {
  let now = 0; const { screen, w, tell } = rig(), voice = { on: true, owner: HERS as typeof HERS | null };
  const call = new VoiceCallController({ now: () => now, timers: { set: () => 0, clear() {} }, voiceInput: () => ({ ...voice }), turnOnVoice: () => true, turnOffVoice: () => { voice.on = false; voice.owner = null; },
    windowShown: () => true, asleep: () => false, fillers: () => null, keepWarm() {}, silenceHangUpMs: () => 5 * MINUTE, publish() {} });
  await call.start(HERS, 'button');
  tell('lock-screen'); now += 4 * MINUTE; w.now += 4 * MINUTE; call.check();
  assert.equal(call.view().on, true); assert.equal(screen.resting, true);
  now += 2 * MINUTE; call.check(); assert.equal(call.view().ended, 'silence');
});

test('while it rests she brings nothing up and no model is asked; a reminder the user set is still said; after the unlock all as before', () => {
  const offered: string[] = []; let rests = true;
  const opening = new OpeningHost({ clock: () => 1_000, developerMode: () => false, innerOn: () => true, visitor: () => false, releaseSpeech: () => {},
    presence: { view: () => presenceWhileLocked(null, rests) }, // 「知道你是不是在忙」 off: nothing else holds her back
    loop: { claims: () => false, asleep: () => false, quietNow: () => ({}), restReminderDue: () => false, offerOpportunity: (_cue: unknown, focus: string) => { offered.push(focus); return true; } },
  } as unknown as ConstructorParameters<typeof OpeningHost>[0]);
  const claim = (id: string, claimants: object) => opening.claim({ id, at: 1_000, kind: 'speech' } as never, { memorial: () => { offered.push('memorial'); return true; }, r20: () => false, vision: () => { offered.push('vision'); return true; }, ambient: () => false, ...claimants } as never,
    { characterId: 'A', snapshot: {}, parameters: {} } as never);
  assert.equal(claim('one', {}), 'held'); assert.deepEqual(offered, []);
  assert.equal(claim('two', { moment: () => ({ asked: true, put() {} }) }), 'inner'); assert.deepEqual(offered, ['moment']);
  assert.notEqual(claim('three', { moment: () => ({ put() {} }) }), 'inner', 'a moment she noticed herself waits');
  rests = false; claim('four', {}); assert.equal(offered.length, 2);
  const away = { presence: 'away', interrupt: 'no', source: 'input', why: 'locked' } as const, here = { presence: 'idle', interrupt: 'yes', source: 'input' } as const;
  assert.equal(presenceWhileLocked(away, true), away, 'known to be away: a reminder waits as before'); assert.equal(presenceWhileLocked(here, true)?.interrupt, 'no'); assert.equal(presenceWhileLocked(here, false), here);
});

test('the app reads it where she decides to speak: the opening choice, her urge, and what she says about a sound', () => {
  const inner = wiringOption('impulse', 'presence'), opening = wiringOption('innerLoopHost', 'presence');
  const run = (text: string, rests: boolean) => new Function('presenceBehindLock', 'userActivity', `return (${text});`)((seen: null) => presenceWhileLocked(seen, rests), { presence: () => null });
  for (const rests of [true, false]) { assert.equal(run(inner, rests)()?.interrupt, rests ? 'no' : undefined); assert.equal(run(opening.replace(/ as [A-Z]\w+/g, ''), rests).view()?.interrupt, rests ? 'no' : undefined); }
  const [comment] = wiringNodes((node): node is ts.PropertyAssignment => ts.isPropertyAssignment(node) && node.name.getText() === 'canComment' && node.initializer.getText().includes('herOnScreen'));
  const may = (rests: boolean) => new Function('lockRests', 'herOnScreen', 'needs', 'userInputUntil', 'companion', 'replySpeechBusy', 'ambientSpeakingOwners', 'pending', `return (${comment.node.initializer.getText()})();`)(
    () => rests, () => true, {}, 0, { mood: { get: () => ({ snapshot: { phase: 'idle' } }) } }, () => false, new Set(), new Map());
  assert.deepEqual([may(false), may(true)], [true, false]);
});

test('the page 「知道你是不是在忙」 says the one exception', () => {
  assert.match(userActivityStatus({ enabled: false } as never), /不读；只在麦克风或摄像头开着时锁屏那一刻读一次/u);
});
