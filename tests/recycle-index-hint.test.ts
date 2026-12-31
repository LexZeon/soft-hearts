import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { memoryProviderScope } from '../electron/brain/companion';
import { characterProviderScopes, forgettableProviderScopes } from '../electron/cards/character-forget';
import { MemoryStore } from '../electron/memory/memory';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost } from '../electron/memory/recycle-wiring';
import { ENGLISH_RECYCLE_REFUSALS_UI_COPY } from '../shared/foundation/ui-copy.recycle-refusals.en';
import { provider, providerScope, withDirectory } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const scope = (characterId: string) => ({ characterId, providerScope });
for (const missing of [false, true]) {
  test('connection index lost: the retry hint keeps both outcomes possible, missing card = ' + missing, () => withDirectory(async directory => {
    const first = new MemoryStore(directory);
    await first.load();
    const cards = new Set(['target', 'other']);
    for (const id of missing ? [...cards, 'gone'] : cards) {
      const at = 1_800_000_000_000;
      await first.beginTurn(scope(id), { id, userText: '合成话题', at, conversationId: 'c-' + id });
      await first.appendAssistant(scope(id), id, '好', at + 1000);
      await first.finishTurn(scope(id), id, 'complete', at + 2000);
      await first.seal(scope(id));
    }
    await first.flush();
    await writeFile(path.join(directory, 'memory-scopes.json'), Buffer.alloc(300));
    const memory = new MemoryStore(directory); await memory.load();
    const bin = new MemoryRecycleBin(directory); await bin.load();
    const host = createRecycleHost({
      bin, stores: () => ({ memory, profileDirectory: directory, bin }),
      currentScope: () => null, characterName: () => '合成', cardExists: id => cards.has(id),
      providerScopes: id => characterProviderScopes(id, forgettableProviderScopes(provider, memoryProviderScope), key => memory.providerScopesOf(key)),
      restoreMemoryPart: async () => {}, change: (_kind, _id, run) => run(),
    });
    const remove = () => host.deleteCharacter('target', true, async () => { cards.delete('target'); });
    const refused = () => assert.rejects(remove(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /什么都没删.*先保留角色卡.*对别的角色各点一次“换成她”.*认不出是谁的.*暂时删不了记忆.*取消勾选/u);
      assert.match(ENGLISH_RECYCLE_REFUSALS_UI_COPY[error.message] ?? '',
        /Nothing was deleted.*keep the card.*“Switch to her” once for each of the other characters.*try again.*can no longer be matched to a character.*can’t be deleted for now.*uncheck/u);
      return true;
    });
    await refused();
    assert.ok(cards.has('target'));
    assert.equal(memory.list(scope('target')).total, 1);
    // Model the connection remembered on opening the other character, without launching the UI.
    await memory.rememberScope(scope('other'));
    if (missing) await refused();
    else await remove();
    assert.equal(cards.has('target'), missing);
    assert.equal(memory.list(scope('target')).total, missing ? 1 : 0);
    assert.equal(memory.list(scope('other')).total, 1);
    if (missing) assert.equal(memory.list(scope('gone')).total, 1);
    await memory.flush();
  }));
}
