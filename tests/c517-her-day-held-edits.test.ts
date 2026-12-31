// 她的一天: putting ONE of her files back (or taking her days away) leaves alone what is still held of her other files
// (docs/claude/2026-12-11-deepseek-c517.md item 2). The user was told "kept, it goes into the file with the next write": it has to be in memory or on the
// disk, never in neither, and with 「允许记录」 off none of it may reach the disk on the way. Real store, real files, only the disk refusing is arranged.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HerDayCore } from '../electron/memory/her-day/core';
import { emptyLedger } from '../electron/memory/her-day/ledger';
import { defaultSettings } from '../electron/memory/her-day/settings';
import { HER_DAY_FOLDER, HerDayStore, type HerDayFileKind } from '../electron/memory/her-day/store';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { herDayDaysPort } from '../electron/memory/recycle/her-day-part';
import type { ExchangePort } from '../electron/memory/recycle/one-step';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import type { HerDayRecord, HerWorldPage } from '../shared/memory/her-day/types';

const A = 'c517-held-0001';
const SUFFIX: Record<HerDayFileKind, string> = { days: '.jsonl', world: '.world.json', ledger: '.ledger.json', settings: '.settings.json' };
const day = (date: string, ...texts: string[]): HerDayRecord => ({ date, blocks: [], next: [],
  entries: texts.map((text, index) => ({ id: `e${index + 1}`, block: '', at: Date.parse(`${date}T21:00:00Z`) + index, text, source: 'evening', keep: false, tell: 'for-you', uses: [] })) });
const page = (...names: string[]): HerWorldPage => ({ items: names.map((name, index) => ({ id: `w${index + 1}`, kind: 'home', name, note: '', added: '2026-12-09', by: 'you' })) });
const texts = (store: HerDayStore) => store.days(A).flatMap(record => record.entries.map(entry => entry.text));
const names = (store: HerDayStore) => store.world(A)?.items.map(item => item.name) ?? null;

async function inFolder(run: (world: { directory: string; store: HerDayStore; disk: { refuse: Set<HerDayFileKind> }; gate: { on: boolean }; file: (kind: HerDayFileKind) => string;
  bytes: () => Record<string, string>; again: () => HerDayStore }) => Promise<void>): Promise<void> {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'c517-her-day-'));
  try {
    const disk = { refuse: new Set<HerDayFileKind>() }, gate = { on: true };
    const store = new HerDayStore(directory, { recording: () => gate.on, atomic: { platform: 'linux', rename: (async (from: Parameters<typeof rename>[0], to: Parameters<typeof rename>[1]) => {
      for (const kind of disk.refuse) if (String(to).endsWith(SUFFIX[kind])) throw Object.assign(new Error('no space (made up)'), { code: 'ENOSPC' });
      await rename(from, to);
    }) as typeof rename } });
    const folder = path.join(directory, HER_DAY_FOLDER);
    await run({ directory, store, disk, gate, file: kind => path.join(folder, `${characterKey(A)}${SUFFIX[kind]}`),
      bytes: () => Object.fromEntries(readdirSync(folder).map(name => [name, readFileSync(path.join(folder, name), 'base64')])),
      again: () => new HerDayStore(directory, { recording: () => true }) });
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
/** The bin's own way back for one file: what is there goes, its copy is written. */
const back = (store: HerDayStore, file: string, kind: HerDayFileKind, copy: string) => store.putFileBack(A, kind, swap => swap(async () => { writeFileSync(file, copy); }));

test('her world page comes back from the bin while an edit of her days is still held: the edit is there, and the next write puts it into the file', () => inFolder(async ({ store, disk, file, again }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('world'), 'utf8');
  await store.putWorld(A, page());
  disk.refuse.add('days');
  assert.equal(await store.writeDays(A, [day('2026-12-09', '改过的一句')]), 'kept', 'fixture: the disk did not take the edit');
  await back(store, file('world'), 'world', copy);
  assert.deepEqual([names(store), texts(store), store.waiting(A)], [['带窗台的小屋'], ['改过的一句'], true]);
  disk.refuse.clear();
  assert.equal(await store.flushWaiting(A), 'stored');
  assert.deepEqual([texts(again()), names(again())], [['改过的一句'], ['带窗台的小屋']]);
}));

