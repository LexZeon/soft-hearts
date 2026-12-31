// The order of events around a model load and her first showing (docs/claude/2026-12-23-review-stage-stance.md): the real applySettings,
// loadModel, reveal and camera on a stage with no renderer; the model is the synthetic VRM, read through the real loader.
import test, { type TestContext } from 'node:test';
import { Scene } from 'three';
import assert from 'node:assert/strict';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { DEFAULT_CAMERA, WindowView } from '../src/unbound/window-mode/window-view';
import { WindowBodyFit, WindowLoadFraming } from '../src/unbound/window-mode/window-load-framing';
import { syntheticVrm } from './helpers/synthetic-vrm';

const URL_A = 'http://model.invalid/a.vrm', URL_B = 'http://model.invalid/b.vrm';
const settingsFor = (url: string) => ({ camera: { ...DEFAULT_CAMERA }, model: { url }, pet: { followMouse: true }, // no-pet-ok: settings key
  motionLayers: { pose: null, gesture: null, expression: null } });
const tick = async (until: () => boolean) => { for (let i = 0; i < 2000 && !until(); i++) await new Promise<void>(resolve => setImmediate(resolve)); };
/** Stands in for a part of the stage: any member, any depth, any call. */
const part = (): any => { const p: any = new Proxy(function () {}, { get: (t: any, key) => key === 'then' ? undefined : key in t && key !== 'name' && key !== 'length' ? t[key] : p, apply: () => p }); return p; };

function stageWith(more: Record<string, unknown> = {}) {
  const errors: string[] = [];
  const view = new WindowView({ clientWidth: 480, clientHeight: 720 } as HTMLElement, { frameUnframed: true }, { cameraSet() {} });
  view.resize(480, 720);
  view.bounds = { height: 21, width: 12, baseY: 0, centerX: 0 };
  view.setCamera(DEFAULT_CAMERA);
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: { frameUnframed: true, onError: (s: string) => errors.push(s) }, view, settingsGeneration: 0, modelGeneration: 1, modelUrl: '', motionKey: '',
    pendingModel: Promise.resolve(), tools: { modelCleared() {} }, cameraEdit: { interacting: false }, presence: 0, presenceTarget: 0, loadFraming: new WindowLoadFraming(), bodyFit: new WindowBodyFit(),
    renderer: { domElement: { style: {} }, render() {}, compile() {} }, lively: part(), face: part(), motions: part(), body: null, posedBody: null, host: {}, ...more,
  });
  return { stage, view, errors };
}

/** What the real loadModel needs beside the above. */
const loading = () => ({ lidFollow: { loading() {}, loaded: () => false, forget() {} }, leaveModel() {}, clearModel(this: any) { this.body = this.posedBody = null; },
  host: { isBehaviorModelSupported: async () => false, getRestStand: () => new Promise<never>(() => {}) }, idle: Promise.resolve(null), random: () => 0.5,
  speakingSources: new Set(), idleHold: part(), blush: part(), pull: part(), physics: part(), reactions: part(), ownLife: part(), scene: new Scene(),
  refreshBlush() {}, attachHair() {}, gameView: () => null });

function fakeFetch(t: TestContext, answer: () => Response) {
  const was = globalThis.fetch, events = (globalThis as any).ProgressEvent, own = (globalThis as any).self;
  (globalThis as any).self ??= globalThis;
  globalThis.fetch = async () => answer();
  (globalThis as any).ProgressEvent ??= class { constructor(public type: string, init?: object) { Object.assign(this, init); } };
  t.after(() => { globalThis.fetch = was; (globalThis as any).ProgressEvent = events; (globalThis as any).self = own; });
}

test('motions that are slow after the model is ready: she is not shown with her arms out at 3 s, and is shown in the end if they never arrive', async t => {
  const bytes = syntheticVrm();
  fakeFetch(t, () => new Response(bytes as BodyInit));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { stage, errors } = stageWith(loading());
  void stage.applySettings(settingsFor(URL_A));
  await tick(() => stage.motionKey !== ''); // the model is in; her stand has been asked for and does not come
  assert.deepEqual(errors, []);
  assert.ok(stage.body, 'the model loaded');
  t.mock.timers.tick(3_000);
  assert.equal(stage.presenceTarget, 0, 'not shown before her motions');
  t.mock.timers.tick(9_000);
  assert.equal(stage.presenceTarget, 1, 'never unseen for good');
});

test('a model load that failed is tried again by the next settings pass', async t => {
  let reads = 0;
  fakeFetch(t, () => { reads++; return new Response('locked', { status: 500 }); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { stage, errors } = stageWith(loading());
  const pass = async () => { // each pass reads it three times: tests/load-again.test.ts
    let over = false; void stage.applySettings(settingsFor(URL_A)).then(() => { over = true; });
    for (let i = 0; i < 10 && !over; i++) { await tick(() => false); t.mock.timers.tick(1000); }
    assert.ok(over);
  };
  await pass();
  assert.equal(errors.length, 1);
  assert.equal(stage.body, null); assert.equal(reads, 3);
  await pass();
  assert.equal(reads, 6, 'the same model is read again');
});

/** A stage that shows body A, or is about to, with her motions still on the way. */
async function loadingMotions(more: Record<string, unknown> = {}) {
  let release!: () => void;
  const stand = new Promise<null>(resolve => { release = () => resolve(null); });
  let asked = false;
  const body = { figure: { mesh: {}, setBreath() {}, setClips() {} } };
  const made = stageWith({ modelUrl: URL_A, body, host: { getRestStand: () => { asked = true; return stand; } }, ...more });
  const first = made.stage.applySettings(settingsFor(URL_A));
  await tick(() => asked);
  assert.ok(asked);
  return { ...made, body, release: async () => { release(); await first; } };
}

test('a motion load overtaken by a model switch does not bring the outgoing body back', async () => {
  const x = await loadingMotions({ presence: 1, presenceTarget: 1, posedBody: null });
  x.stage.posedBody = x.body; // she is on screen from an earlier motion
  // As loadModel begins a switch: the generation moves at once and the old body starts fading.
  x.stage.loadModel = () => { x.stage.modelGeneration++; x.stage.presenceTarget = 0; return new Promise<void>(() => {}); };
  void x.stage.applySettings(settingsFor(URL_B));
  await x.release();
  assert.equal(x.stage.presenceTarget, 0);
});

test('nor when the same model is loading again (闭眼修整 flipped)', async () => {
  const x = await loadingMotions({ presence: 1, presenceTarget: 1 });
  x.stage.posedBody = x.body;
  x.stage.loadModel = () => { x.stage.modelGeneration++; x.stage.presenceTarget = 0; return new Promise<void>(() => {}); };
  x.stage.reloadModel();
  await x.release();
  assert.equal(x.stage.presenceTarget, 0);
});

test('a settings pass after she is on screen does not refit her camera', async () => {
  const x = await loadingMotions();
  await x.release();
  x.stage.stepPresence(500);
  x.view.setCamera(DEFAULT_CAMERA); // the default numbers, chosen while she is on screen
  await x.stage.applySettings(settingsFor(URL_A));
  assert.equal(x.view.config.distance, DEFAULT_CAMERA.distance);
});
