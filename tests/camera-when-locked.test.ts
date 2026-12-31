// no-pet-ok-file: names the existing element ids of the small window (pet-camera-panel, pet-media-indicator, ...), which keep their old names
// The user locks the screen with only the camera on (docs/claude/2026-12-28-call-when-locked.md). No screen is locked and no camera is opened: synthetic
// system events, a fake clock, the real decision and the real words. With the microphone: tests/call-when-locked.test.ts; the app: tests/camera-when-locked-app.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cameraUses, LockedScreen, type CameraUse, type LockEvent } from '../electron/senses/locked-screen';
import { senseTools } from '../electron/safety/agent-channel/tools/senses';
import { SENSE_CARDS } from '../electron/senses/sense-cards';
import { perceptionTurnState, sharingFacts } from '../shared/brain/perception-rule';
import { CAMERA_LOCK_SHORT, CAMERA_LOCK_TEXT } from '../shared/foundation/camera-lock-text';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { callLockedNote } from '../shared/voice/call-locked-note';
import { parsePoseView, samePoseView, type PoseSensingView } from '../shared/senses/pose-signals';
import { CameraHere } from '../src/senses/camera-here';
import { cameraSnapshot } from '../src/senses/capture';
import { CAMERA_LOCKED, cameraWords } from '../src/senses/CameraSharingPanel';
import { poseStatusText } from '../src/senses/PoseSensingPanel';
import { userActivityStatus } from '../src/senses/UserActivityPanel';
import { wireUnboundSwitches } from '../electron/wiring/unbound-switches-wiring';
import { smallWindow } from './helpers/i259-small-window';

const MINUTE = 60_000;
function rig(idle = 3, on: { mic?: boolean; camera?: boolean; sees?: boolean; uses?: readonly CameraUse[] } = {}) {
  const events = new Map<LockEvent, () => void>(), w = { mic: on.mic ?? false, camera: on.camera ?? true, sees: on.sees ?? on.camera ?? true, call: null as number | null, now: 1_000_000, asked: 0, uses: on.uses ?? ['pictures'] as readonly CameraUse[], open: true, system: null as boolean | null, look: null as (() => void) | null };
  const screen = new LockedScreen({ on: (event, then) => { events.set(event, then); }, idleSeconds: () => { w.asked++; return idle; }, hears: () => w.mic, camera: () => w.camera ? w.uses : [], sees: () => w.sees, call: () => w.call,
    rest: closed => { w.open = !closed; }, now: () => w.now, stillLocked: () => w.system, every: look => { w.look = look; return () => { w.look = null; }; } });
  return { w, screen, tell: (event: LockEvent) => events.get(event)!(), turn: (over: { mic?: boolean; camera?: boolean; uses?: readonly CameraUse[] }) => { Object.assign(w, over); screen.switched(); },
    lockFor: (minutes: number) => { events.get('lock-screen')!(); const from = w.now; w.now += minutes * MINUTE; events.get('unlock-screen')!(); return { from, to: w.now }; } };
}

test('only the camera on: the user\'s own lock closes it, the computer\'s own does not; asked once; with nothing on, never', () => {
  const own = rig(); own.tell('lock-screen'); assert.deepEqual([own.w.open, own.w.asked], [false, 1]); own.tell('unlock-screen'); assert.equal(own.w.open, true);
  const computer = rig(600); computer.tell('lock-screen'); computer.screen.switched(); assert.deepEqual([computer.w.open, computer.w.asked], [true, 1]);
  computer.tell('suspend'); computer.tell('resume'); assert.equal(computer.w.open, false, 'woken behind the lock');
  const off = rig(3, { camera: false }); off.tell('lock-screen'); off.screen.switched(); off.tell('unlock-screen'); assert.deepEqual([off.w.open, off.w.asked], [true, 0]);
  const missed = rig(); missed.w.system = true; missed.tell('lock-screen'); missed.w.system = false; missed.w.look!(); assert.equal(missed.w.open, true);
});

