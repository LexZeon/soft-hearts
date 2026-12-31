// 2026-12-25 trial finding P6: deleting the Chinese character on stage put an English one there, because the first card of the list took over.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { defaultCharacterMoodTemplate } from '../shared/cards/character-cards';

async function withCards(cards: [name: string, language: 'zh-CN' | 'en' | undefined][], run: (store: CharacterCardStore, id: (name: string) => string) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-next-'));
  try {
    const store = new CharacterCardStore(directory, 'legacy');
    await store.load({ preinstalledGene: true, freshProfile: true });
    const first = store.publicState().activeId;
    const id = (name: string) => store.publicState().cards.find(card => card.name === name)!.id;
    for (const [name, language] of cards)
      await store.save({ name, description: 'd', personality: 'p', scenario: '', greeting: '', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate(), ...(language ? { language } : {}) });
    await store.remove(first);
    await run(store, id);
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test('after the one on stage is deleted, the next speaks her language, else the first in the list', async () => {
  await withCards([['Ann', 'en'], ['小雨', 'zh-CN'], ['阿青', undefined]], async (store, id) => {
    await store.activate(id('小雨'));
    assert.equal((await store.remove(id('小雨'))).activeId, id('阿青'), 'a card with no language reads as Chinese');
    assert.equal((await store.remove(id('阿青'))).activeId, id('Ann'), 'nobody left who speaks it');
  });
  await withCards([['小雨', 'zh-CN'], ['Ann', 'en'], ['Bea', 'en']], async (store, id) => {
    await store.activate(id('Bea'));
    assert.equal((await store.remove(id('Bea'))).activeId, id('Ann'));
  });
  await withCards([['Ann', 'en'], ['小雨', 'zh-CN'], ['阿青', 'zh-CN']], async (store, id) => {
    await store.activate(id('阿青'));
    assert.equal((await store.remove(id('小雨'))).activeId, id('阿青'), 'deleting somebody else changes nothing');
  });
});
