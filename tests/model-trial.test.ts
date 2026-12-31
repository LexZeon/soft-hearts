// ownmodel-1, -2 and -4 (docs/claude/2026-12-26-read2-models.md): a picked model counts as loaded only when she stands on the stage with it.
// The small window's real applySettings and loadModel, the page's real report, the host's real trial and settings rule, over one queue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ModelTrials } from '../electron/stage/model-trial';
import { MutationQueue } from '../electron/foundation/mutation-queue';
import { withStageModel } from '../electron/settings/stage-model';
import { stagedModelFacts } from '../electron/safety/agent-channel/tools/model-outcome';
import { StageWork } from '../src/stage/stage-work';
import { modelLoadWords, modelSummary } from '../src/stage/model-load-words';
import { loadModel, missingPictures } from '../src/unbound/model-load';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings, AssetRef } from '../shared/foundation/settings';
import { readModelShown, type ModelShown } from '../shared/foundation/model-shown';
import { goodModel, lockedModel, over, settingsFor, swapStage, tick, URL_A, URL_B, URL_C } from './helpers/swap-stage';
import { truthWorld } from './helpers/app-tools-truth';

const asset = (url: string): AssetRef => ({ path: `D:\\models\\${url.slice(-5)}`, name: url.slice(-5), url });
/** The host with A on her stage, its motion picked, and what a kept model did to the cards. */
function host(on: string = URL_A) {
  const queue = new MutationQueue(), kept: string[] = [];
  let settings: AppSettings = { ...structuredClone(DEFAULT_SETTINGS), model: asset(URL_A), motion: asset('http://model.invalid/m.vmd') };
  const trials = new ModelTrials({ now: () => settings.model, queue: change => queue.run(change), keep: async model => { kept.push(model.url); },
    back: async before => { settings = { ...settings, ...before }; }, changed() {} });
  trials.heard({ asked: URL_A, on });
  const pick = (url: string) => queue.run(async () => { const { model, motion, motionLayers } = settings; settings = withStageModel(settings, asset(url)); trials.start(asset(url), { model, motion, motionLayers }); });
  return { trials, pick, kept, settings: () => settings };
}

test('a file that will not load: her own stage says so, the settings go back with the motion, no card follows, and it is not called loaded', async t => {
  const x = swapStage(t, lockedModel), h = host();
  x.stage.options.whileLoading = (work: Promise<unknown>) => new StageWork((_loading, shown) => { if (shown) h.trials.heard(readModelShown(JSON.parse(JSON.stringify(shown)))!); }).during(work, () => x.stage.modelShown(work));
  await h.pick(URL_B);
  assert.equal(h.settings().motion, null, 'the stages load the picked file');
  assert.deepEqual(h.kept, [], 'nothing is decided before she stands there');
  await over(x.stage.applySettings(settingsFor(URL_B)), 'the failed load');
  const outcome = await h.trials.outcome(URL_B);
  assert.deepEqual(outcome, { state: 'failed', name: 'b.vrm', kept: 'a.vrm' });
  assert.deepEqual([h.settings().model!.url, h.settings().motion?.url, h.kept], [URL_A, 'http://model.invalid/m.vmd', []]);
  const words = modelLoadWords(outcome)!;
  assert.match(words, /b\.vrm.*没能载入/); assert.match(words, /a\.vrm/); assert.doesNotMatch(words, /模型已载入/);
});

test('a file that loads: its card follows once she stands there, not before', async t => {
  const x = swapStage(t, goodModel), h = host();
  x.stage.options.whileLoading = (work: Promise<unknown>) => new StageWork((_loading, shown) => { if (shown) h.trials.heard(shown); }).during(work, () => x.stage.modelShown(work));
  await h.pick(URL_B);
  const applied = x.stage.applySettings(settingsFor(URL_B));
  await tick(() => x.stands.length > 0);
  assert.deepEqual(h.kept, [], 'still loading');
  x.stands[0]!(); await x.faded(); await tick(() => !x.stage.body); t.mock.timers.tick(200); await applied;
  assert.deepEqual(await h.trials.outcome(URL_B), { state: 'shown', name: 'b.vrm' });
  assert.deepEqual([h.settings().model!.url, h.kept], [URL_B, [URL_B]]);
  assert.equal(modelLoadWords(await h.trials.outcome(URL_B)), '模型已载入，贴图从原目录读取');
});

test('a stage that let everything go, or whose load was overtaken, says nothing about that load', async t => {
  const x = swapStage(t, lockedModel), work = Promise.resolve();
  x.stage.settings = settingsFor(URL_B); x.stage.pendingModel = work;
  assert.deepEqual(x.stage.modelShown(work), { asked: URL_B, on: URL_A });
  x.stage.pendingModel = Promise.resolve();
  assert.equal(x.stage.modelShown(work), null);
});

test('another file picked while the first still loads: a failure goes back to the one that really stood there', async () => {
  const h = host();
  await h.pick(URL_B); const first = h.trials.outcome(URL_B);
  await h.pick(URL_C);
  assert.deepEqual(await first, { state: 'replaced' });
  h.trials.heard({ asked: URL_C, on: URL_A });
  assert.deepEqual(await h.trials.outcome(URL_C), { state: 'failed', name: 'c.vrm', kept: 'a.vrm' });
  assert.equal(h.settings().model!.url, URL_A);
});

