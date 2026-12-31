// 她的一天 (I-287 step 1, the page): the three deletions of the page through the REAL recycle bin (electron/memory/recycle-wiring.ts RecycleHost.recycled and its restore), on real files in a temporary
// folder: the page asks, the bin keeps the thing whole, the page shows it gone, and 「找回」 puts it back exactly. The order (bin first, then the removal) is tests/her-day-page-actions.test.ts's.
// Made-up data only (tests/helpers/i144-world.ts).
import assert from 'node:assert/strict';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createRecycleHost, type RecycleHost } from '../electron/memory/recycle-wiring';
import { takeHerDayEntry, takeHerDayFile, takeHerDayWorld } from '../electron/memory/recycle/her-day-items-wiring';
import { HerDayHost } from '../electron/memory/her-day/host';
import { HerDayStore } from '../electron/memory/her-day/store';
import { createPageActions, type PageActions } from '../electron/memory/her-day/page-actions';
import { characterKey } from '../electron/memory/memory-keywords/store';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { withDirectory, world, type World } from './helpers/i144-world';

const DATE = '2026-11-14';

function binHost(w: World): RecycleHost {
  return createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: id => (id === w.doomed ? '阿澄' : '小桃'),
    providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
    change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
}

function pageOver(w: World, host: RecycleHost): { actions: PageActions; day: HerDayHost } {
  const day = new HerDayHost({ store: w.stores.herDay as never, currentCharacter: () => w.kept, characterExists: () => true, herOnScreen: () => true, power: () => null,
    lifeLog: () => [], lastStop: () => null, card: () => null, looksLikeNote: () => false });
  const actions = createPageActions({
    host: day, bin: { recycled: (take, remove, removed) => host.recycled(take as never, remove, removed) },
    takeEntry: (id, date, entryId) => takeHerDayEntry(w.stores, id, date, entryId), takeFile: (id, kind) => takeHerDayFile(w.stores, id, kind), takeWorld: id => takeHerDayWorld(w.stores, id),
    shown: () => true, writingFor: () => null, regenerate: async () => ({ ok: false, why: 'failed' }),
  });
  return { actions, day };
}
const rel = (w: World, name: string) => path.join(w.directory, 'her-day', `${characterKey(w.kept)}.${name}`);

test('an edited entry with optional fields returns unchanged after reloading the on-disk day', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = binHost(w), { actions, day } = pageOver(w, host);
    const record = day.core.store.day(w.kept, DATE)!;
    const entry = { ...record.entries[0]!, keep: true, uses: ['w1'], adds: { kind: 'place' as const, name: '木屋', note: '有窗' }, edited: 23 };
    assert.ok(await day.core.store.putDays(w.kept, [{ ...record, entries: [entry] }]));
    await day.core.store.reload(w.kept);
    assert.deepEqual(day.core.store.day(w.kept, DATE)?.entries, [entry]);
    assert.ok((await actions.change({ kind: 'delete-entry', characterId: w.kept, date: DATE, entryId: entry.id, expected: entry })).ok);
    const deleted = w.stores.bin.summaries(w.kept).find(item => item.part === 'her-day-entry')!;
    await host.restore(deleted.id);
    await day.core.store.reload(w.kept);
    assert.deepEqual(day.core.store.day(w.kept, DATE), { ...record, entries: [entry] });
  } finally { await w.dispose(); }
}));

test('a user edit saved while 「找回」 is putting her world page back is never lost: it waits, and is then made on the page that came back', async t => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = binHost(w), { actions, day } = pageOver(w, host);
    const item = actions.read(w.kept).page!.world!.items[0]!;
    assert.ok((await actions.change({ kind: 'world-remove', characterId: w.kept, itemId: item.id })).ok);
    const after = await readFile(rel(w, 'world.json'));
    const deleted = w.stores.bin.summaries(w.kept).find(entry => entry.part === 'her-day-file')!;
    // The edit is asked for at the worst moment: the page in place has been copied for the bin, and the old one is not back yet. Given time to be saved there if it can be.
    const bin = w.stores.bin, put = bin.put.bind(bin);
    let edit: ReturnType<HerDayHost['userSetWorldItem']> | undefined;
    const observe = t.mock.method(bin, 'put', async (...args: Parameters<typeof put>) => {
      const entry = await put(...args);
      edit = day.userSetWorldItem(w.kept, { kind: 'place', name: '蓝色小屋', note: '周一添的' });
      await Promise.race([edit, new Promise(resolve => setTimeout(resolve, 300))]);
      return entry;
    });
    const outcome = await host.restore(deleted.id);
    observe.mock.restore();
    assert.ok(edit, 'the restore put the page in place into the bin first');
    const saved = await edit;
    assert.deepEqual([saved.ok, saved.ok && saved.stored], [true, true], 'the user was told it is saved');
    await day.core.store.reload(w.kept);
    const names = actions.read(w.kept).page!.world!.items.map(i => i.name);
    assert.ok(names.includes('蓝色小屋'), `what was said to be saved is on the page: ${names}`);
    assert.ok(names.includes(item.name), 'and so is the item found back');
    const displaced = (await bin.read(outcome.replaced!.id)).data as { files: { files: Record<string, unknown> } };
    assert.ok(JSON.stringify(displaced.files).includes(after.toString('base64')), 'the page that was in place is in the bin, byte for byte');
  } finally { await w.dispose(); }
}));

