// 她的一天 (I-287 step 1b, second batch): her world page is a file of its own (`<key>.world.json`); the rules the store keeps for it and for the other two files:
// a file that cannot be read is never written over (the world page holds what the user wrote), every write asks the gate and the clears again when its turn
// comes, an earlier build's world line in the days file is carried over without loss, and `writable` looks at all three files.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { rename } from 'node:fs/promises';
import { emptyLedger } from '../electron/memory/her-day/ledger';
import { HER_DAY_FOLDER, HerDayStore, herDayDaysFiles, herDayFiles } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import type { HerDayRecord, HerWorldPage } from '../shared/memory/her-day/types';
import { at, emptyRecord, world as fixtureWorld } from './her-day-support';

const A = 'character-aaaa-0001';
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-world-file-'));
const done = (directory: string) => { try { rmSync(directory, { recursive: true, force: true }); } catch { /* temporary */ } };
const entryDay = (date: string, text: string): HerDayRecord => ({ date, blocks: [{ kind: 'unseen', id: 'u2200', from: at(date, '22:00'), to: at(date, '23:00'), reason: 'closed' }], next: [],
  entries: [{ id: 'e1', block: 'u2200', at: at(date, '23:30'), text, source: 'return', keep: false, tell: 'private', uses: [] }] });
const fileOf = (directory: string, id: string, suffix = '.jsonl') => path.join(directory, HER_DAY_FOLDER, `${characterKey(id)}${suffix}`);
const WORLD = '.world.json', LEDGER = '.ledger.json';
const mkFolder = (directory: string) => mkdirSync(path.join(directory, HER_DAY_FOLDER), { recursive: true });
const open = (directory: string, on = true) => new HerDayStore(directory, { recording: () => on });
const mine: HerWorldPage = { items: [{ id: 'w1', kind: 'home', name: '小木屋', note: '我写的', added: '2026-12-01', by: 'you' }, { id: 'w2', kind: 'place', name: '面包店', note: '', added: '2026-12-01', by: 'card' }] };

test('her world page is a file of its own: not a line of the days file, and each file is written only when it changed', async () => {
  const directory = temp();
  try {
    const renamed: string[] = [];
    const store = new HerDayStore(directory, { recording: () => true, atomic: { platform: 'linux', rename: (async (from: Parameters<typeof rename>[0], to: Parameters<typeof rename>[1]) => { renamed.push(path.basename(String(to))); return rename(from, to); }) as typeof rename } });
    assert.deepEqual(herDayFiles(A).map(rel => path.basename(rel)), [`${characterKey(A)}.jsonl`, `${characterKey(A)}${WORLD}`, `${characterKey(A)}${LEDGER}`, `${characterKey(A)}.settings.json`, `${characterKey(A)}.earlier.jsonl`]);
    assert.deepEqual(herDayDaysFiles(A).map(rel => path.basename(rel)), [`${characterKey(A)}.jsonl`, `${characterKey(A)}${LEDGER}`, `${characterKey(A)}.earlier.jsonl`], 'the days (the earlier ones too) and the ledger, not the world page');
    assert.equal(await store.putDay(A, entryDay('2026-12-09', '一件事')), true);
    assert.equal(await store.putWorld(A, mine), true);
    assert.equal(readFileSync(fileOf(directory, A, WORLD), 'utf8'), `${serializeWorld(mine)}\n`);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('"type":"world"'), false, 'the days file has no world line');
    renamed.length = 0;
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '又一件事')), true);
    assert.deepEqual(renamed, [`${characterKey(A)}.jsonl`], 'writing a day does not rewrite her world page');
    renamed.length = 0;
    assert.equal(await store.putWorld(A, { ...mine, items: [mine.items[0]] }), true);
    assert.deepEqual(renamed, [`${characterKey(A)}${WORLD}`], 'writing her world page does not rewrite the days');
    assert.deepEqual(open(directory).world(A)?.items.map(item => item.id), ['w1']);
  } finally { done(directory); }
});

