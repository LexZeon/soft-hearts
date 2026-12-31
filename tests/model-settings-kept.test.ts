// 关掉不等于删掉: when more models have saved settings than there is usually room
// for, nothing the user set by hand is dropped. Records that can be worked out again make room first; when all are hand-set the room grows, and at the
// ceiling the new one is refused with a sentence that says so. Real stores in a temporary folder; made-up model keys.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ModelCapabilityStore, MAX_MODEL_CAPABILITY_RECORDS, MAX_HAND_SET_CAPABILITY_RECORDS } from '../electron/stage/model-capability-store';
import { PhysicsTuningStore, MAX_TUNED_MODELS } from '../electron/stage/physics-tuning-store';
import type { ModelPhysicsTuning } from '../shared/stage/physics-tuning';

const tuningOf = (): ModelPhysicsTuning => ({ version: 1, rig: '1/1/1', substepHz: 65, collisions: { chestArms: false, hairBody: true }, groups: {} });
const key = (n: number) => n.toString(16).padStart(64, '0');
const folder = async (t: TestContext) => { const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-model-kept-')); t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })); return directory; };
const quiet = { write: async () => {} };
const hand = (store: ModelCapabilityStore, n: number) => store.update(key(n), record => ({ ...record, choices: { blush: 'off' as const } }));
const auto = (store: ModelCapabilityStore, n: number) => store.update(key(n), record => ({ ...record, checkedAt: 1 }));

test('a capability record the user set stays while ones that can be checked again make room', async t => {
  const store = new ModelCapabilityStore(await folder(t), quiet); await store.load();
  await hand(store, 0);
  for (let i = 1; i <= MAX_MODEL_CAPABILITY_RECORDS + 3; i++) await auto(store, i);
  assert.deepEqual(store.get(key(0))?.choices, { blush: 'off' }, 'the oldest of all, but hand-set');
  assert.equal(store.get(key(1)), null, 'the oldest that can be checked again went');
  assert.ok(store.get(key(MAX_MODEL_CAPABILITY_RECORDS + 3)));
});

test('all hand-set: the room grows, is kept across a restart, and past the ceiling the new one is refused out loud', async t => {
  const directory = await folder(t), store = new ModelCapabilityStore(directory); await store.load();
  for (let i = 0; i < MAX_MODEL_CAPABILITY_RECORDS + 2; i++) await hand(store, i);
  await auto(store, 9000);
  assert.ok(store.get(key(9000)), 'the one just checked is not thrown straight out');
  assert.ok(store.get(key(0)));
  const again = new ModelCapabilityStore(directory); await again.load();
  assert.ok(again.get(key(0)) && again.get(key(MAX_MODEL_CAPABILITY_RECORDS + 1)), 'all of them load');

  const full = new ModelCapabilityStore(await folder(t), quiet); await full.load();
  for (let i = 0; i < MAX_HAND_SET_CAPABILITY_RECORDS; i++) await hand(full, i);
  await assert.rejects(hand(full, 9001), /到上限了，这一个没有保存/);
  assert.equal(full.get(key(9001)), null);
  assert.ok(full.get(key(0)));
  await hand(full, 5); // one already kept can still be changed
});

test('a saved physics tuning is never dropped for a newer one: the room grows, then the new one is refused out loud', async t => {
  const directory = await folder(t), store = new PhysicsTuningStore(directory, async () => {}); await store.load();
  const tuning = tuningOf();
  for (let i = 0; i < MAX_TUNED_MODELS; i++) await store.set(key(i), tuning);
  await assert.rejects(store.set(key(9002), tuning), /到上限了，这一个没有保存/);
  assert.equal(store.keys().length, MAX_TUNED_MODELS);
  assert.ok(store.get(key(0)));
  await store.set(key(3), tuning);
  assert.equal(MAX_TUNED_MODELS > 32, true);
});

test('more than the old 32 tunings are all read again after a restart', async t => {
  const directory = await folder(t), store = new PhysicsTuningStore(directory); await store.load();
  for (let i = 0; i < 40; i++) await store.set(key(i), tuningOf());
  const again = new PhysicsTuningStore(directory); await again.load();
  assert.equal(again.keys().length, 40);
});
