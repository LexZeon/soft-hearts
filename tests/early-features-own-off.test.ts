// I-307 (c636-7): what the user switched off with its own switch is not switched on again by the early features, after an update or a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { ModelPhysicsSettingsStore } from '../electron/stage/model-physics-settings';
import { PhysicsTuningStore } from '../electron/stage/physics-tuning-store';
import { EarlyFeaturesLedger, openStored } from '../electron/wiring/early-features-store-wiring';
import { storedEarlyBindings, type StoredEarlyPorts } from '../electron/wiring/early-features-stored-wiring';
import { UnboundHost, type UnboundHostPorts } from '../electron/unbound/host';

/** The stores as a start of the app reads them, then the early features' once-only opening. */
async function start(directory: string) {
  const deform = new DeformSettingsStore(directory), tuning = new PhysicsTuningStore(directory);
  const physics = new ModelPhysicsSettingsStore(path.join(directory, 'model-physics.json'));
  await deform.load(); await tuning.load(); await physics.load();
  let settings = { smileEyesOnReturn: false, voice: {} };
  const ports: StoredEarlyPorts = {
    settings: { get current() { return settings; }, update: async change => { settings = change(settings as never) as never; } },
    deform, physics, tuning, publishSettings() {}, publishPhysics() {},
  };
  return { deform, physics, open: () => openStored(new EarlyFeaturesLedger(directory, 'open-edition'), new Map(storedEarlyBindings(ports)), '2026-12-25') };
}

async function folder(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'early-own-off-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 30 }));
  return directory;
}

test('the soft layer and hair switched on and off by hand stay off', async t => {
  const directory = await folder(t), before = await start(directory);
  await before.deform.persist({ enabled: true });
  await before.deform.persist({ enabled: false });
  await before.deform.persist({ softness: 0.7 }); // a later save keeps what is known about the switch
  await before.physics.persist({ hair: { enabled: true } });
  await before.physics.persist({ hair: { enabled: false } });
  await before.physics.persist({ chest: { enabled: true } });
  const after = await start(directory);
  await after.open();
  assert.equal(after.deform.current.enabled, false);
  assert.equal(after.physics.current.hair.enabled, false);
});

test('a switch nobody turned is still opened, also beside other settings of the same file', async t => {
  const directory = await folder(t), before = await start(directory);
  await before.deform.persist({ softness: 0.7 });
  await before.physics.persist({ chest: { enabled: true } });
  const after = await start(directory);
  await after.open();
  assert.equal(after.deform.current.enabled, true);
  assert.equal(after.physics.current.hair.enabled, true);
});

test('「身体自己做」 switched by the user is told to whoever keeps it across restarts', () => {
  const told: boolean[] = [];
  const host = new UnboundHost({ developerMode: () => true, publish() {}, ipcMain: { on() {}, handle() {}, removeHandler() {}, removeListener() {} },
    bodyActsChosen: (on: boolean) => { told.push(on); } } as unknown as UnboundHostPorts);
  host.apply({ bodyActs: false });
  assert.equal(host.bodyActs, false);
  host.apply({ bodyActs: true });
  assert.deepEqual(told, [false, true]);
});
