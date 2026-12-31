// 「永久删除」 outlives a restart (docs/claude/2026-12-25-bin-left.md, 6): a deleted character carries her earlier bin entries; found back only in part, one of them
// deleted for good, the app started again, and the next try must not bring it back. Only ids are written, only while her entry is there. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MemoryRecycleBin, recycleCharacterFolder } from '../electron/memory/memory-recycle-bin';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { withDirectory, world, type World } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const DAY = 86_400_000;
const binIds = (w: World) => w.stores.bin.summaries(w.doomed).map(entry => entry.id);
const list = (directory: string) => path.join(directory, 'recycle-bin', 'over.json');
/** The app starts again: a new bin over the same files. */
async function restart(w: World, directory: string, now?: () => number): Promise<void> { const bin = new MemoryRecycleBin(directory, now); await bin.load(); w.stores.bin = bin; }
const ports = (w: World) => ({ ...w.ports(recycleRegistry(w.stores)), bin: w.stores.bin });
/** Her entry stays because one part did not go back. */
async function halfBack(w: World, entryId: string): Promise<void> {
  const some = ports(w), hands = some.registry.hands!;
  const broken = { ...some, registry: { ...some.registry, hands: { ...hands, restore: async () => { throw new Error('disk full (made up)'); } } } } as typeof some;
  assert.deepEqual((await restoreCharacterEntry(entryId, broken)).failed, ['hands']);
}
const inWorld = (name: string, run: (w: World, directory: string) => Promise<void>) => test(name, async () => withDirectory(async directory => {
  const w = await world(directory);
  try { await run(w, directory); } finally { await w.dispose(); }
}));

inWorld('deleted for good after she came back in part, then the app started again: the next try does not bring it back', async (w, directory) => {
  const bin = w.stores.bin, second = (await bin.put({ characterId: w.doomed, characterName: '阿澄', part: 'listen-note', count: 1, label: '不该写进单子的字' }, { kind: 'listen-note' })).id;
  const earlier = binIds(w).find(id => id !== second)!;
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
  await halfBack(w, entry.id);
  assert.deepEqual([earlier, second].every(id => binIds(w).includes(id)), true, 'fixture: both are offered again');
  await w.stores.bin.deleteForGood(earlier);
  assert.deepEqual(JSON.parse(await readFile(list(directory), 'utf8')), { version: 1, over: { [entry.id]: [earlier] } }, 'ids, nothing else');
  await restart(w, directory);
  assert.deepEqual((await restoreCharacterEntry(entry.id, ports(w))).failed, [], 'told as done: what is missing is missing by the user\'s own hand');
  assert.deepEqual(binIds(w), [second]);
  await restart(w, directory);
  assert.equal((await readdir(path.join(directory, 'recycle-bin'))).includes('over.json'), false, 'her entry is gone: so is the list');
});

inWorld('a list that does not read stops nothing; an entry still in the bin is never taken for gone', async (w, directory) => {
  const [earlier] = binIds(w);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
  await halfBack(w, entry.id);
  // A crash between writing the list and removing the files: the entry is still there, so it is not over.
  await writeFile(list(directory), JSON.stringify({ version: 1, over: { [entry.id]: [earlier] } }));
  await restart(w, directory);
  assert.ok(binIds(w).includes(earlier!));
  await w.stores.bin.remove(earlier!, true);
  assert.deepEqual((await restoreCharacterEntry(entry.id, ports(w))).failed, []);
  assert.deepEqual(binIds(w), [earlier], 'it was never deleted: it comes back with her');

  const again = await recycleCharacter(w.doomed, w.doomedName, true, ports(w)); await w.flush();
  for (const text of ['{', '[]', '{"version":2,"over":{}}', JSON.stringify({ version: 1, over: { [again.entry.id]: 'x', nonsense: [earlier] } })]) {
    await writeFile(list(directory), text);
    await restart(w, directory);
    assert.deepEqual(binIds(w), [again.entry.id], text);
  }
  assert.deepEqual((await restoreCharacterEntry(again.entry.id, ports(w))).failed, []);
  assert.deepEqual(binIds(w), [earlier]);
});

inWorld('with no deleted character waiting, nothing is written down; when her entry runs out, its ids go too', async (w, directory) => {
  const has = async () => (await readdir(path.join(directory, 'recycle-bin'))).includes('over.json');
  const put = async () => (await w.stores.bin.put({ characterId: w.doomed, characterName: '阿澄', part: 'listen-note', count: 1, label: '一' }, { kind: 'listen-note' })).id;
  await w.stores.bin.deleteForGood(await put());
  assert.equal(await has(), false);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
  await halfBack(w, entry.id);
  await w.stores.bin.deleteForGood(binIds(w).find(id => id !== entry.id)!);
  assert.equal(await has(), true);
  await restart(w, directory, () => Date.now() + 40 * DAY);
  assert.equal(await has(), false);
});

