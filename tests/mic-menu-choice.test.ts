import assert from 'node:assert/strict';
import test from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { DeviceSources, microphonePick, type DeviceSourcePorts } from '../shared/senses/device-sources';
import { localCallDeviceStorage } from '../shared/voice/call-device-storage';
import { pickByPriority, type DeviceInfo } from '../shared/voice/call-devices';
import { DEVICES, USB, microphone, pause } from './helpers/two-name-mic';

const list = [...DEVICES, USB] as DeviceInfo[];
const follow = '跟着系统默认', card = 'Microphone (Card)';
const view = async (s: DeviceSources) => {
  const menu = await s.menu('microphone');
  return { checks: menu.items.filter(i => i.checked).map(i => i.label), notes: menu.notes ?? [] };
};

// One in-memory storage. As in the browser, events carry the exact old/new strings and skip the writing page.
function profile(devices = list) {
  let raw: string | null = null;
  const storage = localCallDeviceStorage({ getItem: () => raw, setItem: (_, value) => { raw = value; } });
  type Watch = Parameters<DeviceSourcePorts['watch']>[0];
  const watchers = new Set<Watch>();
  const page = () => {
    let here: Watch;
    return new DeviceSources({
      enumerate: async () => devices, deviceChange: () => () => {},
      watch(fn) { here = fn; watchers.add(fn); return () => watchers.delete(fn); },
      storage: { load: storage.load, save(s) {
        const old = raw; storage.save(s);
        if (old !== raw) for (const cb of watchers) if (cb !== here) cb(microphonePick(old, raw));
      } },
    });
  };
  return { page, storage };
}

test('A: input box without a microphone observer or another window still checks USB', async () => {
  const s = profile().page();
  s.choose('microphone', 'USB');
  assert.deepEqual(await view(s), { checks: ['USB'], notes: [] });
  s.dispose();
});

test('B: default stays checked with a live named device, even when explicitly chosen again', async () => {
  const s = profile().page(), w = microphone({ devices: [...DEVICES, USB] });
  const language = currentUiLanguage();
  try {
    await w.start(); s.observeMicrophone(() => w.input.activeMicrophone);
    const expected = { checks: [follow], notes: ['现在用的是：' + card] };
    assert.deepEqual(await view(s), expected);
    s.choose('microphone', null); await w.input.reselect(); await pause(20);
    assert.deepEqual(await view(s), expected);
    s.choose('microphone', card);
    assert.deepEqual(await view(s), { checks: [card], notes: [] });
    s.choose('microphone', 'USB'); setUiLanguage('en');
    assert.deepEqual(await view(s), { checks: ['USB'], notes: ['Currently using: ' + card] });
  } finally { setUiLanguage(language); s.dispose(); await w.done(); }
});

test('C: an idle owner does not roll back a selection on a false return or ask for input', async () => {
  const s = profile().page(), w = microphone();
  try {
    s.observeMicrophone(() => w.input.activeMicrophone);
    const lines: string[] = [];
    s.followMicrophone(failed => w.input.reselect(failed), line => lines.push(line));
    s.choose('microphone', 'USB'); await pause(20);
    assert.deepEqual(await view(s), { checks: ['USB'], notes: [] });
    assert.deepEqual([w.asked.length, lines.length], [0, 0]);
  } finally { s.dispose(); await w.done(); }
});

test('unknown identity, changed default group and ambiguous aliases never announce a guessed name', async () => {
  const devices = [...list], s = profile(devices).page();
  s.observeMicrophone(() => ({ deviceId: 'default', groupId: 'gone' }));
  assert.deepEqual((await view(s)).notes, []);
  s.observeMicrophone(() => ({ deviceId: 'communications', groupId: 'card' }));
  assert.deepEqual((await view(s)).notes, []);
  s.observeMicrophone(() => ({ deviceId: 'default', groupId: 'card' }));
  devices.push({ ...USB, kind: 'audioinput', deviceId: 'other', groupId: 'card' });
  assert.deepEqual((await view(s)).notes, []);
  s.observeMicrophone(() => ({ deviceId: 'mic-1', groupId: 'card' }));
  assert.deepEqual((await view(s)).notes, ['现在用的是：' + card]);
  s.dispose();
});

