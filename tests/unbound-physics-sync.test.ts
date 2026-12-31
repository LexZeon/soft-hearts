// Her full-screen stage keeps her physics with the scenes (src/unbound/figure-physics.ts FigurePhysicsSync). Since 12-05 (Codex C-461 item 2,
// docs/claude/2026-12-05-fullscreen-physics-stance-fixes.md): a saved setting is configured in place on the adapter she has (her hair keeps
// its swing), and a late Ammo load answers only the request that asked it (a retired one neither attaches nor marks a failure). The real
// scene refresh, figure, sync, MMD adapter and VRM springs run here; the meshes are synthetic and the Ammo load's order is held by the test.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { defaultDeformTuning } from '../shared/stage/deform-tuning';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { normalizeModelPhysicsSettings, type ModelPhysicsSettings } from '../shared/stage/model-physics';
import { PERF_TIERS, type PerfTier } from '../shared/unbound/perf-tiers';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import type { AmmoModule } from '../src/stage/ammo-runtime';
import { LocalModelPhysics } from '../src/stage/model-physics';
import { placeholderWorld } from '../src/unbound/camera';
import { UnboundFigure } from '../src/unbound/figure';
import { FigurePhysicsSync } from '../src/unbound/figure-physics';
import { keyOfFigure, keyOfMotion, refreshLoadedFigure } from '../src/unbound/figure-scene';
import { mockAmmo, physicsMesh } from './physics-fixture';
import { syntheticStandardBody } from './helpers/unbound-vrm';

const on = normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, quality: 'high' });
const off = normalizeModelPhysicsSettings({});
function loads() {
  const requests: { resolve(ammo: AmmoModule): void; reject(reason: Error): void }[] = [];
  const sync = new FigurePhysicsSync(() => new Promise((resolve, reject) => requests.push({ resolve, reject })));
  return { requests, sync };
}

/** A load that must not be asked: counted and failed at once, so a wrong load shows as a count, never as a wait that hangs the test. */
function noLoads() {
  const requests: unknown[] = [];
  const sync = new FigurePhysicsSync(() => { requests.push(1); return Promise.reject(new Error('no load was expected')); });
  return { requests, sync };
}

function stage(t: TestContext, sync: FigurePhysicsSync, mesh = physicsMesh()) {
  mesh.geometry.userData.MMD.iks ??= [];
  mesh.geometry.userData.MMD.grants ??= [];
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 4 });
  t.after(() => figure.dispose());
  const attach = t.mock.method(figure, 'attachPhysics');
  const soft = t.mock.method(figure, 'configureJelly');
  const scene: UnboundScene = {
    revision: 1, modelUrl: 'mmd-asset://test/figure', reviewed: false, debug: false, breath: 0.5, physics: null, body: { ...UNBOUND_BODY_DEFAULTS },
    motion: { pose: null, gesture: null, expression: null, legacy: false }, world: placeholderWorld(640, 480),
  };
  let shown = true, tier: PerfTier = PERF_TIERS[0], completion = Promise.resolve();
  return {
    figure, attach, soft,
    hide() { shown = false; },
    budget(next: PerfTier) { tier = next; },
    apply(physics: ModelPhysicsSettings) {
      refreshLoadedFigure(figure, { ...scene, physics }, {
        placementHeld: true, figureKey: keyOfFigure(scene), motionKey: keyOfMotion(scene), physics: sync,
        loadModel: () => assert.fail('physics reloaded the model'), loadMotion: () => assert.fail('physics reloaded motion'),
        syncPhysics: (target, s) => { completion = sync.sync(target, s, () => tier, () => shown); },
      });
      return completion;
    },
  };
}

test('hair and chest switches, strengths, the quality cap and soft settings keep the live MMD adapter and its swing', async t => {
  const { sync, requests } = noLoads(), s = stage(t, sync), mock = mockAmmo();
  const physics = new LocalModelPhysics(s.figure.mesh, mock.ammo, on, mock.factory);
  s.figure.attachPhysics(physics);
  function frames(n: number) { for (let i = 0; i < n; i++) { physics.restore(); physics.frame(1 / 60); } }
  await s.apply(on);
  frames(70);
  const objects = physics.getState().createdObjects;
  assert.ok(objects > 0 && physics.getDiagnostics().hair.weight > 0.99);
  await s.apply({ ...on, quality: 'standard' });
  assert.equal(physics.getState().quality, 'standard', 'moving only the quality control reconfigures the same adapter');
  const deform = defaultDeformSettings();
  const labDeform = defaultDeformTuning(), jelly = defaultJellyTuning();
  jelly.follow.enabled = true;
  const tuning = { version: 1, rig: '8/6/10', deform: labDeform, jelly };
  for (const softChange of [
    { deform: { ...deform, enabled: true } },
    { tuning: { version: 1, rig: tuning.rig, deform: labDeform } },
    { tuning: { version: 1, rig: tuning.rig, jelly } },
    { touchSoft: { enabled: true, strength: 0.4 } },
  ]) {
    const requested = normalizeModelPhysicsSettings({ ...on, ...softChange });
    await s.apply(requested);
    assert.deepEqual(s.soft.mock.calls.at(-1)!.arguments[0], requested);
    frames(1);
    assert.equal(physics.getState().createdObjects, objects, 'the soft change kept the active hair world');
  }
  const softer = normalizeModelPhysicsSettings({ ...on, hair: { enabled: true, strength: 0.3 }, deform, tuning, touchSoft: { enabled: true, strength: 0.4 } });
  s.budget(PERF_TIERS[2]);
  await s.apply(softer);
  assert.equal(physics.getState().quality, 'low');
  assert.deepEqual(s.soft.mock.calls.at(-1)!.arguments[0], { ...softer, quality: 'low' });
  frames(90);
  assert.ok(Math.abs(physics.getDiagnostics().hair.weight - 0.3) < 0.001);
  assert.equal(physics.getState().createdObjects, objects, 'no new hair world');
  const chest = normalizeModelPhysicsSettings({ chest: { enabled: true, strength: 0.6 }, quality: 'low' });
  await s.apply(chest);
  frames(1);
  assert.ok(physics.getDiagnostics().hair.weight > 0, 'a disabled part is allowed to fade');
  frames(90);
  assert.equal(physics.getDiagnostics().hair.weight, 0);
  assert.ok(Math.abs(physics.getDiagnostics().chest.weight - 0.6) < 0.001);
  await s.apply(off);
  frames(60);
  assert.equal(mock.alive.size, 0, 'both parts have released their worlds');
  assert.equal(s.attach.mock.callCount(), 1, 'only the initial adapter, still attached');
  assert.equal(requests.length, 0);
});