test('behind the computer\'s own lock: what was on goes on; one that is turned on there, first or beside the other, closes everything until the unlock', () => {
  for (const [was, more] of [[{ mic: true, camera: false }, { camera: true }], [{ mic: false, camera: true }, { mic: true }]] as const) {
    const r = rig(600, was); r.tell('lock-screen'); r.screen.switched(); assert.equal(r.w.open, true);
    r.turn(more); assert.deepEqual([r.w.open, r.w.asked], [false, 1]); r.tell('unlock-screen'); assert.equal(r.w.open, true);
  }
  const again = rig(600, { mic: true, camera: true }); again.tell('lock-screen'); again.turn({ camera: false }); assert.equal(again.w.open, true, 'turned off: the other goes on');
  again.turn({ camera: true }); assert.equal(again.w.open, false, 'and on again');
});

test('behind the computer\'s own lock: the other camera switch turned on beside the first one is new too, and closes everything until the unlock', () => {
  for (const was of ['pose', 'pictures', 'snapshot'] as const) for (const more of ['pose', 'pictures', 'snapshot'] as const) {
    if (was === more) continue; const r = rig(600, { uses: [was] }); r.tell('lock-screen'); r.screen.switched(); assert.equal(r.w.open, true);
    r.turn({ uses: [was, more] }); assert.equal(r.w.open, false, `${more} beside ${was}`); r.tell('unlock-screen'); assert.equal(r.w.open, true);
  }
  const less = rig(600, { uses: ['pose', 'pictures'] }); less.tell('lock-screen'); less.turn({ uses: ['pose'] }); assert.equal(less.w.open, true, 'one turned off: the other goes on');
  assert.deepEqual(cameraUses({ cameraSharing: true, cameraLocal: true }, false), ['pose']); assert.deepEqual(cameraUses({ cameraSharing: true, cameraImages: true }, false), ['pictures']);
  assert.deepEqual(cameraUses({ cameraSharing: true, cameraImages: true, cameraLocal: true }, true), ['pose', 'pictures', 'snapshot']);
  assert.deepEqual(cameraUses({ cameraSharing: true }, false), ['pictures'], 'the old single switch: it may send'); assert.deepEqual(cameraUses({ cameraImages: true }, false), []); assert.deepEqual(cameraUses(null, true), ['snapshot']);
});

test('whether the camera is on cannot be read: it counts as on, so the user\'s own lock closes it', () => {
  const events = new Map<LockEvent, () => void>(); let open = true;
  new LockedScreen({ on: (event, then) => { events.set(event, then); }, idleSeconds: () => 3, hears: () => false, camera: () => { throw new Error('not made yet'); }, call: () => null, rest: closed => { open = !closed; }, now: () => 0 });
  events.get('lock-screen')!(); assert.equal(open, false); events.get('unlock-screen')!(); assert.equal(open, true);
});

test('what she did not see: kept until she was told, then never again; a camera off, or held by a 「别看」, has nothing to tell', () => {
  const r = rig(), span = r.lockFor(5);
  assert.deepEqual(r.screen.unseen(), span); assert.deepEqual(r.screen.unseen(), span, 'a reply that failed told her nothing');
  const first = r.screen.unseen(), later = r.lockFor(2); r.screen.toldUnseen(first); assert.deepEqual(r.screen.unseen(), later, 'a newer lock waits for its own turn');
  r.screen.toldUnseen(r.screen.unseen()); assert.equal(r.screen.unseen(), null);
  r.lockFor(1); r.w.sees = false; assert.equal(r.screen.unseen(), null); r.w.sees = true; assert.equal(r.screen.unseen(), null, 'on again later: old news');
  const held = rig(3, { camera: true, sees: false }); held.tell('lock-screen'); held.w.now += MINUTE; held.w.sees = true; held.tell('unlock-screen'); assert.equal(held.screen.unseen(), null, 'she was not looking before the lock either');
  const mic = rig(3, { mic: true, camera: false }); mic.w.call = 7; const quiet = mic.lockFor(5); assert.equal(mic.screen.unseen(), null); assert.deepEqual(mic.screen.takeUnheard(), quiet);
  assert.equal(rig(600).screen.unseen(), null);
});