for (const cross of [false, true]) test('failed switch restores the entire order and keeps the stream: ' + (cross ? 'another page' : 'same page'), async () => {
  const p = profile(), owner = p.page(), picker = cross ? p.page() : owner;
  const w = microphone({ devices: [...DEVICES, USB] }), lines: string[] = [];
  try {
    if (cross) { picker.choose('microphone', 'Absent'); picker.choose('microphone', card); w.pick.device = 'mic-1'; }
    const before = owner.order('microphone');
    await w.start(); const original = w.open().slice();
    owner.observeMicrophone(() => w.input.activeMicrophone);
    owner.followMicrophone(failed => {
      w.pick.device = pickByPriority(owner.order('microphone'), list, 'audioinput');
      return w.input.reselect(failed);
    }, line => lines.push(line));
    w.mode.refuse = ['usb']; picker.choose('microphone', 'USB');
    picker.choose('camera', 'Camera');
    await pause(40);
    assert.deepEqual(picker.order('microphone'), before);
    assert.deepEqual(owner.order('camera'), ['Camera']);
    assert.deepEqual((await view(picker)).checks, [cross ? card : follow]);
    assert.deepEqual(lines, ['麦克风没换成，已恢复之前的选择。']);
    assert.ok(original.length && original.every(stream => w.open().includes(stream)));
    w.mode.refuse = []; picker.choose('microphone', 'USB'); await pause(40);
    assert.deepEqual(await view(owner), { checks: ['USB'], notes: [] });
    assert.equal(w.input.activeMicrophone?.deviceId, 'usb');
    assert.equal(lines.length, 1);
  } finally { owner.dispose(); picker.dispose(); await w.done(); }
});

test('a late failure cannot undo a newer pick of the very same name, or a list edited elsewhere', async () => {
  const p = profile(), owner = p.page(), picker = p.page(), failures: (() => void)[] = [], lines: string[] = [];
  owner.followMicrophone(async failed => { if (failed) failures.push(failed); return false; }, line => lines.push(line));
  picker.choose('microphone', 'USB'); picker.choose('microphone', null); picker.choose('microphone', 'USB');
  assert.equal(failures.length, 3);
  failures[0](); failures[1]();
  assert.deepEqual(owner.order('microphone'), ['USB']);
  const state = p.storage.load(); state.prefs.inputOrder = [card]; p.storage.save(state);
  failures[2]();
  assert.deepEqual(owner.order('microphone'), [card]);
  assert.deepEqual(lines, []);
  owner.dispose(); picker.dispose();
});

test('closing while a swap waits never turns cancellation into a failed selection', async () => {
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    await w.start(); w.mode.hold = true; w.pick.device = 'usb';
    let failures = 0;
    const swap = w.input.reselect(() => failures++);
    await pause(20);
    const stop = w.input.apply(null); w.release();
    await Promise.all([swap, stop]);
    assert.equal(failures, 0);
    assert.equal(w.input.activeMicrophone, undefined);
  } finally { await w.done(); }
});

test('the second pick keeps its failure handler while the first input is opening', async () => {
  const p = profile(), owner = p.page(), picker = p.page(), lines: string[] = [];
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    await w.start();
    owner.followMicrophone(failed => {
      w.pick.device = pickByPriority(owner.order('microphone'), list, 'audioinput');
      return w.input.reselect(failed);
    }, line => lines.push(line));
    w.mode.hold = true;
    picker.choose('microphone', 'USB'); await pause(20);
    assert.ok(w.asked.some(a => a.deviceId?.exact === 'usb'));
    picker.choose('microphone', card);
    w.mode.refuse = ['mic-1']; w.mode.hold = false; w.release(); await pause(80);
    assert.ok(w.asked.some(a => a.deviceId?.exact === 'mic-1' && a.echoCancellation));
    assert.equal(w.input.activeMicrophone?.deviceId, 'usb');
    assert.deepEqual(owner.order('microphone'), ['USB']);
    assert.equal(lines.length, 1);
  } finally { owner.dispose(); picker.dispose(); await w.done(); }
});

