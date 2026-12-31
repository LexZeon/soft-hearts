// 2026-12-30, first day: a brand-new profile with an English interface starts on automatic recognition; a saved setting is never touched.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AssetRegistry } from '../electron/foundation/assets';
import { SettingsStore } from '../electron/settings/settings';
import { listenInEnglish } from '../electron/settings/first-language-hint';

async function setup(t: TestContext) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'soft-first-ear-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 40 }));
  const open = async () => {
    const settings = new SettingsStore(dir, { isEncryptionAvailable: () => false, encryptString: () => assert.fail(), decryptString: () => assert.fail() }, new AssetRegistry());
    await settings.load();
    return settings;
  };
  return { dir, file: path.join(dir, 'settings.json'), open };
}

test('a first start in English listens in any language, without writing settings.json early', async t => {
  const f = await setup(t), settings = await f.open();
  await listenInEnglish(f.dir, settings, 'en', true);
  assert.equal(settings.current.voiceInput?.language, '');
  await assert.rejects(stat(f.file), { code: 'ENOENT' });
});

test('a Chinese first start, a later start and a saved file stay as they are', async t => {
  for (const [language, fresh, saved] of [['zh-CN', true, false], ['en', false, false], ['en', true, true]] as const) {
    const f = await setup(t);
    if (saved) await writeFile(f.file, JSON.stringify({ version: 1, voiceInput: { language: 'zh', engine: 'local' } }));
    const settings = await f.open();
    await listenInEnglish(f.dir, settings, language, fresh);
    assert.equal(settings.current.voiceInput?.language, 'zh', `${language} ${fresh} ${saved}`);
  }
});
