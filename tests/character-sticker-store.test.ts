// DeepSeek review c638 item 11: a sticker made again for the same emoji left the old picture on disk, unseen, until 256 files made the library say it was full.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterStickerStore } from '../electron/cards/character-sticker-store';
import { ONE, SHA, TWO, png } from './helpers/sticker-png';

test('a sticker made again takes the old picture\'s place on disk too (once a keeper has it); other emojis, other characters and files no entry names stay', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stickers-')), folder = path.join(directory, 'character-stickers');
  t.after(() => rm(directory, { recursive: true, force: true }));
  // Left by the older version: more nameless pictures than the library may hold entries.
  await mkdir(folder); const left = Array.from({ length: 256 }, () => `${randomUUID()}.png`); for (const name of left) await writeFile(path.join(folder, name), 'x');
  // A keeper that has taken its copy (tests/sticker-replaced-bin.test.ts covers the real bin): only then does the replaced file leave.
  const store = new CharacterStickerStore(directory, (_replaced, _png, commit) => commit()); await store.load();
  const first = await store.save(png(200), ONE, 'smile', SHA, () => true), heart = await store.save(png(100), ONE, 'heart', SHA, () => true), hers = await store.save(png(150), TWO, 'smile', SHA, () => true);
  // A save that is no longer wanted changes nothing, the old picture included.
  let asked = 0; await assert.rejects(store.save(png(1), ONE, 'smile', SHA, () => ++asked < 4));
  assert.equal((await store.read(first.id, ONE)).length > 0, true);
  const again = await store.save(png(220), ONE, 'smile', SHA, () => true);
  const now = (await readdir(folder)).filter(name => name.endsWith('.png'));
  assert.deepEqual(now.filter(name => !left.includes(name)).sort(), [heart, hers, again].map(item => `${item.id}.png`).sort());
  assert.equal(now.length, 256 + 3, 'what no entry names is not ours to delete');
  const after = new CharacterStickerStore(directory); await after.load();
  assert.deepEqual(after.list(ONE).map(item => item.id).sort(), [heart.id, again.id].sort());
  assert.deepEqual(await after.read(again.id, ONE), png(220)); assert.equal((await after.read(hers.id, TWO)).length > 0, true);
});