test('「允许记录」 is off when her world page comes back: not one byte of the held edit is written, it stays held and goes out when recording is on again', () => inFolder(async ({ store, disk, gate, file, bytes, again }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('world'), 'utf8');
  await store.putWorld(A, page());
  disk.refuse.add('days');
  await store.writeDays(A, [day('2026-12-09', '改过的一句')]);
  disk.refuse.clear(); gate.on = false;
  const before = bytes();
  await back(store, file('world'), 'world', copy);
  const world = path.basename(file('world'));
  assert.deepEqual(bytes(), { ...before, [world]: Buffer.from(copy).toString('base64') }, 'only the page that came back changed');
  assert.deepEqual([texts(store), store.waiting(A)], [['改过的一句'], true]);
  gate.on = true;
  assert.equal(await store.flushWaiting(A), 'stored');
  assert.deepEqual(texts(again()), ['改过的一句']);
}));

test('the file that comes back has a held edit of its own: written first with recording on; with it off nothing is swapped, nothing is written, the edit stays', () => inFolder(async ({ store, disk, gate, file, bytes }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('world'), 'utf8');
  disk.refuse.add('world');
  assert.equal(await store.writeWorld(A, page('刚改的名字')), 'kept');
  disk.refuse.clear(); gate.on = false;
  const before = bytes();
  let stepped = false;
  await assert.rejects(store.putFileBack(A, 'world', async swap => { stepped = true; await swap(async () => { writeFileSync(file('world'), copy); }); }), /没有在记录/u);
  assert.deepEqual([stepped, bytes(), names(store), store.waiting(A)], [false, before, ['刚改的名字'], true]);
  gate.on = true;
  let taken = '';
  await store.putFileBack(A, 'world', async swap => { taken = readFileSync(file('world'), 'utf8'); await swap(async () => { writeFileSync(file('world'), copy); }); });
  assert.match(taken, /刚改的名字/u, 'the copy that goes into the bin holds the edit');
  assert.deepEqual([names(store), store.waiting(A)], [['带窗台的小屋'], false]);
}));

test('her own switch is off when the page comes back: the same as with 「允许记录」 off', () => inFolder(async ({ store, disk, file, bytes }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('world'), 'utf8');
  disk.refuse.add('world');
  await store.writeWorld(A, page('刚改的名字'));
  disk.refuse.clear();
  assert.equal(await store.writeSettings(A, { ...defaultSettings(), on: false }), 'stored');
  const before = bytes();
  await assert.rejects(back(store, file('world'), 'world', copy), /没有在记录/u);
  assert.deepEqual([bytes(), names(store)], [before, ['刚改的名字']]);
}));

test('her days come back while an edit of her page and her switch are still held: both stay', () => inFolder(async ({ store, disk, file, again }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('days'), 'utf8');
  await store.putDays(A, [day('2026-12-09', '后来的一句')]);
  disk.refuse.add('world'); disk.refuse.add('settings');
  await store.writeWorld(A, page('刚改的名字'));
  assert.equal(await store.noteWorldTry(A, '2026-12-10', 1), 'kept');
  await back(store, file('days'), 'days', copy);
  assert.deepEqual([texts(store), names(store), store.settings(A).worldTries], [['原来的一句'], ['刚改的名字'], [{ date: '2026-12-10', count: 1, lastAt: 1 }]]);
  disk.refuse.clear();
  await store.flushWaiting(A);
  assert.deepEqual([names(again()), again().settings(A).worldTries], [['刚改的名字'], [{ date: '2026-12-10', count: 1, lastAt: 1 }]]);
}));

