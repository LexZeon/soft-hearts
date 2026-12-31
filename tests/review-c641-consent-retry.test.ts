// Review c641, second look (docs/claude/2026-12-24-review-c641-consent.md 「复查」): what waited in the bin for 「允许记录」 is found back later, maybe days later.
// The next try brings only what waited: the profile and the diary that already came back, and whatever changed in them since, are left as they are. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { createRecycleHost, profileExtraPorts, recycleRegistry } from '../electron/memory/recycle-wiring';
import { takeDiary } from '../electron/memory/recycle/items-wiring';
import { RpsStore } from '../electron/initiative/rps/store';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { withDirectory, world, type World } from './helpers/i144-world';

const ports = (w: World, on: () => boolean): RecoverableForgetPorts => ({ providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never,
  profiles: w.stores.profiles!, bin: w.stores.bin, profileExtras: profileExtraPorts(recycleRegistry(w.stores), w.stores), recording: on });

test('a profile found back in two goes: the second brings what waited and does not put the old diary over the one there now', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), profiles = w.stores.profiles!; let on = true;
  const note = w.stores.herNote!, text = note.current(scope)!.text;
  profiles.closeScope(scope);
  const id = (await forgetRecoverably(w.kept, '小桃', ['profile'], ports(w, () => on))).entries[0]!.id;
  on = false;
  await assert.rejects(restoreRecoverably(id, ports(w, () => on)), /打开以后再找回一次/u);
  // Days pass: the user clears the diary that came back.
  await profiles.activate(scope); assert.ok(profiles.view().diary.length);
  await profiles.clearDiary(profiles.view().revision); profiles.closeScope(scope);
  const entries = w.stores.bin.summaries(w.kept).length;
  assert.match(w.stores.bin.summaries(w.kept).find(item => item.id === id)!.label, /还没放回/u, 'the entry says what it still holds');
  on = true; await restoreRecoverably(id, ports(w, () => on));
  assert.equal(note.current(scope)?.text, text, 'what waited is back');
  await profiles.activate(scope); assert.equal(profiles.view().diary.length, 0, 'what the user did since stays');
  assert.equal(w.stores.bin.summaries(w.kept).length, entries - 1, 'nothing more was swapped into the bin');
  await w.dispose();
}));

test('all days of the diary found back in two goes: a day deleted in between does not come back with the counts', async () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), profiles = w.stores.profiles!; let on = true;
  w.stores.upcomingStore = { recording: () => on } as never;
  const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '小桃', providerScopes: id => w.ports().providerScopes(id),
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(Error('not here')), change: (_kind, _id, run) => run() });
  await profiles.activate(scope);
  await host.recycled(() => takeDiary(w.stores, scope, '*', true), async () => { await profiles.clearDiary(profiles.view().revision); w.stores.rps!.forget(w.kept); w.stores.feeding!.forget(w.kept); return true; }, went => went);
  await profiles.settled();
  const id = host.view().entries.find(item => item.part === 'diary-all')!.id;
  on = false;
  await assert.rejects(host.restore(id), /日记已经放回/u);
  await profiles.activate(scope); await profiles.clearDiary(profiles.view().revision);
  on = true; await host.restore(id);
  await profiles.activate(scope); assert.equal(profiles.view().diary.length, 0, 'what the user did since stays');
  assert.equal((w.stores.rps as { games(id: string): unknown[] }).games(w.kept).length, 1, 'the counts are back');
  await w.dispose();
}));

test('forgetting another character (deleting her) does not drop the count of the match or the bite under way with this one', async () => {
  for (const store of [new RpsStore({ file: () => null, now: () => 1 }), new FeedRecognitionStore({ file: () => null, now: () => 1 } as never)]) {
    const mine = store.clears('card-one'), theirs = store.clears('card-two');
    store.forget('card-two');
    assert.equal(store.clears('card-one'), mine); assert.notEqual(store.clears('card-two'), theirs);
  }
});