test('the words: the camera alone never says "not heard"; both over the same hours are one line', () => {
  const at = (minute: number) => new Date(2026, 11, 28, 9, minute).getTime(), a = { from: at(5), to: at(20) }, b = { from: at(10), to: at(20) }, now = new Date(at(30));
  assert.equal(callLockedNote(null, null, a, now), '\n（从 09:05 到 09:20，用户的电脑锁着屏，这段时间摄像头停着，你没有看到用户。）');
  assert.equal(callLockedNote(a, null, { ...a }, now), '\n（从 09:05 到 09:20，用户的电脑锁着屏，这段时间你没有听到用户这边的声音；摄像头停着，你没有看到用户。）');
  assert.match(callLockedNote(null, null, a, new Date(2026, 11, 29, 8)), /从 12 月 28 日 09:05 到 12 月 28 日 09:20/u, 'the next morning it says which day'); assert.match(callLockedNote(null, 'en', a, new Date(2026, 11, 29, 8)), /From 2026-12-28 09:05/);
  assert.equal(callLockedNote(a, null, b).split('\n').length, 3, 'different hours: a line each');
  assert.match(callLockedNote(null, 'en', a), /did not see the user/); assert.doesNotMatch(callLockedNote(null, 'en', a), /heard/); assert.equal(callLockedNote(null), '');
});

const ON = { voiceInput: false, voiceOwner: null, screenSharing: false, cameraSharing: true, cameraImages: true, cameraOwner: 'controls' } as const;
test('behind the lock nothing she reads says the camera is on', () => {
  for (const camera of [{ cameraImages: true }, { cameraImages: false, cameraLocal: true }]) {
    const state = { ...ON, ...camera };
    assert.notEqual(perceptionTurnState(state, [], '看看我').camera, 'off'); assert.match(sharingFacts(state), /摄像头开着/u);
    assert.equal(perceptionTurnState({ ...state, locked: true }, [], '看看我').camera, 'off'); assert.equal(sharingFacts({ ...state, locked: true }), '');
  }
  assert.match(sharingFacts({ ...ON, screenSharing: true, locked: true }), /屏幕共享开着/u);
  let rests = false;
  const out = wireUnboundSwitches({ switches: () => ({ read: () => ({ cameraPose: false, cameraImages: true, microphone: true, screen: true, systemAudio: { music: false, movie: false } }) }) as never, turnedOff: () => [], cameraHeld: () => false,
    resting: () => rests, view: () => null, opening: () => false, wordsBlocked: () => null, settled: async () => {}, state: () => 'unbound' });
  assert.match(out.outsideLine(), /现在开着：摄像头、麦克风、屏幕/u); rests = true; assert.match(out.outsideLine(), /现在开着：屏幕。/u);
});

test('the user locks the screen while a snapshot is being taken: its camera is let go at once, also one that opens late', async t => {
  for (const late of [false, true]) {
    let stopped = 0, open!: (stream: unknown) => void, began!: () => void; const asked = new Promise<void>(done => { began = done; }), permissions: boolean[] = [];
    const names = ['navigator', 'window', 'document'] as const, original = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    const restore = () => { for (const [name, was] of original) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); }; t.after(restore);
    const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    put('window', { desktop: { setCameraPermission: async (on: boolean) => { permissions.push(on); }, onCameraSample: () => () => {}, publishCameraFrame: async () => {} } });
    put('navigator', { mediaDevices: { getUserMedia: () => { began(); return new Promise(done => { open = done; }); } } });
    put('document', { createElement: () => ({ play: async () => {}, pause() {}, requestVideoFrameCallback: () => 1, cancelVideoFrameCallback() {} }) });
    const stream = { getTracks: () => [{ stop: () => { stopped++; } }] }, here = new CameraHere({ windowKind: 'controls', failed() {}, status() {} });
    const shot = cameraSnapshot().then(() => 'taken', error => (error as Error).name); await asked;
    if (!late) { open(stream); await new Promise(done => setImmediate(done)); }
    assert.equal(stopped, 0); void here.apply({ ...ON, cameraSharing: false, cameraImages: false, cameraOwner: null, locked: true });
    const ended = await Promise.race([shot, new Promise(done => setTimeout(done, 500, 'still open'))]); assert.equal(ended, 'AbortError');
    if (late) { open(stream); await new Promise(done => setImmediate(done)); }
    assert.ok(stopped > 0); assert.deepEqual(permissions, [true, false]);
    here.dispose(); restore();
  }
});

