import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { DEFAULT_CAMERA, WindowView } from '../src/unbound/window-mode/window-view';
import { WindowBodyFit, WindowLoadFraming } from '../src/unbound/window-mode/window-load-framing';
import { announceLoadFraming, followLoadFraming, type LoadFraming, type LoadFramingNote } from '../src/stage/load-framing';
import { until } from './helpers/until';

// No renderer or model. Keep the actual settings/clip wait, reveal, opacity and camera methods.
async function setup(auto = true) {
  let release!: (v: null) => void, requests = 0, saves = 0, clips = 0;
  const savedCameras: unknown[] = [];
  const unseen: (boolean | undefined)[] = [];
  const pending = new Promise<null>(resolve => { release = resolve; });
  const options = { frameUnframed: auto, onCameraChange: (camera: unknown) => { saves++; savedCameras.push(camera); } };
  const view = new WindowView({ clientWidth: 480, clientHeight: 720 } as HTMLElement, options, { cameraSet() {} });
  view.resize(480, 720);
  view.bounds = { height: 21, width: 12, baseY: 0, centerX: 0 };
  view.setCamera(DEFAULT_CAMERA);
  const settings = { camera: { ...DEFAULT_CAMERA }, model: { url: 'A' }, pet: { followMouse: true }, // no-pet-ok: settings key
    motionLayers: { pose: null, gesture: null, expression: null } };
  const errors: string[] = [];
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: { ...options, onError: (s: string) => errors.push(s) }, view, settingsGeneration: 0, modelGeneration: 1,
    modelUrl: 'A', motionKey: '', pendingModel: Promise.resolve(), tools: {}, cameraEdit: { interacting: false },
    presence: 0, presenceTarget: 0, loadFraming: new WindowLoadFraming(), bodyFit: new WindowBodyFit(), renderer: { domElement: { style: {} } }, lively: { headRhythm: { set() {} } },
    body: { figure: { mesh: {}, setBreath() {}, setClips(_clips: unknown, _legacy: boolean, how?: { unseen?: boolean }) { clips++; unseen.push(how?.unseen); } } },
    face: { setBlocks() {} }, motions: { gatesChanged() {} },
    host: { getRestStand() { requests++; return pending; } },
  });
  const generation = stage.modelGeneration;
  const fallback = () => { if (!stage.disposed && generation === stage.modelGeneration) stage.reveal(); };
  const apply = stage.applySettings(settings);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
  const finish = async () => { release(null); await apply; assert.deepEqual(errors, []); };
  const sample = () => {
    view.camera.updateMatrixWorld();
    const p = new Vector3(5, 9, 0).project(view.camera);
    return [stage.presence, view.config.distance, view.config.targetY, (1 + p.x) * 240, (1 - p.y) * 360, saves, clips, requests];
  };
  return { stage, view, settings, fallback, finish, sample, unseen, savedCameras };
}

async function track(scene: string) {
  const { stage, settings, fallback, finish, sample } = await setup();
  const rows = [sample()];
  for (let t = 20; t <= 3900; t += 20) {
    if (scene === 'repeat' && t === 80) await stage.applySettings(settings);
    if (t === 3000) fallback();
    if (t === ({ normal: 120, repeat: 380, fallback: 3680 } as Record<string, number>)[scene]) await finish();
    stage.stepPresence(20);
    rows.push(sample());
  }
  return rows;
}

