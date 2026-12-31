// T-2103. Installation choices only. No Electron, real profile, device or recognizer.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AssetRegistry } from '../electron/foundation/assets';
import { SettingsStore } from '../electron/settings/settings';
import { UiLanguageStore } from '../electron/settings/ui-language';
import { inspectGeneProfile } from '../electron/cards/gene-preinstalled-card';
import { applyFirstLanguageHint } from '../electron/settings/first-language-hint';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

async function setup(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-first-asr-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 40 }));
  const dir = path.join(root, 'profile'), hint = path.join(root, '.local', 'first-language.txt');
  await mkdir(path.dirname(hint)); await mkdir(dir);
  const file = path.join(dir, 'settings.json'), side = path.join(dir, 'ui-language-settings.json');
  const disk = async () => JSON.parse(await readFile(file, 'utf8')).voiceInput.language;
  const open = () => new SettingsStore(dir, {
    isEncryptionAvailable: () => false, encryptString: () => assert.fail(), decryptString: () => assert.fail(),
  }, new AssetRegistry());
  async function start(choice?: string, ui = new UiLanguageStore(side, 'en-US')) {
    if (choice !== undefined) await writeFile(hint, choice);
    const settings = open();
    const had = await stat(file).then(() => true, e => { if (e.code !== 'ENOENT') throw e; return false; });
    const gene = await inspectGeneProfile(dir);
    await settings.load();
    await applyFirstLanguageHint(root, dir, ui, {}, { settings, freshProfile: !had && gene.fresh });
    return { settings, ui, view: await ui.load() };
  }
  return { dir, file, side, hint, disk, start, open };
}

test('explicit first English selects local auto before the ordinary save and survives reopening', async t => {
  const f = await setup(t);
  const { settings, view } = await f.start('en:chosen\r\n');
  assert.equal(settings.current.voiceInput?.language, '', 'explicit first English should start on automatic recognition');
  assert.equal(view.preference, 'en');
  assert.deepEqual(settings.current.voiceInput, { ...DEFAULT_SETTINGS.voiceInput, language: '' });
  assert.equal(DEFAULT_SETTINGS.voiceInput?.language, 'zh');
  await assert.rejects(stat(f.hint), { code: 'ENOENT' });
  await assert.rejects(stat(f.file), { code: 'ENOENT' }); // no premature settings file before card installation
  await settings.update(s => ({ ...s }));
  assert.equal(await f.disk(), '');
  assert.equal((await f.start('zh-CN')).settings.current.voiceInput?.language, '');
});

test('system English, legacy/inferred English and malformed hints are not a first explicit choice', async t => {
  for (const choice of [undefined, 'en', 'en-US', 'zh-CN', 'en:chosen\nextra', 'en:chosen' + ' '.repeat(64) + 'x']) {
    const f = await setup(t);
    const { settings, ui, view } = await f.start(choice);
    assert.equal(settings.current.voiceInput?.language, 'zh', String(choice));
    assert.equal(view.language, choice === 'zh-CN' ? 'zh-CN' : 'en');
    await ui.persist('zh-CN'); await ui.persist('en');
    assert.equal(settings.current.voiceInput?.language, 'zh');
    assert.equal((await f.start('en:chosen')).settings.current.voiceInput?.language, 'zh', 'saved UI preference');
  }
});

test('upgrading old files keeps the exact language through engine migration, UI switches, a save and restart', async t => {
  for (const language of ['en-GB', 'zh-CN', 'ja-JP', 'fr-CA', '', 'zh']) {
    const f = await setup(t);
    await writeFile(f.file, JSON.stringify({ version: 1, voiceInput: { language } }));
    const { settings, ui } = await f.start('en:chosen');
    assert.equal(settings.current.voiceInput?.engine, 'local');
    assert.equal(settings.current.voiceInput?.language, language);
    assert.equal(await f.disk(), language);
    await ui.persist('zh-CN'); await ui.persist('en');
    await settings.update(s => ({ ...s, pet: { ...s.pet, fps: 60 } })); // no-pet-ok: existing serialized settings key for an unrelated frame-rate save
    assert.equal(await f.disk(), language);
    const again = f.open(); await again.load();
    assert.equal(again.current.voiceInput?.language, language);
  }
});

test('import traces and damaged files, including a file moved aside by load, are never fresh', async t => {
  for (const name of ['physics-settings.json', 'settings.json.unreadable-20261227-010203-004', 'settings.json', 'ui-language-settings.json']) {
    const f = await setup(t);
    await writeFile(path.join(f.dir, name), name === 'physics-settings.json' ? '{}' : '{');
    const { settings } = await f.start('en:chosen');
    if (name === 'settings.json') assert.equal(settings.unreadable?.kind, 'set-aside');
    assert.equal(settings.current.voiceInput?.language, 'zh', name);
    await assert.rejects(stat(f.hint), { code: 'ENOENT' });
  }
});

test('failed UI save, or settings arriving during the save, cancel initialization', async t => {
  for (const fail of [true, false]) {
    const f = await setup(t);
    let attempted = false;
    const ui = new UiLanguageStore(f.side, 'en-US', async (file, data) => {
      attempted = true;
      if (fail) throw new Error('synthetic write failure');
      await writeFile(f.file, JSON.stringify({ voiceInput: { language: 'fr-CA' } }));
      await writeFile(file, data);
    });
    const { settings } = await f.start('en:chosen', ui);
    assert.equal(settings.current.voiceInput?.language, 'zh');
    assert.equal(attempted, true, 'the explicit English hint must reach the install-time UI save');
    if (!fail) assert.equal(await f.disk(), 'fr-CA');
  }
});
