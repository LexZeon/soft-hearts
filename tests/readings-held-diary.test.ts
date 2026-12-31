// A file that cannot be opened is not an empty one (docs/claude/2026-12-25-readings-held.md): 「清空日记」, deleting a character and 「允许记录」 off while the match counts
// or what she was fed is held by another program: at the start, at the click, until the app closes, and let go again. The promise: what the user deleted is
// gone and in the bin, or the user is told that nothing was deleted. Real stores in a temporary folder; "held" is a folder in the file's place, or the
// store's own write failing. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../electron/foundation/atomic-file';
import { SpeechBeatArchive } from '../electron/brain/speech-beats/archive';
import { forgetRecoverably } from '../electron/memory/recoverable-forget';
import { openNow } from '../electron/memory/recycle/safe-steps';
import type { MemoryScope } from '../shared/memory/memory';
import { withoutHandsPromises } from '../electron/initiative/hands/store';
import { RpsStore } from '../electron/initiative/rps/store';
import { RecordingClears, finishRecordingClears } from '../electron/memory/recording-clears';
import { clearDiaryThroughBin, createRecycleHost, type RecycleHost } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { withDirectory, world, type World } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const FILES = { rps: 'rps.json', feeding: 'feed-recognition.json' } as const;
type Which = keyof typeof FILES;
const NOTHING_DELETED = /没能收进回收站，所以什么都没删/;
const inWorld = (name: string, run: (w: World) => Promise<void>) => test(name, async () => withDirectory(async directory => {
  const w = await world(directory);
  try { await run(w); } finally { await w.dispose(); }
}));
const file = (w: World, which: Which) => path.join(w.directory, FILES[which]);
const onDisk = async (w: World, which: Which) => (JSON.parse(await readFile(file(w, which), 'utf8')) as { characters: Record<string, unknown> }).characters;
const hold = async (w: World, which: Which) => { await rename(file(w, which), `${file(w, which)}.elsewhere`); await mkdir(file(w, which)); };
const letGo = async (w: World, which: Which) => { await rmdir(file(w, which)); await rename(`${file(w, which)}.elsewhere`, file(w, which)); };
/** The app started anew: this store reads its file (or cannot). */
async function started(w: World, which: Which, write?: AtomicFileWriter): Promise<void> {
  const options = { file: () => file(w, which), ...(write ? { write } : {}) };
  const store = which === 'rps' ? new RpsStore(options) : new FeedRecognitionStore(options);
  await store.load();
  (w.stores as unknown as Record<Which, unknown>)[which] = store;
}
const hostFor = (w: World): RecycleHost => createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃',
  providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
  change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
/** What `clearUserDiary` does (electron/wiring/memory-wiring.ts), the clears of 'diary-cleared' with it. */
async function clearDiary(w: World, host = hostFor(w), days = async () => { const profiles = w.stores.profiles!; await profiles.clearDiary(profiles.view().revision); }): Promise<void> {
  await clearDiaryThroughBin(host.recycled, () => w.stores, w.scope(w.kept), async () => { await days(); w.stores.rps!.forget(w.kept); w.stores.feeding!.forget(w.kept); }, true); // the box ticked
  await w.flush();
}
const binned = (w: World) => w.stores.bin.summaries(w.kept).filter(entry => entry.part === 'diary-all');
const diaryDays = (w: World) => w.stores.profiles!.view().diary.length;
const has = (w: World, which: Which): boolean => which === 'rps' ? w.stores.rps!.games(w.kept).length > 0 : w.stores.feeding!.fed(w.kept).length > 0;

