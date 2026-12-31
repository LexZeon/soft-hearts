// c646-3: "删掉这一件" puts the thing that moved her most into the recycle bin. 「允许记录」 off empties the list the entry pointed into; with it
// on again the entry still comes back, and only while the chat it quotes is still there (words of a deleted chat stay gone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRecycleHost } from '../electron/memory/recycle-wiring';
import { localDateKey } from '../electron/memory/diary/diary-dates';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { world } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const SAID = '下雨那天你在楼下等了我很久';

async function deleted(t: import('node:test').TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-moving-kept-'));
  const w = await world(directory);
  t.after(async () => { await w.dispose().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 30 }); });
  const scope = w.scope(w.kept), memory = w.stores.memory, store = w.stores.movingMemory!.store, at = Date.now() - 60_000;
  await memory.beginTurn(scope, { id: 'said-it', userText: `${SAID}。`, at, conversationId: 'c-said-it' });
  await memory.appendAssistant(scope, 'said-it', '嗯。', at + 1_000);
  await memory.finishTurn(scope, 'said-it', 'complete', at + 2_000);
  await store.add(scope, { date: localDateKey(at), text: SAID, quoteRef: { at, role: 'user' }, chosenAt: 77 });
  const state = { recording: true };
  w.stores.upcomingStore = { recording: () => state.recording } as never;
  const host = createRecycleHost({
    bin: w.stores.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '小桃',
    providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id),
    restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
    change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run(),
  });
  await host.deleteMovingMemory(scope, 77);
  const entry = w.stores.bin.summaries(w.kept).find(item => item.part === 'moving-memory')!;
  assert.ok(entry, 'the deleted one is in the bin');
  const inBin = () => w.stores.bin.summaries(w.kept).some(item => item.id === entry.id);
  return { memory, store, scope, host, entry, state, inBin };
}

test('the deleted one comes back after 「允许记录」 was turned off and on again', async t => {
  const { store, scope, host, entry, state, inBin } = await deleted(t);
  state.recording = false;
  await store.clear(scope); // what turning it off does to this character's moving memory
  await assert.rejects(() => host.restore(entry.id), /允许记录/u);
  assert.equal(store.current(scope), null, 'off: nothing of it is brought back or read');
  assert.ok(inBin());
  state.recording = true;
  await assert.doesNotReject(host.restore(entry.id), 'on again: it is found back');
  assert.equal(store.current(scope)?.text, SAID);
  assert.equal(inBin(), false);
});

test('words of a chat that was deleted since do not come back with the bin entry', async t => {
  const { memory, store, scope, host, entry, inBin } = await deleted(t);
  const record = (await memory.recordIds(scope)).find(id => memory.read(scope, id)?.messages.some(message => message.content.includes(SAID)));
  assert.ok(record, 'fixture: the record that holds the words');
  await memory.delete(scope, record);
  await store.prune(scope, () => false);
  await assert.rejects(() => host.restore(entry.id), /引用的聊天/u);
  assert.equal(store.current(scope), null);
  assert.equal(store.state(scope).versions.some(version => version.text === SAID), false);
  assert.ok(inBin());
});
