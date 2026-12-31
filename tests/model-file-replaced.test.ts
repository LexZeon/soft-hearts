// c638-4 and c638-6 (docs/claude/2026-12-24-audit-c637-638-settings.md): a file replaced in place gets a new address, so everything keyed by
// the address loads it again; picking the model that is on the stage already keeps the motion and layers picked for it.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { AssetRegistry } from '../electron/foundation/assets';
import * as stage from '../electron/settings/stage-model';
import { withStageModel } from '../electron/settings/stage-model';
import { mergeSettings } from '../src/settings/settings-merge';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings, AssetRef } from '../shared/foundation/settings';
import { wiringFunction, wiringRegistration } from './helpers/wiring-source';
import { ModelTrials } from '../electron/stage/model-trial';

async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-model-replaced-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const host = (asset: AssetRef) => new URL(asset.url).hostname;

test('a file replaced in place gets a new address; the same file, and a file beside it, keep theirs', async t => {
  const directory = await folder(t), model = path.join(directory, 'model.pmx'), motion = path.join(directory, 'one.vmd');
  await writeFile(model, 'first bytes'); await writeFile(motion, 'a motion');
  const registry = new AssetRegistry(), first = await registry.register(model);
  assert.equal((await registry.register(model)).url, first.url, 'the same bytes: nothing loads again');
  assert.equal(host(await registry.register(motion)), host(first), 'one folder, one token');
  await writeFile(model, 'other bytes, longer');
  const second = await registry.register(model);
  assert.notEqual(second.url, first.url);
  assert.match(host(second), /^[a-f0-9]{32}$/u); assert.equal(new URL(second.url).search, '');
  assert.equal((await registry.register(model)).url, second.url);
  assert.equal(host(await registry.register(motion)), host(first), 'only the replaced file moved');
  for (const ref of [first, second]) assert.equal(await registry.resolve(ref.url), second.path, 'an address given out before still opens');
  assert.equal(await registry.resolve(`mmd-asset://${host(second)}/one.vmd`), (await registry.register(motion)).path, 'what lies beside it opens with the new one too');
});

test('the same size with another time counts as replaced; a file put back is new again', async t => {
  const file = path.join(await folder(t), 'model.pmx'), registry = new AssetRegistry();
  await writeFile(file, 'aaaa'); const first = await registry.register(file), then = (await stat(file)).mtime;
  await writeFile(file, 'bbbb'); await utimes(file, new Date(2027, 0, 1), new Date(2027, 0, 1));
  const second = await registry.register(file);
  await writeFile(file, 'aaaa'); await utimes(file, then, then);
  const third = await registry.register(file);
  assert.equal(new Set([first.url, second.url, third.url]).size, 3);
});

test('a guard that refuses grants nothing, and clear() takes every address back', async t => {
  const file = path.join(await folder(t), 'model.pmx'), registry = new AssetRegistry();
  await writeFile(file, 'one');
  await assert.rejects(registry.register(file, () => { throw new Error('closed'); }), /closed/);
  const first = await registry.register(file);
  await writeFile(file, 'two, longer'); const second = await registry.register(file);
  registry.clear();
  for (const ref of [first, second]) await assert.rejects(registry.resolve(ref.url), /未授权/u);
  assert.notEqual(host(await registry.register(file)), host(second), 'a cleared token is not used again');
});

const asset = (name: string, url = name): AssetRef => ({ path: `D:\\homes\\one\\${name}`, name, url });
test('a moved model restores only its own previous motion and layers without replacing newer choices', () => {
  const moves = new stage.MovedMotions(), before = staged(), next = asset('renamed.pmx');
  const from = before.model!.path, current = withStageModel(before, next);
  moves.remember('alice', before);
  assert.equal(moves.restore(current, 'other', from, next.path), current);
  assert.equal(moves.restore(current, 'alice', 'wrong', next.path), current);
  assert.equal(moves.restore(current, 'alice', from, 'wrong'), current);
  const edited = { ...current, motion: asset('later.vmd') };
  assert.equal(moves.restore(edited, 'alice', from, next.path), edited);
  const layered = { ...current, motionLayers: before.motionLayers };
  assert.equal(moves.restore(layered, 'alice', from, next.path), layered);
  assert.deepEqual(moves.restore(current, 'alice', from, next.path), { ...before, model: next });
  moves.remember('alice', { ...before, motion: null, motionLayers: undefined });
  assert.equal(moves.restore(current, 'alice', from, next.path), current);
});

