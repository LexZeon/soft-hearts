// 关掉不等于删掉: a new picture for the same emoji no longer deletes the old one.
// It goes into the recycle bin first and comes back from there; when the bin does not take it, the new one is not saved and the old one stays.
// The real store, bin and host in a temporary folder; made-up pictures.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterStickerStore } from '../electron/cards/character-sticker-store';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost, type RecycleStores } from '../electron/memory/recycle-wiring';
import { stickerKeeper } from '../electron/memory/recycle/sticker-items-wiring';
import { ONE, SHA, png } from './helpers/sticker-png';

async function world(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-sticker-bin-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const bin = new MemoryRecycleBin(directory);
  await bin.load();
  let stores: RecycleStores;
  const host = createRecycleHost({ bin, stores: () => stores, currentScope: () => null, characterName: () => '小桃', providerScopes: () => [], cardExists: () => true,
    restoreMemoryPart: () => Promise.reject(Error('not here')), change: (_kind, _id, run) => run() });
  const store = new CharacterStickerStore(directory, stickerKeeper((take, remove) => host.recycled(take, remove)));
  await store.load();
  stores = { profileDirectory: directory, bin, stickers: store } as unknown as RecycleStores;
  const pictures = async () => (await readdir(path.join(directory, 'character-stickers'))).filter(name => name.endsWith('.png')).length;
  return { directory, bin, host, store, pictures };
}

test('the replaced picture goes into the bin and comes back; what took its place goes into the bin in turn', async t => {
  const { bin, host, store, pictures } = await world(t);
  const old = await store.save(png(200), ONE, 'smile', SHA, () => true);
  assert.equal(bin.summaries().length, 0, 'nothing was replaced yet');
  const next = await store.save(png(100), ONE, 'smile', SHA, () => true);
  assert.deepEqual(bin.summaries().map(entry => [entry.part, entry.characterId]), [['sticker', 'card-1']]);
  assert.equal(await pictures(), 1, 'the old file is in the bin, not lying beside the library');
  await host.restore(bin.summaries()[0]!.id);
  assert.deepEqual(store.list(ONE).map(item => item.id), [old.id]);
  assert.deepEqual(await store.read(old.id, ONE), png(200));
  assert.deepEqual(bin.summaries().map(entry => entry.part), ['sticker']);
  await host.restore(bin.summaries()[0]!.id);
  assert.deepEqual(await store.read(next.id, ONE), png(100), 'and back again');
});

test('the bin does not take it: the new picture is not saved and the old one is untouched', async t => {
  const { bin, store, pictures } = await world(t);
  const old = await store.save(png(200), ONE, 'smile', SHA, () => true);
  bin.put = () => Promise.reject(Error('disk full'));
  await assert.rejects(store.save(png(100), ONE, 'smile', SHA, () => true));
  assert.deepEqual(store.list(ONE).map(item => item.id), [old.id]);
  assert.deepEqual(await store.read(old.id, ONE), png(200));
  assert.equal(await pictures(), 1);
});

test('a store with no bin keeps the replaced file where it is', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-sticker-nobin-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new CharacterStickerStore(directory); await store.load();
  await store.save(png(200), ONE, 'smile', SHA, () => true); await store.save(png(100), ONE, 'smile', SHA, () => true);
  assert.equal((await readdir(path.join(directory, 'character-stickers'))).filter(name => name.endsWith('.png')).length, 2);
});