test('her days are removed (and put back) while an edit of her world page is still held: the page is her own and stays', () => inFolder(async ({ store, disk, file, again }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = readFileSync(file('days'), 'utf8');
  disk.refuse.add('world');
  await store.writeWorld(A, page('刚改的名字'));
  await store.clearDays(A);
  assert.deepEqual([texts(store), names(store), existsSync(file('days'))], [[], ['刚改的名字'], false]);
  await store.restore(A, 'days', async () => { writeFileSync(file('days'), copy); });
  assert.deepEqual([texts(store), names(store), store.waiting(A)], [['原来的一句'], ['刚改的名字'], true]);
  disk.refuse.clear();
  await store.flushWaiting(A);
  assert.deepEqual(names(again()), ['刚改的名字']);
}));

test('an edit of her days is dropped with the days the user deleted: it is not held on and written back', () => inFolder(async ({ store, disk, file }) => {
  await store.putDays(A, [day('2026-12-09', '原来的一句')]);
  disk.refuse.add('days');
  await store.writeDays(A, [day('2026-12-09', '改过的一句')]);
  await store.clearDays(A);
  disk.refuse.clear();
  await store.flushWaiting(A);
  assert.deepEqual([texts(store), store.waiting(A), existsSync(file('days'))], [[], false, false]);
}));

test('a world page an earlier build kept inside the days file stays held when the days file is swapped, and is read from there when the page file goes', () => inFolder(async ({ store, disk, file, again, directory }) => {
  await store.putDays(A, [day('2026-12-01', '占个文件夹')]);
  writeFileSync(file('days'), `${serializeDay(day('2026-12-09', '旧版的一天'))}\n${serializeWorld(page('旧版的家'))}\n`);
  const old = new HerDayStore(directory, { recording: () => true });
  assert.deepEqual(names(old), ['旧版的家']);
  await back(old, file('days'), 'days', `${serializeDay(day('2026-12-08', '换回来的一天'))}\n`);
  assert.deepEqual([texts(old), names(old)], [['换回来的一天'], ['旧版的家']], 'only the days changed');
  assert.equal(await old.flushWaiting(A), 'stored');
  assert.deepEqual(names(again()), ['旧版的家'], 'and the page is in its own file now');
  writeFileSync(file('days'), `${serializeDay(day('2026-12-09', '旧版的一天'))}\n${serializeWorld(page('旧版的家'))}\n`);
  await assert.rejects(old.putFileBack(A, 'world', swap => swap(async () => { throw new Error('the copy could not be written'); })), /could not be written/u);
  assert.deepEqual(names(old), ['旧版的家'], 'as a fresh start would read it');
  disk.refuse.clear();
}));

test('one entry comes back into its day: with the gate closed only that is written; a held change of her days from before refuses it', () => inFolder(async ({ store, disk, gate, file, again }) => {
  const whole = day('2026-12-09', '第一句', '第二句'), without: HerDayRecord = { ...whole, entries: [whole.entries[0]!] };
  await store.putDays(A, [without], page('带窗台的小屋'));
  disk.refuse.add('world');
  await store.writeWorld(A, page('刚改的名字'));
  disk.refuse.clear(); gate.on = false;
  assert.equal(await store.putEntryBack(A, '2026-12-09', whole.entries[1]!), 'restored');
  assert.deepEqual([texts(again()), names(again())], [['第一句', '第二句'], ['带窗台的小屋']], 'the page edit stayed in memory');
  assert.deepEqual(names(store), ['刚改的名字']);

  gate.on = true; disk.refuse.add('days');
  await store.writeDays(A, [{ ...without, entries: [{ ...without.entries[0]!, text: '改过的第一句' }] }]);
  disk.refuse.clear(); gate.on = false;
  const before = readFileSync(file('days'), 'utf8');
  await assert.rejects(store.putEntryBack(A, '2026-12-09', whole.entries[1]!), /没有在记录/u);
  assert.deepEqual([readFileSync(file('days'), 'utf8'), texts(store)], [before, ['改过的第一句']]);
}));

test('one entry comes back, the gate is closed and the disk refuses: the next try writes it instead of finding it already there', () => inFolder(async ({ store, disk, gate, again }) => {
  const whole = day('2026-12-09', '第一句', '第二句');
  await store.putDays(A, [{ ...whole, entries: [whole.entries[0]!] }]);
  gate.on = false; disk.refuse.add('days');
  await assert.rejects(store.putEntryBack(A, '2026-12-09', whole.entries[1]!), /写盘没成功/u);
  disk.refuse.clear();
  assert.equal(await store.putEntryBack(A, '2026-12-09', whole.entries[1]!), 'restored');
  assert.deepEqual(texts(again()), ['第一句', '第二句']);
}));