const staged = (): AppSettings => ({ ...structuredClone(DEFAULT_SETTINGS), model: asset('a.pmx'), motion: asset('stand.vmd'), motionLayers: { gesture: asset('talk.vmd'), expression: null } });

test('the model on the stage picked again keeps the motion and the layers and takes the new address; another model drops them', () => {
  const settings = staged(), again = withStageModel(settings, asset('a.pmx', 'fresh'));
  assert.deepEqual([again.model!.url, again.motion, again.motionLayers], ['fresh', settings.motion, settings.motionLayers]);
  const other = withStageModel(settings, asset('b.pmx'));
  assert.deepEqual([other.model!.name, other.motion, other.motionLayers], ['b.pmx', null, undefined]);
});

const js = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

test('repick after a missing picture waits for fresh stage feedback and keeps the same motion', async t => {
  const dir = await folder(t), pmx = path.join(dir, 'a.pmx'), sibling = path.join(dir, 'b.pmx');
  await writeFile(pmx, 'model'); await writeFile(sibling, 'different model');
  const assets = new AssetRegistry(), first = await assets.register(pmx), other = await assets.register(sibling);
  let current = { ...staged(), model: first };
  const before = current, handlers: Record<string, (kind: string) => Promise<AssetRef>> = {};
  const trials = new ModelTrials({
    now: () => current.model, queue: change => change(), keep: async () => {}, back: async () => {}, changed() {},
  });
  const pick = async (asset: AssetRef) => {
    const was = current;
    current = { ...withStageModel(was, asset), model: asset };
    trials.start(asset, was);
  };
  const box = {
    path, assets, controls: {}, handlers, motionSelectionGeneration: 0, isModelFileExtension: () => true,
    MODEL_DIALOG_EXTENSIONS: ['pmx'], t: (line: string) => line, putModelOnStage: pick,
    dialog: { showOpenDialog: async () => ({ filePaths: [pmx] }) },
    mutate: (run: () => unknown) => run(), sync() {}, modelNeedingPictures: () => trials.pictureRetryUrl(),
  };
  runInNewContext(js(`const host = (name, run) => { handlers[name] = run; };\n${wiringRegistration('selectAsset')}`), box);
  trials.heard({ asked: first.url, on: first.url, missing: { count: 1, names: ['skin.png'] } });
  await writeFile(path.join(dir, 'skin.png'), 'now present');
  const fresh = await handlers.selectAsset!('model');
  assert.equal((await trials.outcome(fresh.url, 5)).state, 'waiting', 'the old missing report is stale');
  assert.notEqual(fresh.url, first.url);
  assert.equal((await assets.register(sibling, undefined, first.url)).url, other.url);
  assert.equal(await assets.resolve(first.url), first.path);
  assert.deepEqual([current.motion, current.motionLayers], [before.motion, before.motionLayers]);
  trials.heard({ asked: first.url, on: first.url, missing: { count: 1, names: ['skin.png'] } });
  assert.equal((await trials.outcome(fresh.url, 5)).state, 'waiting');
  trials.heard({ asked: fresh.url, on: fresh.url });
  assert.deepEqual(await trials.outcome(fresh.url), { state: 'shown', name: 'a.pmx' });
  assert.equal((await handlers.selectAsset!('model')).url, fresh.url, 'clean load keeps its URL');
  assert.equal((await trials.outcome(fresh.url, 5)).state, 'shown');
  trials.heard({ asked: other.url, on: fresh.url, missing: { count: 1, names: ['old.png'] } });
  assert.equal(trials.pictureRetryUrl(), undefined, 'a different failed file cannot mark the one that stayed');
});