test('a world file that cannot be read is never written over: damaged, a newer app\'s, too large, a folder (and her page reads as none)', async () => {
  const cases: Array<[string, (file: string) => void]> = [
    ['all lines damaged', file => writeFileSync(file, `${JSON.stringify({ v: 1, type: 'world', items: [{ id: 'nope', kind: 'moon' }, 'x'] })}\n`)],
    ['not json', file => writeFileSync(file, '{"v":1,"type":"world","items":[{"id":"w1"')],
    ['a newer app', file => writeFileSync(file, `${JSON.stringify({ v: 99, type: 'world', items: [{ anything: 'later' }] })}\n`)],
    ['too large', file => writeFileSync(file, `${serializeWorld(mine)}\n${' '.repeat(4_100_000)}`)],
    ['a folder', file => mkdirSync(file, { recursive: true })],
  ];
  for (const [label, make] of cases) {
    const directory = temp();
    try {
      mkFolder(directory);
      make(fileOf(directory, A, WORLD));
      const before = existsSync(fileOf(directory, A, WORLD)) && !label.includes('folder') ? readFileSync(fileOf(directory, A, WORLD)) : null;
      const store = open(directory);
      assert.equal(store.world(A), null, `${label}: no page in memory`);
      assert.equal(store.writable(A), false, `${label}: not writable`);
      assert.equal(store.worldWritable(A), false);
      assert.equal(await store.putWorld(A, fixtureWorld()), false, `${label}: her world is refused`);
      assert.equal(await store.writeWorld(A, fixtureWorld()), 'blocked');
      assert.equal(await store.putDays(A, [entryDay('2026-12-09', '带着世界的一天')], fixtureWorld()), false, `${label}: a day that brings a world page with it is refused whole`);
      assert.deepEqual(store.days(A), [], `${label}: and the day is not held either`);
      assert.equal(store.world(A), null);
      if (before) assert.deepEqual(readFileSync(fileOf(directory, A, WORLD)), before, `${label}: the file is exactly as it was`);
      assert.equal(await store.putDay(A, entryDay('2026-12-09', '不带世界的一天')), true, `${label}: the days are their own file and still write`);
      if (before) assert.deepEqual(readFileSync(fileOf(directory, A, WORLD)), before, `${label}: still exactly as it was`);
    } finally { done(directory); }
  }
});

test('a world file with a good page and a later damaged line keeps the good page; the next write of the world mends the file', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    writeFileSync(fileOf(directory, A, WORLD), `${serializeWorld(mine)}\n${JSON.stringify({ v: 1, type: 'world', items: [{ id: 'bad' }] })}\n`);
    const store = open(directory);
    assert.deepEqual(store.world(A), mine);
    assert.equal(store.writable(A), true);
    assert.equal(await store.putWorld(A, mine), true);
    assert.equal(readFileSync(fileOf(directory, A, WORLD), 'utf8'), `${serializeWorld(mine)}\n`);
  } finally { done(directory); }
});

test('a page the user emptied is a valid page: it is written, read back empty, and keeps its counter', async () => {
  const directory = temp();
  try {
    const store = open(directory);
    assert.equal(await store.putWorld(A, { items: [], top: 7 }), true);
    assert.deepEqual(open(directory).world(A), { items: [], top: 7 });
    assert.equal(open(directory).writable(A), true);
  } finally { done(directory); }
});

test('the gate and the clears are asked again at the moment of the write, for her world file too', async () => {
  const directory = temp();
  try {
    let on = true;
    const store = new HerDayStore(directory, { recording: () => on });
    const first = store.writeWorld(A, mine);
    on = false; // switched off while the first is still waiting in line
    const second = store.writeWorld(A, { items: [] });
    assert.deepEqual([await first, await second], ['off', 'off'], 'both are asked when their turn comes, and the gate is closed by then');
    assert.equal(existsSync(fileOf(directory, A, WORLD)), false);
    assert.equal(store.world(A), null, 'the cache does not pretend');
    on = true;
    assert.equal(await store.putWorld(A, mine), true);
    const cleared = store.clear(A);
    const waiting = store.writeWorld(A, { items: [] });
    await cleared;
    assert.equal(await waiting, 'blocked', 'a write that waited behind a clear is refused');
    assert.equal(existsSync(fileOf(directory, A, WORLD)), false, 'her world file did not come back');
    assert.equal(store.world(A), null);
    // After a reload (the bin put the file back) a world write made from the copy before it is refused as well.
    assert.equal(await store.putWorld(A, mine), true);
    writeFileSync(fileOf(directory, A, WORLD), `${serializeWorld({ items: [mine.items[1]] })}\n`);
    const reloaded = store.reload(A);
    const stale = store.writeWorld(A, { items: [] });
    await reloaded;
    assert.equal(await stale, 'blocked');
    assert.deepEqual(store.world(A)?.items.map(item => item.id), ['w2']);
  } finally { done(directory); }
});