for (const which of ['rps', 'feeding'] as const) {
  inWorld(`clear the diary · ${which} held from the start until after the click: nothing is deleted, and the user is told so`, async w => {
    await hold(w, which); await started(w, which);
    await assert.rejects(clearDiary(w), NOTHING_DELETED);
    assert.equal(diaryDays(w), 1); assert.equal(binned(w).length, 0);
    await letGo(w, which); await w.flush();
    assert.ok(Object.hasOwn(await onDisk(w, which), w.kept), 'let go later: hers is still there, no clear was left waiting for it');
    await clearDiary(w); // the user clicks again
    assert.equal(diaryDays(w), 0); assert.equal(binned(w).length, 1); assert.ok(!Object.hasOwn(await onDisk(w, which), w.kept));
  });

  inWorld(`clear the diary · ${which} held at the start, let go before the click: gone, and all of it back from the bin`, async w => {
    const before = await onDisk(w, which);
    await hold(w, which); await started(w, which); await letGo(w, which);
    const host = hostFor(w);
    await clearDiary(w, host);
    const after = await onDisk(w, which);
    assert.ok(!Object.hasOwn(after, w.kept)); assert.ok(Object.hasOwn(after, w.doomed), 'the other character keeps theirs');
    await host.restore(binned(w)[0]!.id); await w.flush();
    assert.deepEqual(await onDisk(w, which), before);
  });

  inWorld(`clear the diary · ${which} cannot be written at the click: nothing is deleted, and the user is told so`, async w => {
    let held = true;
    await started(w, which, (name, data) => held ? Promise.reject(Object.assign(new Error('EBUSY'), { code: 'EBUSY' })) : atomicWriteFile(name, data));
    const other: Which = which === 'rps' ? 'feeding' : 'rps', before = [await onDisk(w, 'rps'), await onDisk(w, 'feeding')];
    await assert.rejects(clearDiary(w), /没能写进盘里，这一项没有删/);
    assert.equal(diaryDays(w), 1, 'the days are not touched before the counts went'); assert.equal(binned(w).length, 0, 'nothing went, so nothing waits in the bin');
    assert.ok(has(w, which)); assert.ok(has(w, other));
    held = false; await w.flush();
    assert.deepEqual([await onDisk(w, 'rps'), await onDisk(w, 'feeding')], before);
  });
}

inWorld('clear the diary · the days themselves are refused: the counts are back in their files', async w => {
  const before = [await onDisk(w, 'rps'), await onDisk(w, 'feeding')];
  await assert.rejects(clearDiary(w, hostFor(w), () => Promise.reject(new Error('the page changed'))), /the page changed/);
  await w.flush();
  assert.deepEqual([await onDisk(w, 'rps'), await onDisk(w, 'feeding')], before); assert.equal(binned(w).length, 0);
});

inWorld('delete a character · the match counts held: refused with nothing deleted; let go, they go into the bin and come back', async w => {
  const before = await onDisk(w, 'rps');
  await hold(w, 'rps'); await started(w, 'rps');
  await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), NOTHING_DELETED);
  assert.ok(w.ports().cardExists(w.doomed));
  await letGo(w, 'rps');
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []); await w.flush();
  assert.ok(!Object.hasOwn(await onDisk(w, 'rps'), w.doomed));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []); await w.flush();
  assert.deepEqual(await onDisk(w, 'rps'), before);
});

for (const which of ['rps', 'feeding'] as const) inWorld(`find a character back · ${which} held: the rest is back, this is named and stays in the bin; let go, the next try brings it`, async w => {
  const before = await onDisk(w, which), { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  await w.flush(); await hold(w, which); await started(w, which);
  const first = await restoreCharacterEntry(entry.id, w.ports()).then(outcome => outcome.failed, (error: Error) => error.message);
  assert.deepEqual(first, [which], 'not refused as a whole');
  assert.ok(w.ports().cardExists(w.doomed)); assert.ok(w.stores.bin.summaries(w.doomed).some(item => item.id === entry.id));
  await letGo(w, which);
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []); await w.flush();
  assert.deepEqual(await onDisk(w, which), before);
});

for (const which of ['rps', 'feeding'] as const) inWorld(`delete a character · ${which} cannot be written when hers goes: it is named among what did not go`, async w => {
  await started(w, which, () => Promise.reject(Object.assign(new Error('EBUSY'), { code: 'EBUSY' })));
  assert.deepEqual((await recycleCharacter(w.doomed, w.doomedName, true, w.ports())).failed, [which]);
});

