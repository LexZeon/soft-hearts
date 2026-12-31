// Two things the recycle bin did half (docs/claude/2026-12-25-night-bin.md): 「清空日记」 with her counts cut short by a power cut, and a deleted
// character found back while there is no room for her card. Real stores in a temporary folder; the "power cut" is a copy of the folder taken at
// that moment. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAX_CHARACTER_CARDS, defaultCharacterMoodTemplate } from '../shared/cards/character-cards';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { withoutHandsPromises } from '../electron/initiative/hands/store';
import { RpsStore } from '../electron/initiative/rps/store';
import { RECORDING_CLEARS_FILE, finishRecordingClears } from '../electron/memory/recording-clears';
import { clearDiaryThroughBin, createRecycleHost, type RecycleHost } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { userProfileScopeId } from '../electron/memory/user-profile';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { snapshot, withDirectory, world, type World } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const inWorld = (name: string, run: (w: World) => Promise<void>) => test(name, async () => withDirectory(async directory => {
  const w = await world(directory);
  try { await run(w); } finally { await w.dispose(); }
}));
const hostFor = (w: World): RecycleHost => createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃',
  providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
  change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
const read = async (directory: string, rel: string) => JSON.parse(await readFile(path.join(directory, rel), 'utf8')) as Record<string, any>;
const profileRel = (w: World) => `user-profiles/profile-${userProfileScopeId(w.scope(w.kept))}.json`;
/** What a start would find after the power went at this moment, after the start's own finishing. */
async function afterStart(cut: string) { await finishRecordingClears(cut, withoutHandsPromises); return cut; }
const clear = (w: World, days?: () => Promise<unknown>) => {
  const host = hostFor(w), profiles = w.stores.profiles!;
  return clearDiaryThroughBin(host.recycled, () => w.stores, w.scope(w.kept), days ?? (() => profiles.clearDiary(profiles.view().revision)), true);
};
const assertAllCleared = async (w: World, cut: string) => {
  assert.equal((await read(cut, profileRel(w))).diary, undefined, 'the days are cleared');
  assert.ok((await read(cut, profileRel(w))).diaryBlocked?.length, 'and are not written again');
  for (const file of ['rps.json', 'feed-recognition.json']) {
    const characters = (await read(cut, file)).characters;
    assert.ok(!Object.hasOwn(characters, w.kept), `${file}: hers is cleared`); assert.ok(Object.hasOwn(characters, w.doomed), `${file}: the other one keeps theirs`);
  }
  assert.ok(!(await readdir(path.join(cut, 'user-profiles'))).includes(RECORDING_CLEARS_FILE), 'nothing is owed any more');
};
const elsewhere = () => mkdtemp(path.join(os.tmpdir(), 'bin-cut-'));
// The next start knows a file by its size and time, so a copy that stands for the disk keeps the times, in whole seconds (those read back exactly everywhere).
const AT = new Date(Date.UTC(2026, 10, 20, 12));
const copyDisk = (from: string, to: string) => cp(from, to, { recursive: true, preserveTimestamps: true });
async function settledTimes(w: World) { await w.flush(); for (const file of ['rps.json', 'feed-recognition.json', profileRel(w)]) await utimes(path.join(w.directory, file), AT, AT); }

inWorld('清空日记 · the power goes after her counts left and before the days: the next start finishes it', async w => {
  const cut = await elsewhere();
  try {
    await settledTimes(w);
    await clear(w, async () => { await w.flush(); await copyDisk(w.directory, cut); const p = w.stores.profiles!; await p.clearDiary(p.view().revision); });
    await assertAllCleared(w, await afterStart(cut));
  } finally { await rm(cut, { recursive: true, force: true }); }
});

inWorld('清空日记 · the power goes before the first of the three files changed: the next start finishes it', async w => {
  const cut = await elsewhere();
  try {
    let taken = false;
    await settledTimes(w);
    const file = () => path.join(w.directory, 'rps.json');
    const store = new RpsStore({ file, write: async (name, data) => { if (!taken) { taken = true; await copyDisk(w.directory, cut); } await atomicWriteFile(name, data); } });
    await store.load(); (w.stores as unknown as { rps: RpsStore }).rps = store;
    await clear(w);
    assert.ok(taken);
    await assertAllCleared(w, await afterStart(cut));
  } finally { await rm(cut, { recursive: true, force: true }); }
});

inWorld('清空日记 · refused, or done: nothing is left written down, so the next start deletes nothing', async w => {
  await assert.rejects(clear(w, () => Promise.reject(new Error('刚改过，请再试一次。'))), /刚改过/);
  await w.flush();
  const before = await snapshot(w.directory);
  assert.ok(![...before.keys()].includes(`user-profiles/${RECORDING_CLEARS_FILE}`));
  await finishRecordingClears(w.directory, withoutHandsPromises);
  assert.deepEqual(await snapshot(w.directory), before);
  await clear(w);
  assert.ok(!(await readdir(path.join(w.directory, 'user-profiles'))).includes(RECORDING_CLEARS_FILE));
});

inWorld('找回 a character while the cards are full: said as that, and nothing of hers is put back without her card', async w => {
  await recycleCharacter(w.doomed, '阿糖', true, w.ports()); await w.flush();
  const entry = w.stores.bin.summaries(w.doomed).find(item => item.part === 'character')!;
  const cards = w.stores.cards!, mine: string[] = [];
  const draft = (name: string) => ({ name, description: '介绍', personality: '温柔', scenario: '', greeting: '你好', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate() });
  while (cards.publicState().cards.length < MAX_CHARACTER_CARDS) { await cards.save(draft(`路人${mine.length}`)); mine.push(cards.publicState().cards.at(-1)!.id); }
  const before = await snapshot(w.directory);
  await assert.rejects(restoreCharacterEntry(entry.id, w.ports()), /角色卡已经满了，先删掉一张再找回。/);
  await w.flush();
  assert.deepEqual([...(await snapshot(w.directory)).keys()].sort(), [...before.keys()].sort(), 'no file of hers appeared');
  assert.ok(w.stores.bin.summaries(w.doomed).some(item => item.id === entry.id));
  await cards.remove(mine[0]!);
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
});

inWorld('清空日记 · a cut after any of the three files: what the next start leaves reads as the click would have left it', async w => {
  const files = ['rps.json', 'feed-recognition.json', profileRel(w)];
  const listRel = `user-profiles/${RECORDING_CLEARS_FILE}`;
  await settledTimes(w);
  const before = new Map<string, string>();
  for (const file of files) { before.set(file, await readFile(path.join(w.directory, file), 'utf8')); }
  let list = '';
  const store = new RpsStore({ file: () => path.join(w.directory, 'rps.json'), write: async (name, data) => { list ||= await readFile(path.join(w.directory, listRel), 'utf8'); await atomicWriteFile(name, data); } });
  await store.load(); (w.stores as unknown as { rps: RpsStore }).rps = store;
  await clear(w); await w.flush();
  assert.equal(JSON.parse(list).items.length, 3);
  for (let done = 0; done <= files.length; done++) {
    const cut = await elsewhere();
    try {
      await copyDisk(w.directory, cut);
      for (const file of files.slice(done)) { await writeFile(path.join(cut, file), before.get(file)!); await utimes(path.join(cut, file), AT, AT); }
      await writeFile(path.join(cut, listRel), list);
      await assertAllCleared(w, await afterStart(cut));
      for (const file of files) assert.deepEqual(await read(cut, file), await read(w.directory, file), `${file}, cut after ${done}`);
    } finally { await rm(cut, { recursive: true, force: true }); }
  }
});
