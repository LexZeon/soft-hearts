// throughclaude-3 (docs/claude/2026-12-26-read2-models.md): the user's Claude says a sense is open only when its device said so. The real bridge
// and tools, over the app's own order of things: the switch reads on at once, the companion's window opens the device after that, and a device
// that cannot be used puts the switch back off.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHostBridge } from '../electron/safety/agent-channel/bridge';
import { MediaRuntime } from '../electron/senses/media-runtime';
import { senseDevice, waitForDevice, type SenseDeviceState } from '../shared/foundation/sense-device';
import { devicesNotOpen } from '../electron/safety/agent-channel/tools/sense-opened';
import { truthWorld } from './helpers/app-tools-truth';

const root = mkdtempSync(path.join(os.tmpdir(), 'shn-sense-opened-'));
test.after(() => rmSync(root, { recursive: true, force: true }));
let made = 0;
/** A world whose devices answer as `after` says, a little after the switch was set. */
async function world(t: TestContext, after: 'open' | 'fails' | 'silent') {
  const w = await truthWorld(path.join(root, String(made++)), 'asr-installed'), bridge = w.bridge, set = bridge.setPerception!.bind(bridge);
  t.after(() => w.host.dispose()); // also when a check fails: a world left open keeps the file from ending
  let device: SenseDeviceState = 'open';
  bridge.perceptionDevice = kind => kind === 'screen' || kind === 'face_check' ? null : device;
  bridge.setPerception = async (kind, enabled, purposes, guard) => {
    const result = await set(kind, enabled, purposes, guard);
    if (enabled) {
      device = 'opening';
      if (after !== 'silent') setTimeout(() => { if (after === 'open') device = 'open'; else void set(kind, false, purposes, () => {}); }, 30);
    }
    return result;
  };
  return w;
}
const DEVICE_KINDS = ['camera', 'camera_images', 'camera_pose', 'microphone', 'system_audio'] as const;

test('a device that cannot be opened: the answer is off and says why, and nothing is offered to undo', async t => {
  for (const kind of DEVICE_KINDS) {
    const w = await world(t, 'fails'), done = await w.call('set_perception', { kind, state: 'on' });
    assert.equal(done.ok, true);
    assert.equal(done.result.on, false, `${kind}: never "on" for a device that did not open`);
    assert.match(done.result.note, /没有打开成/);
    assert.equal(w.undoLabel(), null, `${kind}: it is off already`);
  }
});

test('a device that opens: on, with no note; the screen and the face check open none and are answered at once', async t => {
  for (const kind of [...DEVICE_KINDS, 'screen', 'face_check'] as const) {
    const w = await world(t, 'open'), done = await w.call('set_perception', { kind, state: 'on' });
    assert.deepEqual([done.result.on, done.result.note], [true, undefined], kind);
    assert.equal(done.result.device, kind === 'screen' || kind === 'face_check' ? undefined : 'open');
    assert.ok(w.undoLabel());
  }
});

test('nothing heard in time: said as not confirmed, and get_status goes on saying so until the device answers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = await world(t, 'silent'), call = w.call('set_perception', { kind: 'camera_images', state: 'on' });
  let done: Awaited<typeof call> | null = null;
  void call.then(value => { done = value; });
  for (let i = 0; i < 400 && !done; i++) { await new Promise(resolve => setImmediate(resolve)); t.mock.timers.tick(100); }
  assert.ok(done, 'it answers within the tool’s own time');
  const { result } = done as Awaited<typeof call>;
  assert.deepEqual([result.on, result.device], [true, 'opening']);
  assert.match(result.note, /还没确认/);
  assert.deepEqual((await w.call('get_status')).result.notOpenYet, ['camera_images']);
  w.bridge.perceptionDevice = () => 'open';
  assert.equal((await w.call('get_status')).result.notOpenYet, undefined);
  t.mock.timers.reset();
});

test('voice input and a call through set_setting: a microphone that does not open is not "on"', async t => {
  const w = await world(t, 'fails');
  const voice = await w.call('set_setting', { id: 'voice_input', value: true });
  assert.equal(voice.ok, false); assert.match(voice.error!.message, /没有打开成/);
  w.bridge.perceptionDevice = () => 'opening';
  w.bridge.setVoiceCall = async on => { w.state.voiceCall = on; if (on) setTimeout(() => { w.state.voiceCall = false; }, 30); return null; };
  const call = await w.call('set_setting', { id: 'voice_call', value: true });
  assert.equal(call.ok, false); assert.match(call.error!.message, /没有打开成/);
});