inWorld('what was recorded is deleted while the match counts are held, and the app closes before they are let go: the next start takes them away, everyone\'s', async w => {
  await hold(w, 'rps'); await started(w, 'rps');
  w.stores.rps!.forgetAll(); await w.stores.rps!.flush();
  await letGo(w, 'rps'); // only so that the list can see the file; its reading fails as it does for the store
  const refused = (name: string) => name === file(w, 'rps') ? Promise.reject(Object.assign(new Error('EBUSY'), { code: 'EBUSY' })) : readFile(name, 'utf8');
  const clears = new RecordingClears(w.directory, { withoutPromises: withoutHandsPromises, read: refused, now: () => performance.timeOrigin + performance.now() + 60_000 });
  assert.ok(await clears.erase(async () => {}) >= 1, 'what is still there is told');
  await finishRecordingClears(w.directory, withoutHandsPromises);
  const left = await onDisk(w, 'rps');
  assert.ok(!Object.hasOwn(left, w.kept) && !Object.hasOwn(left, w.doomed), 'gone at the next start');
});

for (const which of ['rps', 'feeding'] as const) inWorld(`what was recorded is deleted while ${which} is held, let go in the same run: everyone's goes from the file then`, async w => {
  await hold(w, which); await started(w, which);
  w.stores[which]!.forgetAll(); await w.stores[which]!.flush();
  await letGo(w, which); await w.stores[which]!.flush();
  const left = await onDisk(w, which);
  assert.ok(!Object.hasOwn(left, w.kept) && !Object.hasOwn(left, w.doomed));
});

for (const which of ['rps', 'feeding'] as const) inWorld(`the diary cleared while ${which} is held, let go in the same run: hers goes from the file then, and only hers`, async w => {
  await hold(w, which); await started(w, which);
  w.stores[which]!.forget(w.kept); await w.stores[which]!.flush();
  await letGo(w, which); await w.stores[which]!.flush();
  const left = await onDisk(w, which);
  assert.ok(!Object.hasOwn(left, w.kept)); assert.ok(Object.hasOwn(left, w.doomed));
});

inWorld('let go again: what this run noted joins what the file had, nothing of either is lost or counted twice', async w => {
  const at = Date.now();
  const food = (name: string) => ({ edible: true, name, category: '水果', liking: '爱吃', summary: name }) as never;
  await writeFile(file(w, 'feeding'), JSON.stringify({ version: 1, recognize: true, characters: { [w.kept]: { fed: [{ name: '草莓', category: '水果', count: 3, lastAt: 1 }, { name: '梨', category: '水果', count: 1, lastAt: 2 }] } } }));
  await hold(w, 'rps'); await hold(w, 'feeding'); await started(w, 'rps'); await started(w, 'feeding');
  const { rps, feeding } = w.stores;
  rps!.finish(w.kept, { at, origin: 'user', result: 'user', rounds: [{ her: 'rock', user: 'paper', outcome: 'user' }] }, true);
  feeding!.note(w.kept, food('草莓'), at, true); feeding!.note(w.kept, food('桃子'), at, true);
  await rps!.flush(); await feeding!.flush();
  await letGo(w, 'rps'); await letGo(w, 'feeding');
  await rps!.flush(); await feeding!.flush(); await feeding!.flush();
  const games = (await onDisk(w, 'rps') as Record<string, { games: { result: string }[] }>), fed = (await onDisk(w, 'feeding') as Record<string, { fed: { name: string; count: number }[] }>);
  assert.deepEqual(games[w.kept]!.games.map(game => game.result), ['her', 'user']); assert.equal(games[w.doomed]!.games.length, 1);
  assert.deepEqual(fed[w.kept]!.fed.map(item => [item.name, item.count]), [['梨', 1], ['草莓', 4], ['桃子', 1]]);
});

inWorld('Claude deletes her chats while the beats file is held: that chat is not deleted, and it is said (the lines of those replies would stay behind)', async w => {
  const file = path.join(w.directory, 'speech-beats.json');
  await w.flush();
  const beats = new SpeechBeatArchive(w.directory, atomicWriteFile, () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); }, () => {});
  const before = await readFile(file, 'utf8'), records = () => w.stores.memory!.list(w.scope(w.kept)).records.length, had = records();
  assert.ok(had > 0);
  const outcome = await forgetRecoverably(w.kept, '小桃', ['chat'], { bin: w.stores.bin, providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory!, profiles: null,
    beats: { capture: async (scope: MemoryScope) => { await openNow(beats); return beats.copyScope(scope); }, restore: async () => {} } });
  assert.deepEqual(outcome.failed.length, 1); assert.deepEqual(outcome.entries, []); assert.equal(records(), had);
  assert.equal(await readFile(file, 'utf8'), before);
});
