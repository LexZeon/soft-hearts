// C821: real bin and host over synthetic pairs. The directory occupying a summary makes readFile fail without changing permissions.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin, recycleCharacterFolder } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost } from '../electron/memory/recycle-wiring';

const DAY = 86_400_000, who = 'synthetic-bin';
async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bin-press-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let now = Date.UTC(2026, 0, 1);
  const bin = new MemoryRecycleBin(root, () => now);
  await bin.load();
  const restores: string[] = [];
  const host = createRecycleHost({ bin, stores: () => ({ profileDirectory: root, bin }) as never, currentScope: () => null,
    characterName: () => 'A', providerScopes: () => [], cardExists: () => true,
    restoreMemoryPart: async id => { restores.push(id); await bin.read(id); await bin.remove(id); }, change: (_kind, _id, run) => run() });
  const dir = path.join(bin.directory, recycleCharacterFolder(who));
  const put = async () => (await bin.put({ characterId: who, characterName: 'A', part: 'chat', count: 1, label: 'fixture' }, { fixture: true })).id;
  const small = (id: string) => path.join(dir, id + '.json');
  const hold = async (id: string) => {
    const file = small(id);
    await rename(file, file + '.saved'); await mkdir(file);
    return async () => { await rm(file, { recursive: true }); await rename(file + '.saved', file); };
  };
  return { bin, host, put, hold, small, dir, restores, age: () => { now += 400 * DAY; } };
}

test('a held item is not gone; both buttons recheck it, damage and confirmed absence say different things', async t => {
  const { host, bin, put, hold, small } = await fixture(t);
  const id = await put(), other = await put(), release = await hold(id);
  const busy = { message: '这一项现在读不到，东西还在，过一会儿再试。' };
  await assert.rejects(host.deleteForGood(id), busy);
  await assert.rejects(host.restore(id), busy);
  await assert.rejects(host.deleteForGood(id), busy);
  await assert.rejects(bin.read(id), busy);
  await assert.doesNotReject(host.deleteForGood(other), 'an available item can still be deleted');
  await assert.rejects(host.restore(other), { message: '回收站里没有这一项（可能已经找回或到期清理了）。' });
  await release();
  await assert.doesNotReject(host.restore(id), 'a press must find the released summary without a restart');
  assert.deepEqual(bin.summaries(), []);
  const bad = await put();
  await writeFile(small(bad), '{');
  await assert.rejects(host.deleteForGood(bad), { message: '回收站里这一项的数据不完整，原文件已保留。' });
  assert.equal(await readFile(small(bad), 'utf8'), '{');
});

test('expiry paused: retain and list the real pair, explain why and allow explicit deletion', async t => {
  const { host, bin, put, hold, dir, age, restores } = await fixture(t);
  const blocker = await put(), id = await put(), release = await hold(blocker);
  const paths = [id + '.json', id + '.data.json'];
  const bytes = async () => Promise.all(paths.map(file => readFile(path.join(dir, file))));
  const before = await bytes();
  age(); await bin.load();
  assert.equal(await bin.purge(), 0);
  assert.deepEqual(host.view().entries.map(item => item.id), [id]);
  await assert.rejects(host.setDays(3), { message: '回收站里有些内容现在读不到，到期清理已暂停，保留天数没有改。请过一会儿再试。' });
  await assert.rejects(host.restore(id), { message: '这一项已到期，不能找回。回收站里有些内容现在读不到，到期清理已暂停，这一项还在。' });
  await assert.rejects(bin.read(id), { message: '这一项已到期，不能找回。回收站里有些内容现在读不到，到期清理已暂停，这一项还在。' });
  assert.deepEqual(restores, [], 'expired entries must not be handed to the restorer');
  const names = await readdir(dir);
  assert.ok(paths.every(file => names.includes(file)), 'both files remain on disk while cleanup is paused');
  assert.deepEqual(await bytes(), before);
  await assert.doesNotReject(host.deleteForGood(id), 'expired but retained entries can still be explicitly deleted');
  assert.deepEqual(host.view().entries, []);
  const after = await readdir(dir);
  assert.ok(paths.every(file => !after.includes(file)));
  await release();
  assert.equal(await bin.purge(), 1);
});

test('expired and not yet swept is not gone', async t => {
  const { host, put, age } = await fixture(t);
  const id = await put(); age();
  await assert.rejects(host.restore(id), { message: '这一项已到期，不能找回，还没清理。' });
});

test('a directory read error cannot confirm absence; the next delete retries the directory', async t => {
  const { bin, host, put, small } = await fixture(t);
  const id = await put();
  const io = bin as unknown as { namesIn(name: string): Promise<string[]> }, names = io.namesIn;
  io.namesIn = () => readdir(small(id));
  await bin.load();
  await assert.rejects(host.restore(id), { message: '回收站里有些内容现在读不到，暂时无法确认这一项还在不在。请过一会儿再试。' });
  io.namesIn = names;
  await assert.doesNotReject(host.deleteForGood(id), 'the owner becomes visible on the next press');
  assert.deepEqual(bin.summaries(), []);
});

test('a dotless ordinary file cannot pause cleanup, change retention or become a destination', async t => {
  const { bin, put, dir, age } = await fixture(t);
  await put();
  const raw = (await bin.rawEntries(who)).map(row => row.raw);
  const stray = path.join(bin.directory, 'stray');
  await writeFile(stray, 'leave me');
  age();
  assert.equal(await bin.purge(), 1);
  await assert.doesNotReject(bin.setRetentionDays(3));
  assert.equal(bin.retentionDays, 3);
  assert.equal(await readFile(stray, 'utf8'), 'leave me');
  await rename(dir, dir + '.saved'); await writeFile(dir, 'occupied');
  let adopted = -1;
  await assert.doesNotReject(async () => { adopted = await bin.adoptRaw(who, raw); }, 'skip a non-directory destination');
  assert.equal(adopted, 0);
  assert.equal(await readFile(dir, 'utf8'), 'occupied');
});