test('one pending load uses the latest part and effective quality, including a cap changed after the scene', async t => {
  const { sync, requests } = loads(), s = stage(t, sync);
  const first = s.apply(on);
  const last = s.apply(normalizeModelPhysicsSettings({ chest: { enabled: true, strength: 0.7 }, quality: 'high' }));
  s.budget(PERF_TIERS[2]);
  assert.equal(requests.length, 1);
  requests[0].resolve(mockAmmo().ammo);
  await Promise.all([first, last]);
  assert.equal(s.attach.mock.callCount(), 1);
  const state = (s.attach.mock.calls[0].arguments[0] as LocalModelPhysics).getState();
  assert.deepEqual(state.enabled, { hair: false, chest: true });
  assert.equal(state.quality, 'low');
});

test('all parts off while loading, including enabled at zero strength, prevents a late attachment', async t => {
  const { sync, requests } = loads(), s = stage(t, sync);
  const first = s.apply(on);
  await s.apply(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 0 } }));
  requests[0].resolve(mockAmmo().ammo);
  await first;
  assert.equal(s.figure.hasPhysics, false);
  assert.equal(s.attach.mock.callCount(), 0);
});

test('an obsolete rejection after off/on leaves the newer successful adapter and its scene intact', async t => {
  const { sync, requests } = loads(), s = stage(t, sync);
  const old = s.apply(on);
  await s.apply(off);
  const fresh = s.apply(on);
  assert.equal(requests.length, 2);
  requests[1].resolve(mockAmmo().ammo);
  await fresh;
  requests[0].reject(new Error('old load'));
  await old;
  await s.apply(on);
  assert.equal(s.figure.hasPhysics, true);
  assert.equal(s.attach.mock.callCount(), 1);
  assert.equal(s.soft.mock.callCount(), 3, 'the old failure did not mark this scene as failed');
});

test('replaced and no-longer-shown figures ignore late results; a current failure permits the same scene to retry', async t => {
  const { sync, requests } = loads(), a = stage(t, sync), b = stage(t, sync);
  const first = a.apply(on);
  // The new figure can have identical settings. On model load main calls sync directly, independent of differs().
  const scene = { physics: on } as UnboundScene;
  const second = sync.sync(b.figure, scene, () => PERF_TIERS[0], () => true);
  requests[0].resolve(mockAmmo().ammo);
  await first;
  assert.equal(a.attach.mock.callCount(), 0);
  const edited = { ...on, quality: 'low' as const };
  const update = b.apply(edited);
  assert.equal(requests.length, 2, 'the obsolete completion kept the new pending load');
  requests[1].reject(new Error('current load'));
  await Promise.all([second, update]);
  assert.ok(sync.differs({ ...scene, physics: edited }), 'same scene may retry after this failure');
  const retry = b.apply(edited);
  b.hide(); // no replacement has been synced yet
  requests[2].resolve(mockAmmo().ammo);
  await retry;
  assert.equal(b.attach.mock.callCount(), 0);
});

test('a current failure can actually recover on an unchanged scene', async t => {
  const { sync, requests } = loads(), s = stage(t, sync);
  const failed = s.apply(on);
  requests[0].reject(new Error('try again'));
  await failed;
  const again = s.apply(on);
  requests[1].resolve(mockAmmo().ammo);
  await again;
  assert.equal(s.figure.hasPhysics, true);
  assert.equal(s.attach.mock.callCount(), 1);
});

test('a VRM configures its native springs through the same scene update and never requests Ammo', async t => {
  const body = await syntheticStandardBody();
  t.after(() => body.dispose());
  const { sync, requests } = noLoads(), s = stage(t, sync, body.mesh);
  const springs = body.springs!;
  s.budget(PERF_TIERS[2]);
  await s.apply(on);
  assert.deepEqual(springs.currentSettings, { ...on, quality: 'low' });
  await s.apply(off);
  assert.deepEqual(springs.currentSettings, { ...off, quality: 'low' });
  assert.equal(body.springs, springs);
  assert.equal(requests.length, 0);
});