test('an earlier build\'s world line in the days file is read, and the next write of the world moves it into its own file', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    writeFileSync(fileOf(directory, A), `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`);
    const store = open(directory);
    assert.deepEqual(store.world(A), mine, 'read from where the earlier build kept it');
    assert.equal(existsSync(fileOf(directory, A, WORLD)), false, 'reading writes nothing');
    assert.equal(await store.putWorld(A, { ...mine, items: [mine.items[0]] }), true);
    assert.deepEqual(open(directory).world(A)?.items.map(item => item.id), ['w1'], 'now her own file is the page');
    assert.deepEqual(open(directory).days(A).map(d => d.date), ['2026-12-08']);
    assert.equal(await store.putDay(A, entryDay('2026-12-09', '新的一天')), true);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('"type":"world"'), false, 'the next write of a day no longer writes the old line back');
    assert.deepEqual(open(directory).world(A)?.items.map(item => item.id), ['w1']);
  } finally { done(directory); }
});

test('the next write of a DAY moves an old world line too (nothing is lost); if that cannot be written the line is written back with the days', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    const oldText = `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`;
    writeFileSync(fileOf(directory, A), oldText);
    let failWorld = true;
    const store = new HerDayStore(directory, { recording: () => true, atomic: { platform: 'linux', rename: (async (from: Parameters<typeof rename>[0], to: Parameters<typeof rename>[1]) => {
      if (failWorld && String(to).endsWith(WORLD)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return rename(from, to);
    }) as typeof rename } });
    assert.equal(await store.writeDays(A, [entryDay('2026-12-09', '新的一天')]), 'kept', 'the world page could not be moved: the days went, the page is held');
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('"type":"world"'), true, 'so the old line is still written with them: her page is on the disk somewhere');
    assert.deepEqual(open(directory).world(A), mine);
    failWorld = false;
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '再一天')), true, 'the next write that succeeds carries it over');
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('"type":"world"'), false);
    assert.deepEqual(open(directory).world(A), mine);
    assert.deepEqual(open(directory).days(A).map(d => d.date), ['2026-12-08', '2026-12-09', '2026-12-10']);
  } finally { done(directory); }
});

test('an old world line is superseded by a readable world file; one that cannot be read keeps the old line where it is', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    const other: HerWorldPage = { items: [mine.items[1]] };
    writeFileSync(fileOf(directory, A), `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`);
    writeFileSync(fileOf(directory, A, WORLD), `${serializeWorld(other)}\n`);
    const store = open(directory);
    assert.deepEqual(store.world(A)?.items.map(item => item.id), ['w2'], 'her own file wins');
    assert.equal(await store.putDay(A, entryDay('2026-12-09', '新的一天')), true);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('"type":"world"'), false, 'the old line is dropped once her own file is the page');
    // A world file nobody can read: the old line is the only copy of the page, and writing days must not drop it.
    const second = temp();
    try {
      mkFolder(second);
      writeFileSync(fileOf(second, A), `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`);
      mkdirSync(fileOf(second, A, WORLD), { recursive: true });
      const blocked = open(second);
      assert.equal(blocked.world(A), null);
      assert.equal(await blocked.putDay(A, entryDay('2026-12-09', '新的一天')), true);
      assert.equal(readFileSync(fileOf(second, A), 'utf8').includes('"w1"'), true, 'the only copy of her page stays in the days file');
    } finally { done(second); }
  } finally { done(directory); }
});