test('every place that says she is watching says 「锁屏了，先不看」 while it is locked, and only while a camera is on', t => {
  assert.equal(CAMERA_LOCKED, '锁屏了，先不看'); assert.equal(ENGLISH_UI_COPY[CAMERA_LOCKED], 'Screen locked · not watching');
  assert.match(cameraWords({ ...ON, locked: true }), /锁屏了，先不看/u); assert.doesNotMatch(cameraWords(ON), /锁屏/u); assert.doesNotMatch(cameraWords({ cameraImages: false, cameraLocal: false, locked: true }), /锁屏/u);
  const w = smallWindow(t); w.byId('pet-camera-sharing').click(); w.redraw();
  const line = w.byId('pet-camera-panel').querySelectorAll('p').find(node => node.textContent === CAMERA_LOCKED)!; assert.equal(line.hidden, true, 'not locked');
  const shown = () => [line.hidden, /锁屏了，先不看/u.test(w.byId('pet-media-indicator').textContent ?? ''), /锁屏了，先不看/u.test(w.byId('pet-camera-sharing').dataset.tooltip ?? '')];
  w.ui.applyRuntime({ ...ON, locked: true }); assert.deepEqual(shown(), [false, true, true]); w.ui.applyRuntime(ON); assert.deepEqual(shown(), [true, false, false]);
  w.ui.applyRuntime({ ...ON, voiceInput: true, cameraSharing: false, cameraImages: false, cameraOwner: null, locked: true }); assert.deepEqual(shown(), [true, false, false], 'only the microphone: nothing about looking');
  const view: PoseSensingView = { phase: 'idle', prompt: false, downloadBytes: 1, installedBytes: 1, progress: null, route: null, level: null, componentVersion: 1, notice: '' };
  assert.equal(poseStatusText({ ...view, locked: true }), CAMERA_LOCKED); assert.doesNotMatch(poseStatusText(view), /锁屏/u);
  assert.equal(samePoseView(view, { ...view, locked: true }), false, 'the change is sent to the window'); assert.equal(parsePoseView({ ...view, locked: true })?.locked, true); assert.equal(parsePoseView({ ...view, locked: 'yes' }), null);
});

test('what the user is told before the camera goes on says what a locked screen does, in every way of turning it on; the page 「知道你是不是在忙」 says the exception', () => {
  assert.match(CAMERA_LOCK_TEXT, /你自己锁屏时，摄像头先停，解锁再接着看；电脑没人动自己锁的，照旧看；分不清时，当成你自己锁的/u); assert.match(CAMERA_LOCK_TEXT, /读一次.*不保存、不发出去/u);
  assert.ok(ENGLISH_UI_COPY[CAMERA_LOCK_TEXT]);
  assert.match(readFileSync(new URL('../src/settings/layout.ts', import.meta.url), 'utf8'), /摄像头共享[^\n]*uiText\(CAMERA_LOCK_TEXT\)[^\n]*runtime-camera/u, 'the privacy page');
  const tool = senseTools({ bridge: {} } as never).find(item => item.name === 'set_perception')! as unknown as { confirmation(input: unknown): { detail: string } };
  for (const kind of ['camera', 'camera_images', 'camera_pose']) assert.ok(tool.confirmation({ kind, enabled: true, purposes: [] }).detail.includes(CAMERA_LOCK_TEXT), kind);
  assert.ok(!tool.confirmation({ kind: 'screen', enabled: true, purposes: [] }).detail.includes(CAMERA_LOCK_TEXT));
  for (const choice of SENSE_CARDS.find(card => card.id === 'sense_camera')!.choices) assert.equal(choice.detail.includes(CAMERA_LOCK_SHORT), choice.enabled, choice.value);
  assert.match(userActivityStatus({ enabled: false } as never), /麦克风或摄像头开着时/u);
});
