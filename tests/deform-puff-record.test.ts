/**
 * The puff and the model's record (docs/claude/2026-12-01-deform-puff.md): the host remembers on the model's capability record that the soft layer is on,
 * its puff is on and her cheeks were found (shared/stage/soft-puff.ts), tells the windows when it changes, and her pick (chat-actions-host) and the card
 * count the cheek-puff action of a model without that shape as 「近似」 only then. The layer or the puff off, or no cheeks: 「缺」 as before.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ModelCapabilityHost } from '../electron/stage/model-capability-host';
import { ModelCapabilityStore } from '../electron/stage/model-capability-store';
import { modelOfRead } from '../electron/brain/chat-actions-host';
import { defaultDeformSettings, type DeformSettings } from '../shared/stage/deform-settings';
import { NO_SOFT_REPORT, type SoftReport } from '../shared/stage/deform-page';
import { acceptCapabilityRecord, emptyCapabilityRecord, type ModelCapabilityUpdate } from '../shared/stage/model-capability-check';
import { softPuffFound, softPuffReady } from '../shared/stage/soft-puff';
import { buildModelProfile } from '../shared/stage/model-profile';
import { JAPANESE_MORPHS, profileInput, toThreeMesh, toyModel } from './helpers/model-fixtures';
import { ModelCapabilitySync } from '../src/stage/model-capability-sync';
import { StageModelProfile } from '../src/stage/model-profile';

const KEY = 'c'.repeat(64);
const report = (over: Partial<SoftReport> = {}, puff = true): SoftReport => ({ model: true, looked: true, supported: true, where: 'window', scene: 1,
  status: [{ tool: 'grab', usable: true, reason: null, ms: 0 }, { tool: 'puff', usable: puff, reason: puff ? null : 'no-cheeks', ms: 0 }], ...over });
const on = (change: (s: DeformSettings) => void = () => {}): DeformSettings => { const s = defaultDeformSettings(); s.enabled = true; s.tools.puff.enabled = true; change(s); return s; };

test('ready only when the stage found the cheeks and both switches are on; every other case is no', () => {
  assert.equal(softPuffFound(report()), true); assert.equal(softPuffReady(report(), on()), true);
  assert.equal(softPuffReady(report({}, false), on()), false, 'no cheeks found');
  assert.equal(softPuffReady(report({ looked: false }), on()), false, 'not looked at yet');
  assert.equal(softPuffReady(report({ supported: false }), on()), false);
  assert.equal(softPuffReady(report({ model: false }), on()), false, 'no model');
  assert.equal(softPuffReady(report(), on(s => { s.enabled = false; })), false, 'the layer off');
  assert.equal(softPuffReady(report(), on(s => { s.tools.puff.enabled = false; })), false, 'the puff off');
  assert.equal(softPuffReady(report(), defaultDeformSettings()), false, 'the defaults are off');
  for (const none of [null, undefined, NO_SOFT_REPORT]) assert.equal(softPuffReady(none, on()), false);
  assert.equal(softPuffReady(report(), null), false);
});

test('the record keeps it only as a real true, and an old record without it reads as no', () => {
  const base = emptyCapabilityRecord(5);
  assert.equal(acceptCapabilityRecord({ ...base, softPuff: true })?.softPuff, true);
  for (const bad of [false, 1, 'yes', null]) assert.equal(acceptCapabilityRecord({ ...base, softPuff: bad })?.softPuff, undefined, String(bad));
  assert.equal(acceptCapabilityRecord(base)?.softPuff, undefined);
});

test('the host sets and clears it on the current model, tells the windows only when it changed, and does nothing without a model', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-puff-record-'));
  try {
    const store = new ModelCapabilityStore(directory); await store.load();
    const sent: ModelCapabilityUpdate[] = []; let current: string | null = KEY;
    const host = new ModelCapabilityHost({ store, current: async () => ({ modelKey: current, modelUrl: 'local://model' }), profile: async () => null, available: () => false,
      developerMode: () => false, broadcast: update => sent.push(update), ask: async () => ({ text: '' }) });
    await host.setSoftPuff(false);
    assert.equal(store.get(KEY)?.softPuff, undefined, 'clearing what was never set sets nothing'); assert.equal(sent.length, 0);
    await host.setSoftPuff(true);
    assert.equal(store.get(KEY)?.softPuff, true); assert.equal(sent.length, 1); assert.equal(sent[0].record.softPuff, true);
    await host.setSoftPuff(true);
    assert.equal(sent.length, 1, 'the same word again says nothing');
    const view = await host.view(); assert.equal(view.record?.softPuff, true);
    await host.setSoftPuff(false);
    assert.equal(store.get(KEY)?.softPuff, undefined); assert.equal(sent.length, 2);
    current = null; await host.setSoftPuff(true);
    assert.equal(sent.length, 2, 'no model: nothing is written');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('her pick: the cheek puff of a model without the shape is offered only with the soft layer\'s word; a model with its own shape always; a model without a profile never', () => {
  const plain = buildModelProfile(profileInput(toyModel())), shaped = buildModelProfile(profileInput(toyModel({ morphs: [...JAPANESE_MORPHS, { name: 'cheekPuff', region: 'cheeks', amount: 0.2 }] })));
  const read = (profile: typeof plain | null, softPuff?: boolean) => ({ view: { modelKey: KEY, modelUrl: 'x', profile, record: { ...emptyCapabilityRecord(1), ...(softPuff ? { softPuff } : {}) } }, fits: null }) as never;
  assert.equal(modelOfRead(read(plain))!.support!['cheek-puff'].ok, false, 'as before: missing');
  assert.equal(modelOfRead(read(plain, true))!.support!['cheek-puff'].ok, true, 'with the soft layer\'s word: approximate');
  assert.ok(modelOfRead(read(plain, true))!.support!['cheek-puff'].approximate?.length);
  assert.equal(modelOfRead(read(plain, true))!.support!.wink.ok, modelOfRead(read(plain))!.support!.wink.ok, 'nothing else changes');
  assert.equal(modelOfRead(read(shaped))!.support!['cheek-puff'].ok, true); assert.equal(modelOfRead(read(shaped))!.support!['cheek-puff'].approximate, undefined);
  assert.equal(modelOfRead(read(null, true)), null, 'a model with no profile (a VRM today) is offered nothing, whatever the layer says');
});

test('the character page\'s card: a model without the shape reads 「近似」 once the host remembers the soft layer\'s word, and 「缺」 again when it is cleared', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-puff-card-'));
  const mesh = toThreeMesh(toyModel());
  try {
    const store = new ModelCapabilityStore(directory); await store.load();
    let sync!: ModelCapabilitySync, hostProfile: unknown = null;
    const host = new ModelCapabilityHost({ store, current: async () => ({ modelKey: KEY, modelUrl: 'local://toy' }), profile: async () => hostProfile === null ? null : JSON.parse(JSON.stringify(hostProfile)),
      available: () => false, ask: async () => ({ text: '{}' }), developerMode: () => false, broadcast: update => sync.receive(update) });
    sync = new ModelCapabilitySync({ api: { getModelCapabilities: () => host.view(), askModelCapabilityNames: (key, request) => host.ask(key, request), saveModelCapabilityCheck: (key, matches) => host.saveCheck(key, matches) },
      apply: () => {}, retryDelaysMs: [1, 1], wait: async () => {} });
    const profile = new StageModelProfile(mesh, { reviewed: false });
    hostProfile = profile.namedProfile; sync.profileBuilt(profile); await sync.settled();
    assert.equal(sync.state.adaptation!.actions['cheek-puff'].ok, false, 'as before');
    await host.setSoftPuff(true);
    assert.equal(sync.state.adaptation!.actions['cheek-puff'].ok, true); assert.ok(sync.state.adaptation!.actions['cheek-puff'].approximate?.length);
    await host.setSoftPuff(false);
    assert.equal(sync.state.adaptation!.actions['cheek-puff'].ok, false, 'the layer off: missing again');
    sync.dispose();
  } finally { mesh.geometry.dispose(); await rm(directory, { recursive: true, force: true }); }
});