test('her page comes back: the time she was with the user since the last write of the ledger is still known', () => inFolder(async ({ store, file }) => {
  await store.putDays(A, [day('2026-12-09', '一天')], page('带窗台的小屋'));
  await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 1, kind: 'chat' }] });
  const core = new HerDayCore({ store } as ConstructorParameters<typeof HerDayCore>[0]);
  const working = core.ledger(A);
  working.interactions.push({ at: 2, kind: 'pat' });
  await back(store, file('world'), 'world', readFileSync(file('world'), 'utf8'));
  assert.equal(core.ledger(A), working, 'the working ledger is the same one');
  await back(store, file('ledger'), 'ledger', readFileSync(file('ledger'), 'utf8'));
  assert.notEqual(core.ledger(A), working, 'her ledger itself put back: read again');
}));

// Her days and ledger as they ride in a whole 「画像和日记」 entry (recycle/her-day-part.ts, docs/claude/2026-12-11-profile-restore-one-step.md): the same two promises.
const SCOPE = { characterId: A, providerScope: 'claude:made-up' };
const asRode = (directory: string, store: HerDayStore) => herDayDaysPort(() => directory, () => store);

test('a whole entry comes back while an edit of her page and her switch cannot be written: it goes through, and both edits stay held', () => inFolder(async ({ directory, store, disk, again }) => {
  const port = asRode(directory, store);
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋'));
  const copy = await port.look(SCOPE);
  await store.putDays(A, [day('2026-12-09', '后来的一句')]);
  disk.refuse.add('world'); disk.refuse.add('settings');
  await store.writeWorld(A, page('刚改的名字')); await store.noteWorldTry(A, '2026-12-10', 1);
  assert.equal((await port.exchange(SCOPE, await port.look(SCOPE), copy)).done, true);
  assert.deepEqual([texts(store), names(store), store.settings(A).worldTries?.length], [['原来的一句'], ['刚改的名字'], 1]);
  assert.equal((await port.exchange(SCOPE, copy, null)).done, true, 'deleted: the same');
  assert.deepEqual([texts(store), names(store), store.settings(A).worldTries?.length], [[], ['刚改的名字'], 1]);
  disk.refuse.clear();
  await store.flushWaiting(A);
  assert.deepEqual([names(again()), again().settings(A).worldTries?.length], [['刚改的名字'], 1]);
}));

test('「允许记录」 is off: the user still finds back and deletes a whole entry, and not one held byte is written; only an edit of the days that would be replaced refuses it', () => inFolder(async ({ directory, store, disk, gate, bytes, file }) => {
  const port = asRode(directory, store), core = new HerDayCore({ store } as ConstructorParameters<typeof HerDayCore>[0]);
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋')); await store.putLedger(A, emptyLedger());
  const copy = await port.look(SCOPE) as { files: Record<string, string> };
  await store.putDays(A, [day('2026-12-09', '后来的一句')]);
  disk.refuse.add('world'); disk.refuse.add('ledger');
  await store.writeWorld(A, page('刚改的名字'));
  assert.equal(await store.writeLedger(A, { ...emptyLedger(), interactions: [{ at: 1, kind: 'chat' }] }), 'kept');
  core.ledger(A).interactions.push({ at: 2, kind: 'pat' }); core.changed(A, 2);
  disk.refuse.clear(); gate.on = false;
  const pageBytes = bytes()[path.basename(file('world'))];
  const now = await port.look(SCOPE) as typeof copy;
  assert.equal((await port.exchange(SCOPE, now, copy)).done, true, 'found back: a ledger only in memory does not stand in the way');
  const all = Object.fromEntries(Object.entries(copy.files).map(([rel, base64]) => [path.basename(rel), base64]));
  assert.deepEqual(bytes(), { ...all, [path.basename(file('world'))]: pageBytes }, 'the copy, and nothing of what was held');
  assert.deepEqual(names(store), ['刚改的名字']);

  gate.on = true; disk.refuse.add('days');
  await store.writeDays(A, [day('2026-12-09', '没写进去的一句')]);
  disk.refuse.clear(); gate.on = false;
  const before = bytes();
  await assert.rejects(port.exchange(SCOPE, await port.look(SCOPE), now), /没有在记录.*打开记录以后再试/u);
  assert.deepEqual([bytes(), texts(store)], [before, ['没写进去的一句']]);
  assert.equal((await port.exchange(SCOPE, await port.look(SCOPE), null)).done, true, 'deleting goes on');
  assert.deepEqual([texts(store), Object.keys(bytes())], [[], [path.basename(file('world'))]]);
  assert.equal(bytes()[path.basename(file('world'))], before[path.basename(file('world'))]);
}));