inWorld('C-816 #5: an unreadable carrier does not retire its permanent marker on restart', async (w, directory) => {
  const [earlier] = binIds(w);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
  await halfBack(w, entry.id);
  await w.stores.bin.deleteForGood(earlier!);
  const before = await readFile(list(directory));
  const file = path.join(directory, 'recycle-bin', recycleCharacterFolder(w.doomed), entry.id + '.json');
  await rename(file, file + '.held');
  await mkdir(file);
  try {
    await restart(w, directory);
    assert.ok(!binIds(w).includes(entry.id));
    assert.equal(await w.stores.bin.purge(), 0);
    assert.deepEqual(await readFile(list(directory)), before);
  } finally { await rm(file, { recursive: true }); await rename(file + '.held', file); }
  await restart(w, directory);
  assert.deepEqual((await restoreCharacterEntry(entry.id, ports(w))).failed, []);
  assert.ok(!binIds(w).includes(earlier!), 'a later retry cannot bring back what was permanently deleted');
  await assert.rejects(readFile(list(directory)), { code: 'ENOENT' });
});

async function mustSucceed<T>(operation: Promise<T>, reason: string): Promise<T> {
  let result!: T;
  await assert.doesNotReject(async () => { result = await operation; }, reason);
  return result;
}

async function expectMarkers(directory: string, expected: unknown, reason: string): Promise<void> {
  assert.ok((await readdir(path.dirname(list(directory)))).includes('over.json'), reason);
  assert.deepEqual(JSON.parse(await readFile(list(directory), 'utf8')), expected, reason);
}

const stale = '33333333-3333-4333-8333-333333333333';
const spare = '44444444-4444-4444-8444-444444444444';
const summaryFile = (dir: string, who: string, id: string) => path.join(dir, 'recycle-bin', recycleCharacterFolder(who), id + '.json');

for (const held of [true, false]) {
  inWorld('C-818 #5: real restore and deletion beside another unavailable summary, held=' + held, async (w, directory) => {
    const [id] = binIds(w);
    const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
    const other = w.stores.bin.summaries(w.kept)[0]!;
    const file = summaryFile(directory, w.kept, other.id);
    await rename(file, file + '.saved');
    if (held) await mkdir(file); else await writeFile(file, '{');
    const old = { version: 1, over: { [stale]: [spare] } };
    await writeFile(list(directory), JSON.stringify(old));
    await restart(w, directory);
    const bin = w.stores.bin;
    assert.deepEqual((await mustSucceed(restoreCharacterEntry(entry.id, ports(w)), 'the available character must be restored without a read error')).failed, []);
    assert.ok(binIds(w).includes(id!));
    await bin.deleteForGood(id!);
    assert.ok(!binIds(w).includes(id!));
    if (held) {
      await expectMarkers(directory, old, 'an incomplete scan must not retire existing deletion markers');
      await assert.rejects(bin.setRetentionDays(3), /有些内容现在读不到，到期清理已暂停，保留天数没有改/);
    } else {
      await assert.rejects(readFile(list(directory)), { code: 'ENOENT' });
      assert.equal(await bin.setRetentionDays(3), 3);
      assert.equal(await readFile(file, 'utf8'), '{');
    }
    await rm(file, { recursive: true }); await rename(file + '.saved', file);
    assert.equal((await mustSucceed(bin.read(other.id), 'finding the recovered summary must succeed without a restart')).summary.id, other.id, 'find back rechecks without a restart');
  });

  inWorld('C-818 #5: a carrier becomes unreadable after loading but before permanent deletion, held=' + held, async (w, directory) => {
    const [id] = binIds(w);
    const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
    await halfBack(w, entry.id);
    const file = summaryFile(directory, w.doomed, entry.id);
    await rename(file, file + '.saved');
    if (held) await mkdir(file); else await writeFile(file, '{');
    await w.stores.bin.deleteForGood(id!);
    assert.ok(!binIds(w).includes(entry.id), 'delete rechecks the list');
    const marker = { version: 1, over: { [entry.id]: [id] } };
    await expectMarkers(directory, marker, 'ending a readable item must record its possible carrier even when the carrier cannot be read');
    await restart(w, directory);
    await expectMarkers(directory, marker, 'restarting must preserve the marker for the unknown carrier');
    await rm(file, { recursive: true }); await rename(file + '.saved', file);
    assert.deepEqual((await mustSucceed(restoreCharacterEntry(entry.id, ports(w)), 'the available character must be restored without a read error')).failed, []);
    assert.ok(!binIds(w).includes(id!));
    await assert.rejects(readFile(list(directory)), { code: 'ENOENT' });
  });

  inWorld('C-818 #5: expiry and adopting a carried copy, held=' + held, async (w, directory) => {
    const raw = (await w.stores.bin.rawEntries(w.kept)).map(row => row.raw);
    const other = w.stores.bin.summaries(w.kept)[0]!;
    const file = summaryFile(directory, w.kept, other.id);
    let now = Date.now();
    const bin = new MemoryRecycleBin(directory, () => now);
    await bin.load();
    await rename(file, file + '.saved');
    if (held) await mkdir(file); else await writeFile(file, '{');
    const data = summaryFile(directory, w.kept, other.id + '.data');
    const savedData = await readFile(data);
    assert.equal(await mustSucceed(bin.adoptRaw(w.kept, raw), 'skip the occupied or damaged summary without attempting to overwrite it'), 0);
    assert.deepEqual(await readFile(data), savedData, 'the original data paired with the summary must stay intact');
    assert.equal(await bin.settled(w.kept, raw), false);
    if (held) assert.ok((await readdir(file)).length === 0);
    else assert.equal(await readFile(file, 'utf8'), '{');
    let finalized = 0;
    bin.finalize = async () => { finalized++; };
    now += 40 * DAY;
    const count = bin.summaries().length;
    assert.ok(count > 0);
    assert.equal(await bin.purge(), held ? 0 : count);
    await bin.load();
    assert.equal(finalized, held ? 0 : count);
    assert.equal(bin.summaries().length, held ? count : 0);
    await rm(file, { recursive: true }); await rename(file + '.saved', file);
    assert.equal(await bin.purge(), (held ? count : 0) + 1);
    assert.deepEqual(bin.summaries(), []);
  });
}