test('turned on behind a locked screen: the answer comes at once and says that it waits for the unlock; get_status says so too', async t => {
  for (const [id, args] of [['set_perception', { kind: 'microphone', state: 'on' }], ['set_perception', { kind: 'camera_images', state: 'on' }], ['set_setting', { id: 'voice_input', value: true }]] as const) {
    const w = await world(t, 'silent'); w.bridge.perceptionDevice = () => 'locked';
    const done = await w.call(id, args); assert.equal(done.ok, true, id);
    assert.match(done.result.note, /锁着屏.*解锁以后才会打开/u); assert.doesNotMatch(done.result.note, /还没确认|没有接上/u);
    const status = (await w.call('get_status')).result;
    assert.deepEqual([status.waitsForUnlock, status.notOpenYet, status.notWorking], [['kind' in args ? args.kind : 'microphone'], undefined, undefined]);
  }
  const w = await world(t, 'silent'); w.bridge.perceptionDevice = () => 'locked';
  w.bridge.setVoiceCall = async on => { w.state.voiceCall = on; return null; };
  const call = await w.call('set_setting', { id: 'voice_call', value: true }); assert.equal(call.ok, true); assert.match(call.result.note, /锁着屏/u);
});

test('the device is read from what it reported, not from its switch', () => {
  const media = new MediaRuntime(undefined, { mode: () => 'local' });
  let pose = true, sound: 'none' | 'opening' | 'ready' = 'none', lost = false;
  const ports = { switches: () => ({ images: media.state.cameraImages === true, pose: media.state.cameraLocal === true }), picturesOpening: () => media.cameraOpening(), poseOpening: () => pose,
    sound: () => sound, soundLost: () => lost };
  media.update({ cameraImages: true }, 'pet'); // no-pet-ok: the media owner id of the companion window
  assert.equal(senseDevice('camera_images', ports), 'opening');
  media.publishCamera('pet', 'data:image/jpeg;base64,AAAA'); // no-pet-ok: as above
  assert.equal(senseDevice('camera_images', ports), 'open', 'its first picture came');
  media.update({ cameraLocal: true }, 'pet'); // no-pet-ok: as above
  assert.equal(senseDevice('camera_pose', ports), 'opening');
  assert.equal(senseDevice('camera_images', ports), 'open', 'the pictures do not wait for the pose reading');
  assert.equal(senseDevice('camera', ports), 'opening', 'the old single switch waits for both');
  pose = false; assert.equal(senseDevice('camera', ports), 'open');
  for (const kind of ['microphone', 'system_audio'] as const) {
    sound = 'none'; assert.equal(senseDevice(kind, ports), 'opening', 'no capture yet is not an open one');
    sound = 'opening'; assert.equal(senseDevice(kind, ports), 'opening');
    sound = 'ready'; assert.equal(senseDevice(kind, ports), 'open');
  }
  for (const kind of DEVICE_KINDS) assert.equal(senseDevice(kind, { ...ports, locked: () => true }), kind === 'system_audio' ? 'open' : 'locked', kind);
  lost = true; assert.equal(senseDevice('system_audio', ports), 'failed'); assert.equal(senseDevice('microphone', ports), 'open');
});

test('waiting ends when the switch goes off, and never lasts past its time', async () => {
  let steps = 0;
  assert.equal(await waitForDevice(() => ++steps > 3 ? 'off' : 'opening', { wait: async () => {} }), 'off');
  steps = 0;
  assert.equal(await waitForDevice(() => 'opening', { waitMs: 1000, wait: async () => { steps++; } }), 'opening');
  assert.equal(steps, 10);
});

test('the app’s bridge passes the device on, and has none for the screen', () => {
  const wiring = { operations: new Map(), controls: () => null, pet: () => null, senseDevice: () => 'opening' } as never; // no-pet-ok: the wiring's existing name for her window
  const bridge = createHostBridge(wiring);
  assert.equal(bridge.perceptionDevice!('camera'), 'opening');
  assert.equal(bridge.perceptionDevice!('screen'), null);
  assert.deepEqual(devicesNotOpen({ perception: () => ({ camera: true, cameraImages: true, microphone: false, screen: true, systemAudio: { music: true, movie: false } }), perceptionDevice: kind => kind === 'system_audio' ? 'failed' : 'opening' }),
    { notOpenYet: ['camera_images'], notWorking: ['system_audio'] });
});