test('clearDays removes her days and the ledger and leaves her world page; clear removes all three', async () => {
  const directory = temp();
  try {
    const store = open(directory);
    await store.putDays(A, [entryDay('2026-12-09', '会走的一天')], mine);
    await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 1, kind: 'pat' }] });
    const told: string[] = [];
    store.onReset = id => { told.push(id); };
    const world = readFileSync(fileOf(directory, A, WORLD));
    await store.clearDays(A);
    assert.equal(existsSync(fileOf(directory, A)) || existsSync(fileOf(directory, A, LEDGER)), false);
    assert.deepEqual(readFileSync(fileOf(directory, A, WORLD)), world, 'her world file is untouched');
    assert.deepEqual(store.days(A), []);
    assert.deepEqual(store.world(A), mine);
    assert.deepEqual(told, [A]);
    await store.putDay(A, entryDay('2026-12-10', '新的'));
    await store.clear(A);
    assert.deepEqual(herDayFiles(A).filter(rel => existsSync(path.join(directory, ...rel.split('/')))), []);
  } finally { done(directory); }
});

test('a write asked for while clearDays is still waiting is refused: the days do not come back', async () => {
  const directory = temp();
  try {
    const store = open(directory);
    await store.putDays(A, [entryDay('2026-12-09', '旧的一天')], mine);
    const cleared = store.clearDays(A);
    const day = store.writeDays(A, [entryDay('2026-12-10', '清掉之后才轮到的一天')]);
    const ledger = store.writeLedger(A, { ...emptyLedger(), writtenUntil: 3 });
    await cleared;
    assert.deepEqual([await day, await ledger], ['blocked', 'blocked']);
    assert.equal(existsSync(fileOf(directory, A)) || existsSync(fileOf(directory, A, LEDGER)), false);
    assert.deepEqual(open(directory).world(A), mine, 'and her world page is still hers');
  } finally { done(directory); }
});

test('clearDays moves a world page that is only in the days file to its own file first, and does not remove the days if it cannot', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    writeFileSync(fileOf(directory, A), `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`);
    const store = open(directory);
    await store.clearDays(A);
    assert.equal(existsSync(fileOf(directory, A)), false);
    assert.deepEqual(open(directory).world(A), mine, 'her page was carried over before the days went');
  } finally { done(directory); }
  const second = temp();
  try {
    mkFolder(second);
    const text = `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${serializeWorld(mine)}\n`;
    writeFileSync(fileOf(second, A), text);
    mkdirSync(fileOf(second, A, WORLD), { recursive: true });
    await assert.rejects(() => open(second).clearDays(A));
    assert.equal(readFileSync(fileOf(second, A), 'utf8'), text, 'the days (and the only copy of her page) stay');
  } finally { done(second); }
});

test('writable looks at all three files, and at none while the switch is off', async () => {
  const good = temp();
  try {
    assert.equal(open(good).writable(A), true);
    assert.equal(open(good, false).writable(A), false);
  } finally { done(good); }
  const makers: Array<[string, (directory: string) => void]> = [
    ['days: a newer app', d => writeFileSync(fileOf(d, A), `${JSON.stringify({ v: 99, date: '2026-12-09' })}\n`)],
    ['ledger: a newer app', d => writeFileSync(fileOf(d, A, LEDGER), JSON.stringify({ v: 99, writtenUntil: 5 }))],
    ['ledger: a folder', d => mkdirSync(fileOf(d, A, LEDGER), { recursive: true })],
    ['world: damaged', d => writeFileSync(fileOf(d, A, WORLD), 'garbage\n')],
  ];
  for (const [label, make] of makers) {
    const directory = temp();
    try {
      mkFolder(directory);
      make(directory);
      assert.equal(open(directory).writable(A), false, label);
      // The gate closed: false without any file mattering (a file the store cannot read is not read at all).
      assert.equal(open(directory, false).writable(A), false, `${label} (switch off)`);
    } finally { done(directory); }
  }
  const ledgerRefused = temp();
  try {
    mkFolder(ledgerRefused);
    writeFileSync(fileOf(ledgerRefused, A, LEDGER), JSON.stringify({ v: 99, changes: 'later' }));
    const store = open(ledgerRefused);
    assert.equal(await store.putLedger(A, { ...emptyLedger(), writtenUntil: 3 }), false, 'fixture: the ledger is refused');
    assert.equal(store.writable(A), false, 'writable says what putLedger does');
  } finally { done(ledgerRefused); }
});

