// L-02 follow-up (docs/claude/2026-11-27-l04-save-settings.md): after an unreadable settings.json was set aside, the app ran on the
// defaults, and the defaults have no stage model: she was gone from the desktop while the character page still said Gene was with you.
// Her active card and the model it goes with live outside settings.json, so the start brings that model back by the character switch's
// own lookup (activeCardModel: the preinstalled Gene through BundledAssets.getDefaultAssets, the first start's model; a user's own model
// through the asset registry). What cannot be restored stays at the defaults. The unreadable file is never overwritten; while it is kept
// in place (saves refused this run) her model is held for this run only and nothing is written.
// Real SettingsStore, real CharacterCardStore, the real bundled Gene of this repository, a temporary profile folder, made-up settings.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { defaultCharacterMoodTemplate } from '../shared/cards/character-cards';
import { AssetRegistry } from '../electron/foundation/assets';
import { BundledAssets } from '../electron/actions/bundled-assets';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { activeCardModel } from '../electron/cards';
import { SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { restoreModelAfterUnreadable, unreadableSettingsNotice, UNREADABLE_SETTINGS_SAVE_REFUSED } from '../electron/settings/unreadable-settings';
import { writePmx } from './helpers/pmx-write';

const BUNDLED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'bundled');
const PREFIX = 'soft-l02f-model-';
async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(await realpath(os.tmpdir()), PREFIX)); // macOS: /var is a symlink to /private/var
  t.after(async () => { assert.ok(path.basename(directory).startsWith(PREFIX)); await rm(directory, { recursive: true, force: true }); });
  return directory;
}
const secrets: SecretStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(`encrypted:${value}`),
  decryptString: bytes => bytes.toString().slice('encrypted:'.length),
};
const tinyModel = (name: string) => writePmx({ name, englishName: name, encoding: 0,
  positions: [0, 0, 0], skin: [{ deform: 0, bones: [0], weights: [1] }], bones: [{ name: 'センター', parent: -1, position: [0, 0, 0] }], morphs: [] });

/** One start of the app, as the ready chain makes it: one asset registry for the settings, the bundled assets and the cards' models. */
async function start(directory: string, first = false) {
  const registry = new AssetRegistry();
  const bundled = new BundledAssets(BUNDLED, registry);
  const store = new SettingsStore(directory, secrets, registry);
  await store.load();
  const cards = new CharacterCardStore(directory, store.current.persona);
  await cards.load({ preinstalledGene: true, ...(first ? { freshProfile: true } : {}) });
  const cardModel = () => activeCardModel(cards, { geneModel: async () => (await bundled.getDefaultAssets()).model, bundledDirectory: bundled.directory, registry });
  return { store, cards, bundled, cardModel };
}
/** A profile after its first start: the preinstalled Gene card, settings.json with her model and the user's own choices. */
async function profile(directory: string) {
  const app = await start(directory, true);
  const defaults = await app.bundled.getDefaultAssets();
  await app.store.update(() => ({ ...app.store.current, ...defaults })); // the first start's own write (electron/main.ts, initialGeneModel)
  await app.store.save({ ...app.store.current, voice: { ...DEFAULT_SETTINGS.voice, rate: 1.25 } });
  assert.ok(app.store.current.model?.path, 'sanity: the first start loaded her model');
  return app;
}
const settingsFile = (directory: string) => path.join(directory, 'settings.json');
const asideFiles = async (directory: string) => (await readdir(directory)).filter(name => name.startsWith('settings.json.unreadable-'));

for (const [label, damage] of [
  ['cut to half its bytes', (bytes: Buffer) => bytes.subarray(0, Math.floor(bytes.length / 2))],
  ['the JSON null', () => Buffer.from('null')],
] as const) {
  test(`L-02 follow-up · settings.json ${label}: set aside, and she comes back with the preinstalled Gene, also at the next start`, async t => {
    const directory = await folder(t);
    const first = await profile(directory);
    const geneModel = first.store.current.model!.path;
    const damaged = damage(await readFile(settingsFile(directory)));
    await writeFile(settingsFile(directory), damaged);
    const app = await start(directory);
    assert.equal(app.store.unreadable?.kind, 'set-aside');
    assert.equal(app.store.current.model?.path, undefined, 'sanity: the defaults have no model');
    assert.equal(await restoreModelAfterUnreadable(app.store, app.cardModel), 'written');
    assert.equal(app.store.current.model?.path, geneModel, 'her model is back, the same file the first start loaded');
    assert.equal(app.store.current.voice.rate, DEFAULT_SETTINGS.voice.rate, 'what cannot be restored stays at the defaults');
    const [aside] = await asideFiles(directory);
    assert.ok((await readFile(path.join(directory, aside!))).equals(damaged), 'the unreadable bytes are kept exactly');
    const again = await start(directory);
    assert.equal(again.store.unreadable, null, 'the next start reads the new file');
    assert.equal(again.store.current.model?.path, geneModel, 'and she is there at the next start too');
    assert.equal(await restoreModelAfterUnreadable(again.store, again.cardModel), 'none', 'a readable file is left alone');
    assert.deepEqual(await asideFiles(directory), [aside]);
  });
}

