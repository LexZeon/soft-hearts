// An unplugged microphone is marked only against names read in this run of the app: a list left by the last run may miss what is plugged in now.
import assert from 'node:assert/strict';
import test from 'node:test';
import { browserDeviceSourcePorts, DeviceSources, type DeviceSourcePorts } from '../shared/senses/device-sources';
import { localCallDeviceStorage } from '../shared/voice/call-device-storage';

const mic = (label: string) => ({ kind: 'audioinput' as const, deviceId: `id-${label}`, groupId: `g-${label}`, label });
const blank = { kind: 'audioinput' as const, deviceId: '', groupId: '', label: '' };

function profile() {
  const map = new Map<string, string>();
  const storage = localCallDeviceStorage({ getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); } });
  let devices = [blank] as ReturnType<typeof mic>[];
  const open = (startsRun = false) => new DeviceSources({ enumerate: async () => devices, storage, startsRun, watch: () => () => {}, deviceChange: () => () => {} } satisfies DeviceSourcePorts);
  return { storage, open, see: (...names: string[]) => { devices = names.length ? names.map(mic) : [blank]; } };
}
const marked = async (sources: DeviceSources) => (await sources.menu('microphone')).items.find(item => item.checked)?.label;

test('a list left by the last run does not mark the chosen microphone', async () => {
  const p = profile(), first = p.open(true);
  first.choose('microphone', 'USB'); p.see('Array'); await first.read(); // unplugged, then the app was quit
  const companion = p.open(true); p.see(); // plugged in again; no microphone opened yet
  assert.equal(await marked(companion), 'USB');
  assert.equal(await marked(p.open()), 'USB', 'the Unbound input box neither');
});

test('names read in this run mark it, and the control window opening later keeps that', async () => {
  const p = profile(), companion = p.open(true);
  companion.choose('microphone', 'USB'); p.see('Array'); await companion.read();
  p.see();
  const controls = p.open();
  assert.equal(await marked(controls), 'USB（未接入）');
  assert.equal(await marked(companion), 'USB（未接入）');
});

test('the same names read again after a start count as read, and the camera alone says nothing about the microphone', async () => {
  const p = profile(), first = p.open(true);
  first.choose('microphone', 'USB'); p.see('Array'); await first.read();
  const companion = p.open(true);
  await companion.read(); p.see();
  assert.equal(await marked(p.open()), 'USB（未接入）');
  p.open(true);
  assert.equal(p.storage.load().pluggedRead, undefined);
});

test('only the companion window starts a run', () => {
  const saved = { window: globalThis.window, location: globalThis.location };
  try {
    for (const [search, starts] of [['?pet=1', true], ['', false], ['?stageDiagnostics=1', false]] as const) { // no-pet-ok: the companion window's address
      Object.assign(globalThis, { location: { search } });
      assert.equal(browserDeviceSourcePorts().startsRun, starts, search);
    }
  } finally { Object.assign(globalThis, saved); }
});
