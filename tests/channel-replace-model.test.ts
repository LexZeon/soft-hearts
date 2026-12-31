// The channel's load_model with `character`: a new model file for the character who is here now. Without it every new version of her
// model file came with an empty card named after the file, because a model no card knows gets a card of its own (C1 rule 3).
// The real tool, registry, host step and card store; only the stage (settings and syncing) is a stand-in.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CharacterCardStore, planCardForModel, readModelIdentity, replaceCardModel } from '../electron/cards';
import { sameModelReference } from '../shared/cards';
import { MutationQueue } from '../electron/foundation/mutation-queue';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { agentHostActions } from '../electron/safety/agent-channel/host-actions';
import { AgentToolRegistry, type AgentConfirmRequest, type AgentUndoOffer } from '../electron/safety/agent-channel/registry';
import { nodeFileSystem } from '../electron/safety/agent-channel/validate';
import type { AssetRef } from '../shared/foundation/settings';
import type { ModelLoadOutcome } from '../shared/foundation/model-shown';
import { makeWorld } from './helpers/app-tools-world';
import { writePmx } from './helpers/pmx-write';

async function world(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(path.join(tmpdir(), 'sh-replace-model-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const cards = new CharacterCardStore(path.join(directory, 'profile'), 'legacy persona');
  await cards.load({ preinstalledGene: true, freshProfile: true });
  const model = async (folder: string, name: string) => {
    const file = path.join(directory, folder, 'body.pmx');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, writePmx({ name, englishName: name, encoding: 0, positions: [0, 0, 0], skin: [{ deform: 0, bones: [0], weights: [1] }], bones: [{ name: 'センター', parent: -1, position: [0, 0, 0] }], morphs: [] }));
    return file;
  };
  const fake = makeWorld(), asset = (file: string): AssetRef => ({ path: file, url: 'local://x', name: path.basename(file) }) as AssetRef;
  let stageFails = false, outcome: ModelLoadOutcome = { state: 'shown', name: 'body.pmx' };
  // electron/wiring/cards-model-wiring.ts keepLoadedModel, without the fan-out to the other parts.
  const persistModel = async (loaded: AssetRef, forCharacter?: string) => {
    const onStage = async () => { if (stageFails) throw new Error('disk full'); fake.state.settings.model = loaded as never; };
    if (forCharacter !== undefined) { await replaceCardModel(cards, forCharacter, { reference: loaded.path, name: loaded.name }, onStage); return; }
    await onStage();
    const identity = await readModelIdentity(loaded.path, { bundled: false }), decision = await planCardForModel(cards, identity);
    if (decision) await cards.adoptModel(decision, { modelPath: identity.reference, modelName: identity.displayName });
  };
  const retried: (string | undefined)[] = [];
  const host = agentHostActions({ mutations: new MutationQueue(), registerAsset: async (file: string, _guard: unknown, retryUrl?: string) => { retried.push(retryUrl); return asset(file); }, modelNeedingPictures: () => 'local://no-pictures', noteModelSelection() {}, persistModel, sync() {}, modelOutcome: async () => outcome } as never);
  const asked: AgentConfirmRequest[] = [];
  let undo: AgentUndoOffer | undefined, onAsk: () => Promise<void> = async () => {};
  const registry = new AgentToolRegistry(createAppTools({ ...fake.bridge, loadModel: host.loadModel, characters: () => cards.publicState() as never,
    unbindCharacterModel: async (id: string, guard: () => void) => { guard(); await cards.bindModel(id, null); } }, { fs: nodeFileSystem }), {
    enabled: () => true, confirm: async request => { asked.push(request); await onAsk(); return true; }, called: (_summary, offer) => { undo = offer; } });
  // She is here with her first model file.
  const first = await model('v1', 'Aki');
  await persistModel(asset(first));
  return { cards, model, retried, registry, asked, fake, first, undo: () => undo!, failStage: () => { stageFails = true; }, comesTo: (next: ModelLoadOutcome) => { outcome = next; }, onAsk: (fn: () => Promise<void>) => { onAsk = fn; },
    count: () => cards.publicState().cards.length };
}
type Reply = { ok: boolean; result?: any; error?: { message: string } };

test('a new model file for her: the same card goes on with it, no card is added, and 撤回 gives her the old file back', async t => {
  const w = await world(t);
  const her = w.cards.getActive(), count = w.count(), second = await w.model('v2', 'placeholder');
  assert.equal(her.name, 'Aki'); assert.equal(her.modelPath, w.first);
  const reply = await w.registry.call('load_model', { path: second, character: her.id }) as Reply;
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.deepEqual(w.retried, ['local://no-pictures'], 'a model that came without its pictures is loaded anew, as by the pickers');
  assert.equal(w.count(), count, 'no empty card');
  const { modelDigest, modelDigestOf } = w.cards.getActive();
  assert.equal(modelDigestOf, second); assert.notEqual(modelDigest, her.modelDigest, 'the bytes she is known by are the new file\'s');
  assert.deepEqual(w.cards.getActive(), { ...her, modelPath: second, modelName: 'body.pmx', modelDigest, modelDigestOf }, 'only her model changed');
  assert.equal(w.fake.state.settings.model?.path, second);
  assert.deepEqual(w.asked.length, 1);
  assert.match(w.asked[0].title, /给「Aki」换一个模型文件/u, 'the dialog names whose model it replaces');
  await w.undo().run(() => {});
  assert.deepEqual(w.cards.getActive(), her);
  assert.equal(w.fake.state.settings.model?.path, w.first);
  assert.equal(w.count(), count);
});

test('a card that went with no file goes with none again after 撤回, and no card is added for the old model', async t => {
  const w = await world(t);
  const her = w.cards.getActive();
  await w.cards.bindModel(her.id, null);
  const count = w.count(), before = w.cards.getActive();
  assert.equal((await w.registry.call('load_model', { path: await w.model('v2', 'placeholder'), character: her.id }) as Reply).ok, true);
  await w.undo().run(() => {});
  assert.deepEqual(w.cards.getActive(), before);
  assert.equal(w.fake.state.settings.model?.path, w.first);
  assert.equal(w.count(), count);
});

test('without `character` the model still picks its card: someone new gets a card of her own, and the answer says who is here now', async t => {
  const w = await world(t);
  const her = w.cards.getActive(), count = w.count();
  const reply = await w.registry.call('load_model', { path: await w.model('other', 'Rin') }) as Reply;
  assert.equal(w.count(), count + 1);
  assert.equal(w.cards.getActive().name, 'Rin');
  assert.deepEqual(w.cards.publicState().cards.find(card => card.id === her.id)?.modelName, 'body.pmx', 'her own card is left alone');
  assert.deepEqual([reply.result.character.name, reply.result.character.newCard], ['Rin', true]);
  assert.match(reply.result.note, /character/u);
});

test('a file her window could not load is never answered as loaded: it is named, and there is nothing to undo; not heard of yet is said as that', async t => {
  const w = await world(t), second = await w.model('v2', 'broken');
  w.comesTo({ state: 'failed', name: 'body.pmx', kept: 'old.pmx' });
  const broken = await w.registry.call('load_model', { path: second }) as Reply;
  assert.equal(broken.ok, false); assert.match(broken.error!.message, /「body\.pmx」没能载入.*「old\.pmx」/u);
  assert.equal(w.undo(), undefined);
  w.comesTo({ state: 'waiting', name: 'body.pmx' });
  const slow = await w.registry.call('load_model', { path: second }) as Reply;
  assert.equal(slow.result.onStage, false); assert.match(slow.result.note, /还在载入/u);
  w.comesTo({ state: 'shown', name: 'body.pmx', missing: { count: 5, names: ['skin.png'] } });
  const bare = await w.registry.call('load_model', { path: await w.model('v3', 'bare') }) as Reply;
  assert.equal(bare.ok, true); assert.equal(bare.result.missingPictures.count, 5); assert.match(bare.result.note, /5 张贴图没读到（skin\.png 等）/u);
});

test('only the character who is here now, before the dialog and after it', async t => {
  const w = await world(t);
  const her = w.cards.getActive(), second = await w.model('v2', 'placeholder');
  const other = w.cards.publicState().cards.find(card => card.id !== her.id)!;
  const early = await w.registry.call('load_model', { path: second, character: other.id }) as Reply;
  assert.equal(early.ok, false); assert.equal(w.asked.length, 0, 'refused before anything is asked');
  w.onAsk(async () => { await w.cards.activate(other.id); });
  const late = await w.registry.call('load_model', { path: second, character: her.id }) as Reply;
  assert.equal(late.ok, false);
  assert.equal(w.fake.state.settings.model?.path, w.first, 'the stage keeps its model');
  assert.equal(w.cards.modelCards().find(card => card.id === her.id)?.modelPath, w.first, 'and so does her card');
  // The same check in the host step, for a switch that waited in the queue after the tool's own.
  let put = 0;
  await assert.rejects(replaceCardModel(w.cards, her.id, { reference: second, name: 'body.pmx' }, async () => { put++; }), /换过了/u);
  assert.equal(put, 0);
  assert.equal(w.cards.modelCards().find(card => card.id === her.id)?.modelPath, w.first, 'her card was not written at all: what it would be put back to is the other one\'s file');
});

test('a card that cannot take the file refuses before the stage changes; a stage that cannot take it leaves her old link', async t => {
  const w = await world(t);
  const her = w.cards.getActive(), second = await w.model('v2', 'placeholder');
  const gene = (await w.cards.presetGeneId())!;
  await w.cards.activate(gene);
  const refused = await w.registry.call('load_model', { path: second, character: gene }) as Reply;
  assert.equal(refused.ok, false);
  assert.equal(w.fake.state.settings.model?.path, w.first, 'the preinstalled Gene keeps to her own model, and the stage to its');
  assert.ok(!sameModelReference(w.cards.getActive().modelPath, second));
  await w.cards.activate(her.id);
  w.failStage();
  assert.equal((await w.registry.call('load_model', { path: second, character: her.id }) as Reply).ok, false);
  assert.deepEqual(w.cards.getActive(), her);
});

test('someone else came while the card was still waiting to be written: the stage keeps its model, and the card its old link', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'sh-replace-race-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let hold: Promise<void> | null = null, entered = () => {};
  const cards = new CharacterCardStore(directory, 'legacy persona', async (file, text) => { if (hold) { const wait = hold; hold = null; entered(); await wait; } await writeFile(file, text); });
  await cards.load({ preinstalledGene: true, freshProfile: true });
  const ids: string[] = [];
  for (const name of ['阿澄', '小桃']) ids.push((await cards.save({ name } as never)).cards.find(card => card.name === name)!.id);
  const old = path.join(directory, 'old.pmx');
  await cards.bindModel(ids[0], old, 'old.pmx'); await cards.activate(ids[0]);
  let go = () => {}; hold = new Promise<void>(resolve => { go = resolve; });
  const writing = new Promise<void>(resolve => { entered = resolve; });
  const switching = cards.activate(ids[1]); await writing;
  let put = 0;
  const replacing = replaceCardModel(cards, ids[0], { reference: path.join(directory, 'new.pmx'), name: 'new.pmx' }, async () => { put++; });
  const refused = assert.rejects(replacing, /换过了/u);
  go(); await switching; await refused;
  assert.deepEqual([cards.getActive().id, put], [ids[1], 0]);
  await cards.activate(ids[0]);
  const hers = cards.getActive();
  assert.deepEqual([hers.modelPath, hers.modelName], [old, 'old.pmx']);
});
