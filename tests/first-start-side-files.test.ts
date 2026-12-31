// A first start whose folder already holds a small file that is nobody's data is still a first start (docs/claude/2026-12-25-small-first.md):
// all six preinstalled cards, and the bundled model in her window. Temp folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { inspectGeneProfile } from '../electron/cards/gene-preinstalled-card';
import { EARLY_FEATURES_FILE } from '../electron/wiring/early-features-store-wiring';

/** The request a throw-away profile is given before its start, and what 设置's ready step writes before the cards when the installer chose a language. */
const sideFiles = [EARLY_FEATURES_FILE, 'ui-language-settings.json'];
async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-first-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

for (const name of sideFiles) test(`only ${name} in the folder: a first start all the same`, () => withDirectory(async directory => {
  await writeFile(path.join(directory, name), '{}');
  const profile = await inspectGeneProfile(directory);
  assert.equal(profile.fresh, true);
  const store = new CharacterCardStore(directory, 'legacy');
  const state = await store.load({ preinstalledGene: true, freshProfile: profile.fresh, uiLanguage: 'zh-CN' });
  assert.equal(state.cards.length, 6);
  assert.equal(await store.needsInitialGeneModel(false), true, 'the bundled model is put on her');
}));

test('a side file beside saved data changes nothing: still an existing profile', () => withDirectory(async directory => {
  for (const name of sideFiles) await writeFile(path.join(directory, name), '{}');
  for (const saved of ['settings.json', 'characters.json', 'memories.jsonl', 'something-else.json']) {
    await writeFile(path.join(directory, saved), '{}');
    assert.equal((await inspectGeneProfile(directory)).fresh, false, saved);
    await rm(path.join(directory, saved));
  }
}));