test('L-02 follow-up · a card with the user\'s own model brings that model back', async t => {
  const directory = await folder(t);
  const first = await profile(directory);
  const own = path.join(directory, 'models', 'her.pmx');
  await mkdir(path.dirname(own), { recursive: true }); await writeFile(own, tinyModel('Her'));
  const state = await first.cards.save({ name: 'Her', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate() });
  const id = state.cards.find(card => card.name === 'Her')!.id;
  await first.cards.bindModel(id, own, 'Her'); await first.cards.activate(id);
  await writeFile(settingsFile(directory), '{"version":2,"model":{"pa');
  const app = await start(directory);
  assert.equal(await restoreModelAfterUnreadable(app.store, app.cardModel), 'written');
  assert.equal(path.resolve(app.store.current.model!.path).toLowerCase(), path.resolve(own).toLowerCase());
});

test('L-02 follow-up · her model gone too: the defaults stay, nothing is written, the start goes on', async t => {
  const directory = await folder(t);
  const first = await profile(directory);
  const own = path.join(directory, 'models', 'gone.pmx');
  await mkdir(path.dirname(own), { recursive: true }); await writeFile(own, tinyModel('Gone'));
  const state = await first.cards.save({ name: 'Gone', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate() });
  const id = state.cards.find(card => card.name === 'Gone')!.id;
  await first.cards.bindModel(id, own, 'Gone'); await first.cards.activate(id);
  await rm(path.dirname(own), { recursive: true, force: true });
  await writeFile(settingsFile(directory), 'null');
  const app = await start(directory);
  assert.equal(await restoreModelAfterUnreadable(app.store, app.cardModel), 'none');
  assert.equal(app.store.current.model, null);
  await assert.rejects(readFile(settingsFile(directory)), 'no new settings.json was written');
});

test('L-02 follow-up · kept in place (saves refused this run): she still appears, nothing is written over the unreadable file', async t => {
  const directory = await folder(t);
  const first = await profile(directory);
  const geneModel = first.store.current.model!.path;
  await rm(settingsFile(directory));
  await mkdir(settingsFile(directory)); await writeFile(path.join(settingsFile(directory), 'inside.txt'), 'untouched'); // readFile: EISDIR
  const app = await start(directory);
  assert.deepEqual(app.store.unreadable, { kind: 'kept-in-place' });
  assert.equal(await restoreModelAfterUnreadable(app.store, app.cardModel), 'held');
  assert.equal(app.store.current.model?.path, geneModel, 'her model for this run');
  await assert.rejects(app.store.update(() => app.store.current), new RegExp(UNREADABLE_SETTINGS_SAVE_REFUSED.slice(0, 12)));
  assert.equal(await readFile(path.join(settingsFile(directory), 'inside.txt'), 'utf8'), 'untouched');
  assert.deepEqual(await asideFiles(directory), []);
});

test('L-02 follow-up · a readable settings.json without a model (the user cleared it) is never given one', async t => {
  const directory = await folder(t);
  const first = await profile(directory);
  await first.store.save({ ...first.store.current, model: null });
  const bytes = await readFile(settingsFile(directory));
  const app = await start(directory);
  assert.equal(await restoreModelAfterUnreadable(app.store, app.cardModel), 'none');
  assert.equal(app.store.current.model, null);
  assert.ok((await readFile(settingsFile(directory))).equals(bytes));
});

test('L-02 follow-up · the notice says she comes back and what has to be set again, and where the profile folder is (both languages)', () => {
  const tr = (source: string, params: Readonly<Record<string, string>> = {}) => source.replace(/\{(\w+)\}/g, (marker, key: string) => params[key] ?? marker);
  const folderPath = path.join(os.tmpdir(), 'made-up-profile');
  const aside = unreadableSettingsNotice({ kind: 'set-aside', keptAs: 'settings.json.unreadable-x' }, tr, folderPath);
  assert.ok(aside.detail.includes(folderPath) && aside.detail.includes('角色卡') && aside.detail.includes('API Key'), aside.detail);
  const kept = unreadableSettingsNotice({ kind: 'kept-in-place' }, tr, folderPath);
  assert.ok(kept.detail.includes(folderPath) && kept.detail.includes('角色卡'), kept.detail);
});