test('late completion leaves the already visible framing unchanged', async () => {
  const rows = await track('fallback');
  assert.equal(rows[149][0], 0);
  assert.ok(rows[150][0] > 0 && rows[150][0] < 1);
  assert.equal(rows[170][0], 1);
  assert.deepEqual(rows[183].slice(1, 5), rows[184].slice(1, 5));
  assert.equal(rows[150][5], 1);
  assert.equal(rows[184][5], 1);
});
test('normal and same-key reentry preserve the complete sequence and single request', async () => {
  for (const scene of ['normal', 'repeat']) {
    const rows = await track(scene);
    assert.equal(rows.findIndex(r => r[0] > 0), scene === 'normal' ? 6 : 19); // she shows with her motions, never before
    assert.deepEqual(rows[195].slice(5), [1, 1, 1]);
  }
});
test('manual framing, interaction and disabled auto framing win', async () => {
  for (const kind of ['manual', 'editing', 'no-auto']) {
    const x = await setup(kind !== 'no-auto');
    if (kind === 'manual') x.view.setCamera({ ...DEFAULT_CAMERA, yaw: .3, distance: 40 });
    if (kind === 'editing') x.stage.cameraEdit.interacting = true;
    const before = x.view.config;
    x.fallback(); await x.finish();
    assert.deepEqual(x.view.config, before);
    assert.equal(x.sample()[5], 0);
    assert.equal(x.stage.presenceTarget, 1);
  }
});
test('a much smaller body with no framing notice is still on screen at reveal, without overriding an edit', async () => {
  for (const kind of ['automatic', 'editing', 'no-auto', 'on-screen']) {
    const x = await setup(kind !== 'no-auto');
    x.view.setCamera(previewFraming()); // portrait of a model 21 units tall
    x.view.bounds = { height: 1.6, width: .9, centerX: 0, baseY: 0 };
    const headY = () => { x.view.camera.updateMatrixWorld(); return new Vector3(0, 1.6, 0).project(x.view.camera).y; };
    const before = x.view.config;
    assert.ok(headY() < -1);
    if (kind === 'editing') x.stage.cameraEdit.interacting = true;
    if (kind === 'on-screen') { x.stage.presence = x.stage.presenceTarget = 1; x.stage.frameIfUnframed(); }
    x.fallback();
    const y = headY();
    await x.finish();
    if (kind === 'automatic') {
      assert.ok(Math.abs(y) < 1, 'the small model was below the frame on reveal');
      assert.ok(Math.abs(headY()) < 1);
      assert.equal(x.savedCameras.length, 0, 'shown whole, and the user’s own framing stays what is saved');
      x.stage.presence = 1; // she is there
      const shown = x.view.config;
      const settings = { ...x.settings, camera: before };
      await x.stage.applySettings(settings); // any other setting saved: it brings the saved camera along
      assert.deepEqual(x.view.config, shown, 'she does not leave the picture again');
      assert.deepEqual(x.stage.getFramingView().camera, before, 'the host checks a framing command against the saved camera');
      await x.stage.applySettings({ ...settings, camera: { ...before, distance: before.distance + 5 } });
      assert.equal(x.view.config.distance, before.distance + 5, 'a camera the user sets counts');
      assert.equal(x.stage.getFramingView().camera.distance, before.distance + 5);
    } else {
      assert.deepEqual(x.view.config, before);
      assert.equal(x.savedCameras.length, 0);
    }
  }
});

test('a changed camera after timeout survives a late reply', async () => {
  const x = await setup();
  x.fallback();
  x.view.setCamera({ ...DEFAULT_CAMERA, distance: 41 });
  await x.finish();
  assert.equal(x.view.config.distance, 41);
});
test('replaced body ignores old timeout and pending clips', async () => {
  const x = await setup();
  x.stage.modelGeneration++;
  x.stage.body = {};
  x.fallback(); await x.finish();
  assert.equal(x.stage.presenceTarget, 0);
  assert.deepEqual(x.sample().slice(5, 7), [0, 0]);
});
test('fallback does not refit an already revealed body', async () => {
  const x = await setup();
  await x.finish();
  x.view.setCamera(DEFAULT_CAMERA);
  x.fallback();
  assert.equal(x.view.config.distance, 30);
  assert.equal(x.sample()[5], 1);
});
// 2026-12-22 (docs/claude/2026-12-22-first-frame-pose.md): a setting saved in the moment between "model ready" and "her motions are in" showed
// her in the model's unposed rest shape (arms out), and the stand then eased in where you could see it.
test('a settings pass that arrives while her motions are loading does not show her: she fades in with them', async () => {
  const x = await setup();
  await x.stage.applySettings(x.settings);
  x.stage.stepPresence(100);
  assert.deepEqual([x.stage.presenceTarget, x.stage.presence], [0, 0], 'not shown before her motions');
  await x.finish();
  assert.deepEqual(x.unseen, [true], 'her motions landed while she was still unseen: no bridge from the rest shape');
  assert.equal(x.stage.presenceTarget, 1);
  x.stage.stepPresence(20);
  assert.ok(x.stage.presence > 0);
});
test('motions that fail to load still let her show', async () => {
  const x = await setup();
  x.stage.body.figure.setClips = () => { throw new Error('bad motion'); };
  await x.stage.applySettings(x.settings);
  assert.equal(x.stage.presenceTarget, 0);
  await assert.rejects(x.finish()); // finish() insists on no error; the pass itself has ended
  assert.equal(x.stage.presenceTarget, 1);
});
// The body she was shown with is let go with the model (a model switch, the control window's preview pausing while hidden): a kept
// reference would hold the whole model (meshes, textures) in memory with nothing showing it.
test('letting the model go keeps no hold on the body her motions landed on', async () => {
  const x = await setup();
  await x.finish();
  const body = x.stage.body as { dispose?: () => void };
  let disposed = 0;
  body.dispose = () => { disposed++; };
  // Stands in for every part clearModel tells: any member, any depth, any call.
  const part: unknown = new Proxy(function () {}, { get: (_, key) => key === 'style' ? {} : part, apply: () => part });
  const parts = ['hairPinch', 'games', 'physics', 'pull', 'motions', 'face', 'ownLife', 'reactions', 'blush', 'lively', 'mouthLog', 'idleHold', 'lidFollow', 'tools'];
  Object.assign(x.stage, Object.fromEntries(parts.map(name => [name, part])));
  x.stage.clearModel();
  assert.equal(disposed, 1);
  assert.deepEqual(Object.keys(x.stage).filter(key => (x.stage as Record<string, unknown>)[key] === body), []);
});

