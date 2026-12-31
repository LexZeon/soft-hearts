// Run unchanged against both trees. All devices and storage are in memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DeviceSources } from '../shared/senses/device-sources';
import { emptyCallDeviceState } from '../shared/voice/call-device-storage';
import { pickByPriority, type DeviceInfo } from '../shared/voice/call-devices';
import { DEVICES, USB, microphone, pause } from '../tests/helpers/two-name-mic';

const devices = [...DEVICES, USB] as DeviceInfo[];
const card = 'Microphone (Card)';
function page() {
  let stored = emptyCallDeviceState();
  return new DeviceSources({ enumerate: async () => devices, watch: () => () => {}, deviceChange: () => () => {},
    storage: { load: () => structuredClone(stored), save(s) { stored = structuredClone(s); } } });
}
const checked = async (page: DeviceSources) => (await page.menu('microphone')).items.filter(i => i.checked).map(i => i.label);

test('default and a deliberate USB choice without an open microphone both keep their check', async () => {
  const s = page();
  try {
    assert.deepEqual(await checked(s), ['跟着系统默认']);
    s.choose('microphone', 'USB');
    assert.deepEqual(await checked(s), ['USB']);
  } finally { s.dispose(); }
});

test('a plugged-in reserve is not the preferred microphone', async () => {
  const s = page();
  try {
    s.choose('microphone', card); s.choose('microphone', 'Absent');
    assert.equal(pickByPriority(s.order('microphone'), devices, 'audioinput'), 'mic-1');
    assert.deepEqual(await checked(s), ['Absent（未接入）']);
  } finally { s.dispose(); }
});

for (const previous of [null, card]) test('failed USB switch leaves the old stream and checks ' + (previous ?? 'default'), async () => {
  const s = page(), w = microphone({ devices: [...DEVICES, USB] });
  try {
    s.choose('microphone', previous);
    const pick = () => pickByPriority(s.order('microphone'), devices, 'audioinput');
    w.pick.device = pick();
    await w.start();
    const open = w.open().slice(), calls = w.asked.length;
    const retry = (failed?: () => void) => {
      w.pick.device = pick();
      return (w.input as { reselect(onFailure?: () => void): Promise<boolean> }).reselect(failed);
    };
    // Same two paths as sources-wiring.ts. No test code edits preferences after the user chooses.
    const optional = s as DeviceSources & { followMicrophone?(fn: typeof retry, tell: (message: string) => void): () => void };
    if (optional.followMicrophone) optional.followMicrophone(retry, () => {});
    else s.onChange(() => { void retry(); });
    w.mode.refuse = ['usb'];
    s.choose('microphone', 'USB'); await pause(40);
    assert.ok(w.asked.slice(calls).some(c => c.deviceId?.exact === 'usb' && c.echoCancellation), 'actually tried the refused USB input');
    assert.ok(open.length && open.every(stream => w.open().includes(stream)), 'the old capture still runs');
    assert.deepEqual(await checked(s), [previous ?? '跟着系统默认']);
    assert.deepEqual(s.order('microphone'), previous ? [previous] : []);
  } finally { s.dispose(); await w.done(); }
});
