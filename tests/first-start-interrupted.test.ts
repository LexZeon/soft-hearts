// A first start that was closed half way (docs/claude/2026-12-25-small-first.md): the next start still ends with all six preinstalled cards, and
// with the bundled model on her even when a settings file without a model was already written. Temp folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { inspectGeneProfile, PREINSTALLED_PRESETS } from '../electron/cards/gene-preinstalled-card';
import { atomicWriteFile } from '../electron/foundation/atomic-file';

async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-half-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
async function start(directory: string, uiLanguage: 'zh-CN' | 'en') {
  const { fresh } = await inspectGeneProfile(directory);
  const store = new CharacterCardStore(directory, 'legacy');
  return { store, state: await store.load({ preinstalledGene: true, freshProfile: fresh, uiLanguage }) };
}
/** A first start whose process ends right after its `writes`-th file write. */
async function cutShort(directory: string, uiLanguage: 'zh-CN' | 'en', writes: number): Promise<void> {
  let done = 0;
  const store = new CharacterCardStore(directory, 'legacy', async (file, text) => {
    if (done >= writes) throw new Error('closed');
    await atomicWriteFile(file, text); done++;
  });
  await store.load({ preinstalledGene: true, freshProfile: true, uiLanguage }).catch(() => {});
}

// Three writes a card (record, cards file, record done): eighteen in all.
for (const language of ['zh-CN', 'en'] as const) test(`${language}: closed after any write of the first start, the next one has all six cards and the model to come`, async () => {
  for (let writes = 1; writes < 18; writes++) await withDirectory(async directory => {
    await cutShort(directory, language, writes);
    const { store, state } = await start(directory, language);
    assert.equal(state.cards.length, PREINSTALLED_PRESETS.length, `cards after ${writes} writes`);
    assert.equal(new Set(state.cards.map(card => card.name)).size, PREINSTALLED_PRESETS.length, `no card twice after ${writes} writes`);
    assert.equal(await store.needsInitialGeneModel(false), true, `model after ${writes} writes`);
  });
});

test('once the first start reached its end, a card the user deleted stays away', () => withDirectory(async directory => {
  const first = await start(directory, 'zh-CN');
  await first.store.completeInitialGeneModel();
  const gone = first.state.cards.find(card => card.id !== first.state.activeId)!;
  await first.store.remove(gone.id);
  const next = await start(directory, 'zh-CN');
  assert.equal(next.state.cards.length, PREINSTALLED_PRESETS.length - 1);
}));