// 2026-12-22 (docs/claude/2026-12-22-load-framing-jump.md): a model picked with 「载入」 faded in with the camera of the model before, and
// the control window's framing landed a moment later: she jumped larger while you watched.
/** The camera the control window's preview will save for the loaded model: its own shape, no toolbar. */
function previewFraming() {
  const view = new WindowView({ clientWidth: 1100, clientHeight: 800 } as HTMLElement, {}, { cameraSet() {} });
  view.resize(1100, 800);
  view.bounds = { height: 21, width: 12, baseY: 0, centerX: 0 };
  return view.frame('portrait', DEFAULT_CAMERA.fov);
}
/** What her window receives, over the real channel between the two windows. */
async function told(url: string, from = { ...DEFAULT_CAMERA }): Promise<LoadFraming> {
  let stop = () => {};
  const note = new Promise<LoadFraming>(resolve => { stop = followLoadFraming(value => resolve(value as LoadFraming)); });
  announceLoadFraming(url, { clientWidth: 1100, clientHeight: 800 }, from);
  try { return await note; } finally { stop(); }
}

test('a model picked with 「载入」 has, on her first visible frame, the framing the control window then saves', async () => {
  for (const camera of [{ ...DEFAULT_CAMERA }, { ...DEFAULT_CAMERA, distance: 47, targetY: 12 }]) { // never framed; framed for the model before
    const x = await setup();
    x.settings.camera = camera; x.view.setCamera(camera);
    x.stage.expectFraming(await told('A', camera));
    await x.finish();
    x.stage.stepPresence(20);
    assert.ok(x.stage.presence > 0 && x.stage.presence < 1);
    assert.deepEqual(x.view.config, previewFraming(), 'the same numbers, whatever the shape of her window');
    assert.equal(x.sample()[5], 0, 'not saved: the control window decides and saves');
  }
});
test('the toolbar of a small window does not move the framing taken for 「载入」', () => {
  const view = new WindowView({ clientWidth: 300, clientHeight: 420 } as HTMLElement, { framingTop: () => 140 }, { cameraSet() {} });
  view.resize(300, 420);
  view.bounds = { height: 21, width: 12, baseY: 0, centerX: 0 };
  view.setCamera(DEFAULT_CAMERA);
  const loading = new WindowLoadFraming();
  loading.expect({ url: 'A', aspect: 1100 / 800, from: { ...DEFAULT_CAMERA } }, view, '');
  assert.equal(loading.take(view, 'A'), true);
  assert.deepEqual(view.config, previewFraming());
});
test('the framing taken for 「载入」 leaves alone a camera set since, another model, and a model already on screen', async () => {
  const set = await setup();
  set.stage.expectFraming(await told('A'));
  set.view.setCamera({ ...DEFAULT_CAMERA, yaw: .3, distance: 40 });
  await set.finish();
  assert.equal(set.view.config.distance, 40);

  const other = await setup();
  other.stage.expectFraming(await told('B'));
  await other.finish();
  assert.notDeepEqual(other.view.config, previewFraming());

  const shown = await setup();
  await shown.finish();
  shown.stage.stepPresence(500);
  const before = shown.view.config;
  shown.stage.expectFraming(await told('A', before));
  await shown.stage.applySettings({ ...shown.settings, camera: before });
  assert.deepEqual(shown.view.config, before);
});