inWorld('C-818 #5: a temporarily blocked character folder cannot be overwritten by a carried copy', async (w, directory) => {
  const raw = (await w.stores.bin.rawEntries(w.kept)).map(row => row.raw);
  assert.ok(raw.length);
  const folder = path.join(directory, 'recycle-bin', recycleCharacterFolder(w.kept));
  const io = w.stores.bin as unknown as { namesIn(name: string): Promise<string[]> };
  const names = io.namesIn;
  const files = await readdir(folder);
  io.namesIn = name => name === path.basename(folder) ? readdir(path.join(folder, files[0]!)) : names.call(io, name);
  assert.equal(await mustSucceed(w.stores.bin.adoptRaw(w.kept, raw), 'a blocked character folder must leave its carried copies pending'), 0);
  assert.deepEqual((await readdir(folder)).sort(), files.sort());
  io.namesIn = names;
  await w.stores.bin.load();
});

inWorld('C-818 #5: partial restart keeps a marker on disk without declaring a still-present original over', async (w, directory) => {
  const [id] = binIds(w);
  const raw = (await w.stores.bin.rawEntries(w.doomed)).map(row => row.raw);
  const file = summaryFile(directory, w.doomed, id!);
  await writeFile(list(directory), JSON.stringify({ version: 1, over: { [stale]: [id] } }));
  await rename(file, file + '.saved'); await mkdir(file);
  await restart(w, directory);
  const bin = w.stores.bin;
  assert.equal(await bin.settled(w.doomed, raw), false);
  await rm(file, { recursive: true }); await rename(file + '.saved', file);
  assert.equal((await mustSucceed(bin.read(id!), 'recovered original must be readable before removing it')).summary.id, id);
  await bin.remove(id!, true);
  assert.equal(await bin.adoptRaw(w.doomed, raw), 1);
});

inWorld('C-818 #5: blocked root leaves the carried copy pending', async (w, directory) => {
  const bin = w.stores.bin, root = bin.directory;
  const raw = (await bin.rawEntries(w.doomed)).map(row => row.raw);
  await rename(root, root + '.saved'); await writeFile(root, 'held');
  assert.equal(await mustSucceed(bin.adoptRaw(w.doomed, raw), 'a blocked root must leave its carried copies pending'), 0);
  assert.equal(await readFile(root, 'utf8'), 'held');
  await rm(root); await rename(root + '.saved', root); await bin.load();
});