test('a page an earlier build kept inside the days file, 「允许记录」 off: it is in its own file before the days file is replaced, as the disk had it', () => inFolder(async ({ directory, store, disk, gate, file, again }) => {
  await store.putDays(A, [day('2026-12-01', '占个文件夹')]);
  const old = `${serializeDay(day('2026-12-09', '旧版的一天'))}\n${serializeWorld(page('旧版的家'))}\n`, plain = `${serializeDay(day('2026-12-08', '换回来的一天'))}\n`;
  for (const swap of ['file', 'entry'] as const) {
    rmSync(file('world'), { force: true }); writeFileSync(file('days'), old);
    gate.on = true; await store.reload(A); disk.refuse.add('world');
    assert.equal(await store.writeWorld(A, page('改过的家')), 'kept');
    disk.refuse.clear(); gate.on = false;
    if (swap === 'file') await back(store, file('days'), 'days', plain);
    else {
      const port = asRode(directory, store), here = await port.look(SCOPE) as { files: Record<string, string> };
      assert.equal((await port.exchange(SCOPE, here, { ...here, files: { [Object.keys(here.files)[0]!]: Buffer.from(plain).toString('base64') } })).done, true);
    }
    assert.deepEqual([texts(again()), names(again()), names(store), store.waiting(A)], [['换回来的一天'], ['旧版的家'], ['改过的家'], true], swap);
  }
}));

test('the whole character deleted and found back with 「允许记录」 off: her files go and come back byte for byte, and nothing that was only held is written or kept in the bin', () => inFolder(async ({ directory, store, disk, gate, file, bytes }) => {
  const port = recycleRegistry({ profileDirectory: directory, herDay: store } as never)['her-day'] as unknown as ExchangePort<string>;
  await store.putDays(A, [day('2026-12-09', '原来的一句')], page('带窗台的小屋')); await store.putLedger(A, emptyLedger());
  disk.refuse.add('days'); disk.refuse.add('world');
  await store.writeDays(A, [day('2026-12-09', '没写进去的一句')]); await store.writeWorld(A, page('没写进去的家'));
  disk.refuse.clear(); gate.on = false;
  const before = bytes(), copy = await port.look(A);
  assert.deepEqual(bytes(), before, 'looking writes nothing');
  assert.equal((await port.exchange(A, copy, null)).done, true, 'the user\'s deletion goes on');
  assert.deepEqual([bytes(), texts(store), names(store), store.waiting(A)], [{}, [], null, false], 'the held edits go with her: they were part of what was deleted');
  assert.equal((await port.exchange(A, null, copy)).done, true);
  assert.deepEqual([bytes(), texts(store), names(store)], [before, ['原来的一句'], ['带窗台的小屋']]);
  // A page an earlier build kept inside the days file goes with it, as it is: the deletion writes no file of its own for it first.
  writeFileSync(file('days'), `${serializeDay(day('2026-12-09', '旧版的一天'))}\n${serializeWorld(page('旧版的家'))}\n`); rmSync(file('world'));
  await store.reload(A);
  const old = await port.look(A);
  assert.deepEqual([(await port.exchange(A, old, null)).done, bytes()], [true, {}]);
}));