for (const [name, picked, kept] of [['the same model', 'a.pmx', true], ['another model', 'b.pmx', false]] as const)
  test(`the actual model picker and the channel's load: ${name} ${kept ? 'keeps' : 'drops'} the motion`, async () => {
    const make = () => { const store = { current: staged(), update: async (change: (value: AppSettings) => AppSettings) => { store.current = change(store.current); }, persist: async (next: AppSettings) => { store.current = next; } }; return store; };
    let store = make(), tried = 0;
    const needs = { voiceHost: {}, get store() { return store; }, activeCard: () => 'her' };
    const box: Record<string, unknown> = { path, modelNeedingPictures: () => undefined, withStageModel, needs, controls: {}, t: (text: string) => text, MODEL_DIALOG_EXTENSIONS: ['pmx'], isModelFileExtension: () => true,
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }) }, assets: { register: async () => asset(picked, 'fresh') }, motionSelectionGeneration: 0,
      mutate: (run: () => unknown) => run(), whileSheChanges: (_host: unknown, run: () => unknown) => run(), startTrial: () => { tried++; }, modelLoadOutcome: async () => ({}), sync() {}, isMotionLayer: () => false,
      withMotionLayer: () => { throw new Error('not here'); }, handlers: {} as Record<string, (...args: unknown[]) => Promise<unknown>> };
    Object.defineProperty(box, 'store', { get: () => store });
    runInNewContext(js(`const host = (name, run) => { handlers[name] = run; };\n${wiringRegistration('selectAsset')}\n${wiringFunction('putModelOnStage')}\nhandlers.keep = putModelOnStage;`), box);
    const handlers = box.handlers as Record<string, (...args: unknown[]) => Promise<unknown>>;
    for (const run of [() => handlers.selectAsset!('model'), () => handlers.keep!(asset(picked, 'fresh'))]) {
      store = make(); await run();
      assert.deepEqual([store.current.model!.url, store.current.motion?.name ?? null, store.current.motionLayers?.gesture?.name ?? null], ['fresh', kept ? 'stand.vmd' : null, kept ? 'talk.vmd' : null]);
    }
    assert.equal(tried, 2, 'both only try it: the card waits for her window (tests/model-trial.test.ts)');
  });

// The window that picked the file must not make that choice again for the host: a draft with the motion taken out is read as the user's own
// clearing, and the next save of anything would clear it (c638-7).
test('the page\'s own picker takes what the host settled on: the next save clears nothing', async () => {
  const text = readFileSync(new URL('../src/wiring/settings-wiring.ts', import.meta.url), 'utf8'), ast = ts.createSourceFile('w.ts', text, ts.ScriptTarget.ES2022, true);
  let picker: ts.VariableStatement | undefined;
  const visit = (node: ts.Node) => { if (ts.isVariableStatement(node) && node.declarationList.declarations[0]!.name.getText(ast) === 'importModel') picker = node; ts.forEachChild(node, visit); };
  visit(ast); assert.ok(picker);
  for (const [name, kept] of [['a.pmx', 'stand.vmd'], ['b.pmx', null]] as const) {
    const heard = staged(), host = withStageModel(heard, asset(name, 'fresh')), nothing = () => {};
    const box: Record<string, any> = { structuredClone, settings: structuredClone(heard), hostSettings: heard, mergeSettings, motionPreview: null, announceLoadFraming: () => nothing, $: () => null,
      stage: { applySettings: async () => {}, frame: nothing }, shownHere: null, modelLoadWords: () => null, updateSummary: nothing, projectPetVisibility: nothing, LOADED_MODEL_PRESET: 'full', uiText: (line: string) => line, // no-pet-ok: an existing function name
      notify: nothing, window: { desktop: { selectAsset: async () => host.model, modelLoadOutcome: async () => ({ state: 'shown', name }), getSettings: async () => structuredClone(host) } } };
    await runInNewContext(`${js(picker.getText(ast))}\nimportModel()`, box);
    assert.deepEqual([box.settings.model.url, box.settings.motion?.name ?? null], ['fresh', kept], name);
    assert.deepEqual([box.hostSettings.motion?.name ?? null, box.settings.motionLayers?.gesture?.name ?? null], [kept, kept && 'talk.vmd'], name);
  }
});

test('a tuning made for the bytes that were there never stays on for the ones that replaced them', async () => {
  const store = { current: staged() }, tunings = new Map<string, unknown>([['key-of-first', { mark: 'first' }]]);
  let key = 'key-of-first';
  const box: Record<string, any> = { needs: { store }, cached: null, modelPhysicsSettings: { current: { hair: { enabled: true } } }, deformSettings: null, touchSoftFor: () => null,
    physicsTuning: { get: (of: string) => tunings.get(of) ?? null }, blushCalibrations: { keyForModel: async () => key }, out: {} };
  runInNewContext(js(`${['currentKey', 'physicsWithTuning', 'physicsForWindows'].map(name => wiringFunction(name)).join('\n')}\nout.read = physicsWithTuning; out.now = physicsForWindows;`), box);
  await box.out.read({}); assert.deepEqual(box.out.now().tuning, { mark: 'first' });
  store.current = { ...store.current, model: asset('a.pmx', 'fresh') }; key = 'key-of-second';
  assert.equal(box.out.now().tuning, undefined, 'the other bytes start without it');
  await box.out.read({}); assert.equal(box.out.now().tuning, undefined);
});