test('the one on the stage picked again is there at once; one not heard of in time is said as still loading', async () => {
  const h = host();
  await h.pick(URL_A); assert.equal((await h.trials.outcome(URL_A)).state, 'shown');
  await h.pick(URL_B); assert.deepEqual(await h.trials.outcome(URL_B, 5), { state: 'waiting', name: 'b.vrm' });
  h.trials.heard({ asked: URL_B, on: URL_B }); await h.trials.outcome(URL_B);
  assert.deepEqual(h.kept, [URL_A, URL_B], 'its card still follows afterwards');
});

test('at the next start: a saved model that cannot be loaded is said on the page and to the user’s Claude, and is nobody’s "local model"', async t => {
  const h = host('');
  assert.deepEqual(h.trials.view(), { state: 'failed', name: 'a.vrm', other: false });
  const nobody: ModelShown = { asked: URL_A, on: '' };
  const page = modelSummary(h.settings().model, nobody);
  assert.match(page.line, /没能载入/); assert.equal(page.nobody, true, 'the empty stage shows its way in');
  assert.deepEqual(modelSummary(h.settings().model, { asked: URL_A, on: URL_A }), { name: 'a.vrm', line: 'a.vrm · 本地模型', nobody: false });
  assert.deepEqual(modelSummary(h.settings().model, null), { name: 'a.vrm', line: 'a.vrm · 本地模型', nobody: false }, 'not known yet: no alarm');
  const folder = mkdtempSync(path.join(os.tmpdir(), 'shn-model-trial-'));
  const w = await truthWorld(folder, 'asr-installed');
  t.after(async () => { await w.host.dispose(); rmSync(folder, { recursive: true, force: true }); });
  w.bridge.modelStage = () => h.trials.view();
  const { model } = (await w.call('get_status')).result;
  assert.equal(model.onStage, false); assert.match(model.note, /现在没有人/);
  assert.deepEqual(stagedModelFacts({ state: 'shown' }), {});
});

test('pictures that could not be read are counted by name, never by folder, and she still comes', async t => {
  const root = path.join(import.meta.dirname, '..', 'assets', 'bundled', 'mmdagent-ex', 'gene'), bytes = readFileSync(path.join(root, readdirSync(root)[0]!, 'model', 'gene.pmx'));
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(bytes)));
  const page = globalThis as { ProgressEvent?: unknown; document?: unknown }, had = { ...page };
  const asked: string[] = [];
  page.ProgressEvent = class { constructor(readonly type: string, init: object) { Object.assign(this, init); } };
  page.document = { createElementNS: () => { const on: Record<string, () => void> = {};
    return { width: 1, height: 1, addEventListener: (type: string, run: () => void) => { on[type] = run; }, removeEventListener() {}, removeAttribute() {},
      set src(url: string) { asked.push(url); setImmediate(() => on.error?.()); } }; } };
  t.after(() => { page.ProgressEvent = had.ProgressEvent; page.document = had.document; });
  const { mesh, textures } = await loadModel('mmd-asset://token/%E5%A5%B9/gene.pmx');
  await textures;
  const own = [...new Set(asked.filter(url => !url.startsWith('data:')))], missing = missingPictures(mesh)!;
  assert.ok(own.length > 0); assert.equal(missing.count, own.length);
  assert.ok(missing.names.length > 0 && missing.names.length <= 3);
  for (const name of missing.names) assert.doesNotMatch(name, /[\\/%:]/u);
  const words = modelLoadWords({ state: 'shown', name: 'gene.pmx', missing })!;
  assert.ok(words.includes(String(own.length)) && words.includes(missing.names[0]!), words);
  assert.ok(modelSummary(asset(URL_A), { asked: URL_A, on: URL_A, missing }).line.includes(missing.names[0]!));
});

test('what a page sends is only taken as names and addresses', () => {
  assert.equal(readModelShown({ asked: 1, on: '' }), null); assert.equal(readModelShown(null), null);
  assert.deepEqual(readModelShown({ asked: URL_A, on: URL_A, missing: { count: 9, names: ['C:\\Users\\me\\tex\\skin.png', 'a/b/%E8%84%B8.png', 3, 'c.png', 'd.png'] } }),
    { asked: URL_A, on: URL_A, missing: { count: 9, names: ['skin.png', '脸.png', 'c.png'] } });
});

test('a new model file for one character, who was switched away from while it loaded: the model is not changed, and nobody says it was', async () => {
  let settings: AppSettings = { ...structuredClone(DEFAULT_SETTINGS), model: asset(URL_B) };
  const trials = new ModelTrials({ now: () => settings.model, queue: change => change(), keep: async () => false,
    back: async before => { settings = { ...settings, ...before }; }, changed() {} });
  trials.start(asset(URL_B), { model: asset(URL_A), motion: null, motionLayers: settings.motionLayers }, 'her');
  trials.heard({ asked: URL_B, on: URL_B });
  await assert.rejects(trials.outcome(URL_B), /换过了，模型没有换/);
  assert.equal(settings.model!.url, URL_A);
});