// The control window frames only when its own preview has loaded, with the shape that preview has then, and saves 240 ms later. A window
// that saved what it took ahead could land after that and overwrite it (seen in the real app with the control window resized meanwhile).
test('the framing taken for 「载入」 gives way to the control window\'s camera, and an older settings pass does not undo it', async () => {
  const x = await setup();
  const from = { ...DEFAULT_CAMERA, distance: 47, targetY: 12 }; // framed for the model before
  x.settings.camera = from; x.view.setCamera(from);
  x.stage.expectFraming(await told('A', from));
  await x.finish();
  const taken = x.view.config;
  assert.deepEqual(taken, previewFraming());
  await x.stage.applySettings({ ...x.settings }); // any other setting saved meanwhile: still the camera from before the pick
  assert.deepEqual(x.view.config, taken);
  const landed = { ...taken, distance: taken.distance + 20 };
  await x.stage.applySettings({ ...x.settings, camera: landed });
  assert.equal(x.view.config.distance, landed.distance);
  await x.stage.applySettings({ ...x.settings }); // and from here on a camera is just a camera
  assert.equal(x.view.config.distance, from.distance);
  assert.equal(x.savedCameras.some(camera => (camera as { distance: number }).distance === taken.distance), false);
});
/** The control window: a pick whose preview framed nothing (closed or minimized while it loaded). */
async function declined(url: string): Promise<LoadFramingNote[]> {
  const notes: LoadFramingNote[] = [];
  const stop = followLoadFraming(note => { notes.push(note); });
  announceLoadFraming(url, { clientWidth: 1100, clientHeight: 800 }, { ...DEFAULT_CAMERA })(null);
  await until(() => notes.length >= 2);
  stop();
  assert.equal(notes.length, 2, 'the pick, then that nothing was framed');
  return notes;
}
test('when the preview frames nothing, the framing taken for 「载入」 is saved, before or after she takes it', async () => {
  for (const when of ['before', 'after']) {
    const x = await setup();
    const [pick, none] = await declined('A');
    x.stage.expectFraming(pick);
    if (when === 'before') x.stage.expectFraming(none);
    await x.finish();
    if (when === 'after') x.stage.expectFraming(none);
    assert.deepEqual(x.savedCameras, [previewFraming()], when);
  }
});
test('only the latest pick can say its preview framed nothing, and a framing that landed says nothing', async () => {
  const notes: LoadFramingNote[] = [];
  const stop = followLoadFraming(note => { notes.push(note); });
  const preview = { clientWidth: 1100, clientHeight: 800 };
  const first = announceLoadFraming('A', preview, { ...DEFAULT_CAMERA });
  const second = announceLoadFraming('A', preview, { ...DEFAULT_CAMERA });
  first(null); // superseded: its own frame() found no body
  second({ ...DEFAULT_CAMERA });
  await until(() => notes.length >= 2);
  assert.ok(notes.length >= 2);
  await new Promise(resolve => setTimeout(resolve, 50));
  stop();
  assert.equal(notes.filter(note => 'notFramed' in note).length, 0);
});
test('the same model picked again while it is on screen leaves nothing to take later', async () => {
  const x = await setup();
  await x.finish();
  x.stage.stepPresence(500);
  const [pick, none] = await declined('A');
  x.stage.expectFraming(pick);
  x.stage.expectFraming(none);
  x.stage.presence = x.stage.presenceTarget = 0; // loaded again later (a card change and back)
  const before = x.view.config, saved = x.savedCameras.length;
  await x.stage.applySettings({ ...x.settings, camera: before });
  assert.deepEqual(x.view.config, before);
  assert.equal(x.savedCameras.length, saved);
});

test('back to the large body after a small one: the user\'s own portrait again; 「全身」 asked for on the small one is saved', async () => {
  const large = { height: 21, width: 12, baseY: 0, centerX: 0 }, small = { height: 1.6, width: .9, baseY: 0, centerX: 0 };
  for (const asked of [false, true]) {
    const x = await setup();
    const portrait = previewFraming();
    x.view.setCamera(portrait); x.view.bounds = small;
    const settings = { ...x.settings, camera: x.view.config };
    x.fallback(); await x.finish();
    if (asked) {
      x.stage.frame('full');
      assert.equal(x.savedCameras.length, 1);
      assert.deepEqual(x.stage.getFramingView().camera, x.view.config, 'the answer to the command carries the new framing');
      settings.camera = x.savedCameras[0] as typeof settings.camera;
    }
    // The next body, as window-stage-model.ts brings it: the settings' camera, her bounds, then the reveal.
    x.stage.settings = { ...settings, model: { url: 'B' } }; x.stage.modelUrl = 'B';
    x.stage.presence = x.stage.presenceTarget = 0;
    x.stage.takeCamera(false); x.view.bounds = large; x.stage.reveal();
    assert.deepEqual(x.view.config, settings.camera);
    assert.equal(x.savedCameras.length, asked ? 1 : 0);
  }
});