test('a days file over 4 MB is not read, not written and not replaced; writable says so', async () => {
  const directory = temp();
  try {
    mkFolder(directory);
    const big = `${serializeDay(entryDay('2026-12-08', '一天'))}\n${' '.repeat(4_100_000)}\n`;
    writeFileSync(fileOf(directory, A), big);
    const before = readFileSync(fileOf(directory, A));
    const store = open(directory);
    assert.equal(store.writable(A), false);
    assert.deepEqual(store.days(A), []);
    assert.equal(await store.putDay(A, entryDay('2026-12-09', '想写的一天')), false);
    assert.equal(await store.writeDays(A, [entryDay('2026-12-09', '想写的一天')]), 'blocked');
    assert.deepEqual(readFileSync(fileOf(directory, A)), before, 'byte for byte as it was');
    assert.deepEqual(store.days(A), [], 'and nothing is held');
  } finally { done(directory); }
});

test('the answers say what the disk did: stored, kept (held in memory, the next write carries it), off, blocked', async () => {
  const directory = temp();
  try {
    let fail = false, on = true;
    const store = new HerDayStore(directory, { recording: () => on, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
      if (fail) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return rename(...args);
    }) as typeof rename } });
    assert.equal(await store.writeDays(A, [entryDay('2026-12-08', '昨天')], mine), 'stored');
    const before = { days: readFileSync(fileOf(directory, A)), world: readFileSync(fileOf(directory, A, WORLD)) };
    fail = true;
    assert.equal(await store.writeDays(A, [entryDay('2026-12-09', '今天')], { items: [mine.items[0]] }), 'kept');
    assert.deepEqual(readFileSync(fileOf(directory, A)), before.days, 'a failed write leaves the days file byte for byte');
    assert.deepEqual(readFileSync(fileOf(directory, A, WORLD)), before.world, 'and her world file');
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '明天')), false, 'the boolean form says only what is on the disk');
    assert.deepEqual(store.days(A).map(d => d.date), ['2026-12-08', '2026-12-09', '2026-12-10'], 'but memory keeps them');
    fail = false;
    assert.equal(await store.writeDays(A, [entryDay('2026-12-11', '后天')]), 'stored');
    const fresh = open(directory);
    assert.deepEqual(fresh.days(A).map(d => d.date), ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'], 'the next write that succeeded carried the held days');
    assert.deepEqual(fresh.world(A)?.items.map(item => item.id), ['w1'], 'and the held world page, though that write did not name it');
    on = false;
    assert.equal(await store.writeWorld(A, mine), 'off');
    assert.equal(await store.writeLedger(A, emptyLedger()), 'off');
  } finally { done(directory); }
});

test('a ledger write that fails leaves the ledger on the disk byte for byte, and says it was kept', async () => {
  const directory = temp();
  try {
    let fail = false;
    const store = new HerDayStore(directory, { recording: () => true, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
      if (fail) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return rename(...args);
    }) as typeof rename } });
    assert.equal(await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 5, kind: 'chat' }] }), true);
    const before = readFileSync(fileOf(directory, A, LEDGER));
    fail = true;
    assert.equal(await store.writeLedger(A, { ...emptyLedger(), writtenUntil: 9 }), 'kept');
    assert.deepEqual(readFileSync(fileOf(directory, A, LEDGER)), before);
    assert.equal(open(directory).ledger(A).writtenUntil, null);
  } finally { done(directory); }
});

test('a day whose lines are all damaged is a damaged line in the store too: the good day before it stays on the next read', () => {
  const directory = temp();
  try {
    mkFolder(directory);
    const good = entryDay('2026-12-08', '好的一天');
    writeFileSync(fileOf(directory, A), `${serializeDay(good)}\n${JSON.stringify({ v: 1, type: 'day', date: '2026-12-08', blocks: [{ kind: 'moon' }], entries: [{ id: 'x' }], next: [] })}\n`);
    assert.deepEqual(open(directory).day(A, '2026-12-08'), { ...good, next: [] });
    assert.equal(emptyRecord('2026-12-08').entries.length, 0);
  } finally { done(directory); }
});