test('an absent preference keeps its own check alongside the live fallback', async () => {
  const s = profile().page();
  s.choose('microphone', card); s.choose('microphone', 'Absent');
  s.observeMicrophone(() => ({ deviceId: 'mic-1', groupId: 'card' }));
  assert.deepEqual(await view(s), { checks: ['Absent（未接入）'], notes: ['现在用的是：' + card] });
  s.dispose();
});

for (const when of ['while the first is still opening', 'one after the other'] as const) test('two picks that both fail go back to where it was before both: ' + when, async () => {
  const headset = { ...USB, deviceId: 'headset', groupId: 'headset', label: 'Headset' };
  const devices2 = [...list, headset] as DeviceInfo[];
  const p = profile(devices2), owner = p.page(), picker = p.page(), lines: string[] = [];
  const w = microphone({ devices: [...DEVICES, USB, headset] });
  try {
    picker.choose('microphone', card); w.pick.device = 'mic-1';
    await w.start();
    owner.followMicrophone(failed => {
      w.pick.device = pickByPriority(owner.order('microphone'), devices2, 'audioinput');
      return w.input.reselect(failed);
    }, line => lines.push(line));
    w.mode.refuse = ['usb', 'headset'];
    if (when === 'one after the other') {
      // The second is chosen before the first one's failure has come back: the same list change, without waiting for any answer.
      picker.choose('microphone', 'USB'); picker.choose('microphone', 'Headset');
    } else {
      w.mode.hold = true;
      picker.choose('microphone', 'USB'); await pause(20);
      picker.choose('microphone', 'Headset');
      w.mode.hold = false; w.release();
    }
    await pause(80);
    assert.deepEqual(owner.order('microphone'), [card]);
    assert.equal(lines.length, 1);
    assert.equal(w.input.activeMicrophone?.deviceId, 'mic-1');
  } finally { owner.dispose(); picker.dispose(); await w.done(); }
});

test('a pick made while the microphone is still being opened is undone when it will not open', async () => {
  const p = profile(), owner = p.page(), picker = p.page(), lines: string[] = [];
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    owner.followMicrophone(failed => {
      w.pick.device = pickByPriority(owner.order('microphone'), list, 'audioinput');
      return w.input.reselect(failed);
    }, line => lines.push(line));
    w.mode.refuse = ['usb']; w.mode.hold = true;
    const starting = w.start(); await pause(20);
    picker.choose('microphone', 'USB');
    w.mode.hold = false; w.release(); await starting; await pause(80);
    assert.deepEqual(owner.order('microphone'), []);
    assert.deepEqual(lines, ['麦克风没换成，已恢复之前的选择。']);
  } finally { owner.dispose(); picker.dispose(); await w.done(); }
});

test('a lost microphone drops a waiting undo: it never fires for a later opening', async () => {
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    await w.start();
    let undone = 0;
    w.mode.hold = true; w.pick.device = 'usb';
    const swap = w.input.reselect(); await pause(20);
    void w.input.reselect(() => undone++); // waits its turn behind the swap under way
    w.unplug('card'); await pause(40);
    w.mode.hold = false; w.release(); await swap;
    w.pick.device = null; await w.start();
    assert.ok(w.input.activeMicrophone, 'open again, on the microphone that is left');
    w.pick.device = 'gone';
    await w.input.reselect(); await pause(20);
    assert.equal(undone, 0);
  } finally { await w.done(); }
});

test('the microphone turned off drops an undo that waits for the stand-in: it never fires for a later opening', async () => {
  const w = microphone({ devices: [...DEVICES, USB] });
  try {
    let undone = 0;
    await w.start(); w.pick.device = 'mic-1'; // the very one that stands in while the speaker is not open yet
    assert.equal(await w.input.reselect(() => { undone++; }), false, 'its turn comes when the stand-in is done');
    await w.input.apply(null);
    w.mode.refuse = ['mic-1']; await w.start(); await w.run(800, w.streams);
    assert.ok(w.input.activeMicrophone, 'open again, on another one');
    await w.input.reselect(); await pause(30); // some device was plugged in or out, days later
    assert.equal(undone, 0);
  } finally { await w.done(); }
});