test('an edit the disk had not taken yet is in the copy 「找回」 keeps of the page in place; while the disk still refuses nothing is swapped', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const disk = { refuses: false };
    w.stores.herDay = new HerDayStore(directory, { recording: () => true, atomic: {
      rename: async (from, to) => { if (disk.refuses) throw Object.assign(Error('no space'), { code: 'ENOSPC' }); await rename(from, to); } } });
    const host = binHost(w), { actions, day } = pageOver(w, host);
    const before = await readFile(rel(w, 'world.json'));
    assert.ok((await actions.change({ kind: 'world-remove', characterId: w.kept, itemId: actions.read(w.kept).page!.world!.items[0]!.id })).ok);
    const deleted = w.stores.bin.summaries(w.kept).find(entry => entry.part === 'her-day-file')!;
    disk.refuses = true;
    const held = await day.userSetWorldItem(w.kept, { kind: 'place', name: '蓝色小屋', note: '' });
    assert.deepEqual([held.ok, held.ok && held.stored], [true, false], 'held in memory, and said so');
    await assert.rejects(host.restore(deleted.id), /还没写进文件/u);
    assert.ok(actions.read(w.kept).page!.world!.items.some(i => i.name === '蓝色小屋'), 'still held');
    assert.deepEqual(w.stores.bin.summaries(w.kept).filter(entry => entry.part === 'her-day-file').map(entry => entry.id), [deleted.id], 'still in the bin, and no half-made copy beside it');
    disk.refuses = false;
    const { replaced } = await host.restore(deleted.id);
    assert.deepEqual(await readFile(rel(w, 'world.json')), before);
    await host.restore(replaced!.id);
    assert.ok(actions.read(w.kept).page!.world!.items.some(i => i.name === '蓝色小屋'), 'the held edit came back with the page it was made on');
  } finally { await w.dispose(); }
}));

test('deleting an entry on the page: into the bin whole (a label without her words), gone from the page, and 「找回」 puts it back in its place', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = binHost(w), { actions, day } = pageOver(w, host);
    const entry = actions.read(w.kept).page!.days.find(d => d.date === DATE)!.entries[0]!;
    const result = await actions.change({ kind: 'delete-entry', characterId: w.kept, date: DATE, entryId: entry.id, expected: structuredClone(entry) });
    assert.equal(result.ok, true);
    assert.deepEqual(day.core.store.day(w.kept, DATE)?.entries, [], 'gone from her day');
    const [kept] = w.stores.bin.summaries(w.kept).filter(item => item.part === 'her-day-entry');
    assert.ok(kept, 'the bin holds one entry');
    assert.equal(kept!.label.includes(entry.text), false, 'the label names what and when, never her words');
    await host.restore(kept!.id);
    assert.deepEqual(day.core.store.day(w.kept, DATE)?.entries, [entry], 'back in its place, as it was');
    assert.deepEqual(day.core.store.day(w.kept, DATE)?.removed ?? [], [], 'and the mark of where it was is gone');
  } finally { await w.dispose(); }
}));

test('starting a damaged file over on the page: the broken bytes are in the bin, the page is whole again, and 「找回」 brings the broken bytes back', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = binHost(w), { actions, day } = pageOver(w, host);
    const broken = Buffer.from([0x7b, 0x22, 0xc3, 0x28, 0x00, 0x0d, 0x0a]);
    await writeFile(rel(w, 'world.json'), broken); await day.core.store.reload(w.kept);
    const offered = actions.read(w.kept).page!.files.find(f => f.kind === 'world')!;
    assert.deepEqual([offered.problem, offered.startOver], ['damaged', true]);
    const result = await actions.change({ kind: 'start-over', characterId: w.kept, file: 'world' });
    assert.equal(result.ok, true);
    assert.equal(result.view.page!.files.find(f => f.kind === 'world')!.problem, null);
    const [kept] = w.stores.bin.summaries(w.kept).filter(item => item.part === 'her-day-file');
    assert.ok(kept, 'the bin holds the old file');
    await host.restore(kept!.id);
    assert.deepEqual(await readFile(rel(w, 'world.json')), broken, 'invalid UTF-8 and line endings survive byte for byte');
  } finally { await w.dispose(); }
}));

test('removing an item from her world on the page: the whole page goes into the bin first, and 「找回」 brings the page back as it was', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = binHost(w), { actions } = pageOver(w, host);
    const before = await readFile(rel(w, 'world.json'), 'utf8');
    const item = actions.read(w.kept).page!.world!.items[0]!;
    const result = await actions.change({ kind: 'world-remove', characterId: w.kept, itemId: item.id });
    assert.equal(result.ok, true);
    assert.equal(result.view.page!.world!.items.some(i => i.id === item.id), false, 'gone from the page');
    assert.notEqual(await readFile(rel(w, 'world.json'), 'utf8'), before);
    const [kept] = w.stores.bin.summaries(w.kept).filter(entry => entry.part === 'her-day-file');
    assert.ok(kept, 'the bin holds the page');
    assert.equal(kept!.label.includes(item.name), false, 'the label never names the item');
    await host.restore(kept!.id);
    assert.equal(await readFile(rel(w, 'world.json'), 'utf8'), before, 'the page as it was, byte for byte');
  } finally { await w.dispose(); }
}));

test('the page open while nothing may be recorded: starting a file over writes nothing into the real recycle bin, not even for a moment', async t => withDirectory(async directory => {
  const w = await world(directory);
  try {
    w.stores.herDay = new HerDayStore(directory, { recording: () => false });
    const put = t.mock.method(w.stores.bin, 'put'); // Observe calls and run the real disk implementation.
    const host = binHost(w), { actions } = pageOver(w, host);
    const before = await readFile(rel(w, 'jsonl'));
    const result = await actions.change({ kind: 'start-over', characterId: w.kept, file: 'days' });
    assert.equal(result.ok === false && result.why, 'off');
    assert.equal(put.mock.callCount(), 0, 'refuse before the first backup write');
    assert.deepEqual(await readFile(rel(w, 'jsonl')), before);
  } finally { await w.dispose(); }
}));
