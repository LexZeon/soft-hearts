// 她的一天 (I-287 step 1b): the store the host keeps one character's days, her world and the ledger of when she was seen in.
// Real files in a temporary folder. The points: 「允许记录」 off writes nothing; one character's files are never another's; a failed write, a half-corrupt
// file and a file from a newer app each lose nothing else; the recycle bin takes her day and gives it back byte for byte.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { rename } from 'node:fs/promises';
import { HerDayStore, herDayFiles, HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { emptyLedger, readLedger, serializeLedger, appendChange, appendClosed, appendInteraction, advanceWritten, trimLedger, LEDGER_LIMITS } from '../electron/memory/her-day/ledger';
import { serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { DATA_MAP } from '../electron/foundation/data-map';
import { differences, rowOf, roundTrip, snapshot, withDirectory, world as recycleWorld } from './helpers/i144-world';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { emptyRecord, world as fixtureWorld, at, HOUR } from './her-day-support';

const A = 'character-aaaa-0001', B = 'character-bbbb-0002';
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-store-'));
const done = (directory: string) => { try { rmSync(directory, { recursive: true, force: true }); } catch { /* temporary */ } };
const entryDay = (date: string, text: string): HerDayRecord => ({ date, blocks: [{ kind: 'unseen', id: 'u2200', from: at(date, '22:00'), to: at(date, '23:00'), reason: 'closed' }], next: [],
  entries: [{ id: 'e1', block: 'u2200', at: at(date, '23:30'), text, source: 'return', keep: false, tell: 'private', uses: [] }] });
const fileOf = (directory: string, id: string, suffix = '.jsonl') => path.join(directory, HER_DAY_FOLDER, `${characterKey(id)}${suffix}`);

test('「允许记录」 off or not known yet: every write is refused and not one byte reaches the disk', async () => {
  for (const state of [false, null] as const) {
    const directory = temp();
    try {
      const store = new HerDayStore(directory, { recording: () => state });
      assert.equal(await store.putDays(A, [entryDay('2026-12-09', '她在窗边坐了一会儿')], fixtureWorld()), false);
      assert.equal(await store.putDay(A, emptyRecord('2026-12-09')), false);
      assert.equal(await store.putWorld(A, fixtureWorld()), false);
      assert.equal(await store.putLedger(A, { ...emptyLedger(), writtenUntil: 5 }), false);
      assert.equal(store.writable(A), false);
      await store.flush();
      assert.equal(existsSync(path.join(directory, HER_DAY_FOLDER)), false, `nothing, not even the folder (${String(state)})`);
      assert.deepEqual(store.days(A), []);
    } finally { done(directory); }
  }
});

test('the gate is asked again at the moment of the write, not when it was queued', async () => {
  const directory = temp();
  try {
    let on = true;
    const store = new HerDayStore(directory, { recording: () => on });
    const first = store.putDay(A, entryDay('2026-12-08', '第一天'));
    on = false; // switched off while the first is still waiting in line
    const second = store.putDay(A, entryDay('2026-12-09', '第二天'));
    assert.deepEqual(await Promise.all([first, second]), [false, false], 'the first was asked while the switch was on, but its turn came after it went off: it is refused too');
    await store.flush();
    const written = existsSync(fileOf(directory, A)) ? readFileSync(fileOf(directory, A), 'utf8') : '';
    assert.equal(existsSync(fileOf(directory, A)), false, 'not one byte, not even the file');
    assert.equal(written.includes('第一天'), false, 'what was queued while the switch was on is not written once it went off');
    assert.equal(written.includes('第二天'), false, 'what was queued after the switch went off is not written');
    assert.deepEqual(store.days(A), [], 'and the cache holds neither of them, as if they were written');
  } finally { done(directory); }
});

test('one character\'s files are never another\'s: nothing of A is read, written or removed when B is used', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    assert.equal(await store.putDays(A, [entryDay('2026-12-09', '只有 A 的一件事')], fixtureWorld()), true);
    assert.equal(await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 5, kind: 'chat' }] }), true);
    assert.deepEqual(store.days(B), []);
    assert.equal(store.world(B), null);
    assert.deepEqual(store.ledger(B), emptyLedger());
    assert.equal(await store.putDay(B, entryDay('2026-12-09', '只有 B 的一件事')), true);
    await store.clear(B);
    const fresh = new HerDayStore(directory, { recording: () => true });
    assert.equal(fresh.day(A, '2026-12-09')?.entries[0].text, '只有 A 的一件事', 'removing B left A alone');
    assert.deepEqual(fresh.days(B), []);
    assert.notEqual(fileOf(directory, A), fileOf(directory, B));
    assert.deepEqual(herDayFiles(A).map(rel => rel.split('/')[0]), [HER_DAY_FOLDER, HER_DAY_FOLDER, HER_DAY_FOLDER, HER_DAY_FOLDER, HER_DAY_FOLDER]);
    assert.equal(new HerDayStore(directory, { recording: () => true }).putDay('', emptyRecord('2026-12-09')) instanceof Promise, true);
    assert.equal(await new HerDayStore(directory, { recording: () => true }).putDay('../escape', emptyRecord('2026-12-09')), true, 'an odd id is only a file name key');
    assert.equal(existsSync(path.join(directory, 'escape.jsonl')), false);
  } finally { done(directory); }
});

test('a write that fails keeps the other days: the file on the disk is what it was, and the store says false', async () => {
  const directory = temp();
  try {
    let fail = false;
    const store = new HerDayStore(directory, { recording: () => true, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
      if (fail) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return rename(...args);
    }) as typeof rename } });
    assert.equal(await store.putDay(A, entryDay('2026-12-08', '昨天的事')), true);
    assert.equal(await store.putDay(A, entryDay('2026-12-09', '前天的事')), true);
    const before = readFileSync(fileOf(directory, A), 'utf8');
    fail = true;
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '今天的事')), false);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8'), before, 'the good file is as it was');
    fail = false;
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '今天的事')), true, 'the next write goes through');
    const fresh = new HerDayStore(directory, { recording: () => true });
    assert.deepEqual(fresh.days(A).map(d => d.date), ['2026-12-08', '2026-12-09', '2026-12-10']);
  } finally { done(directory); }
});

test('a half-corrupt file: the good days are read, a bad line is dropped on the next write, the other days stay', async () => {
  const directory = temp();
  try {
    mkdirSync(path.join(directory, HER_DAY_FOLDER), { recursive: true });
    const good1 = serializeDay(entryDay('2026-12-07', '第一件')), good2 = serializeDay(entryDay('2026-12-08', '第二件')), good3 = serializeDay(entryDay('2026-12-09', '第三件'));
    writeFileSync(fileOf(directory, A), [good1, '{"this is":"not a day', good2, 'plain garbage', good3.slice(0, good3.length - 9)].join('\n'));
    const store = new HerDayStore(directory, { recording: () => true });
    assert.deepEqual(store.days(A).map(d => d.date), ['2026-12-07', '2026-12-08'], 'the days that read are kept; the cut one is not guessed at');
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '第四件')), true);
    const fresh = new HerDayStore(directory, { recording: () => true });
    assert.deepEqual(fresh.days(A).map(d => d.date), ['2026-12-07', '2026-12-08', '2026-12-10']);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8').includes('garbage'), false);
  } finally { done(directory); }
});

test('a file from a newer app is read as far as it can be and never written over; a file that cannot be read at all is not replaced either', async () => {
  const directory = temp();
  try {
    mkdirSync(path.join(directory, HER_DAY_FOLDER), { recursive: true });
    const newer = `${serializeDay(entryDay('2026-12-08', '旧的一天'))}\n${JSON.stringify({ v: 99, date: '2026-12-09', anything: 'from later' })}\n`;
    writeFileSync(fileOf(directory, A), newer);
    const store = new HerDayStore(directory, { recording: () => true });
    assert.equal(store.writable(A), false);
    assert.equal(await store.putDay(A, entryDay('2026-12-10', '今天的事')), false);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8'), newer, 'the newer app\'s lines are exactly as they were');
    const ledgerText = JSON.stringify({ v: 99, changes: 'later' });
    writeFileSync(fileOf(directory, A, '.ledger.json'), ledgerText);
    assert.equal(await new HerDayStore(directory, { recording: () => true }).putLedger(A, { ...emptyLedger(), writtenUntil: 3 }), false);
    assert.equal(readFileSync(fileOf(directory, A, '.ledger.json'), 'utf8'), ledgerText);
    // A file that is a folder cannot be read: it is blocked, not replaced.
    mkdirSync(fileOf(directory, B), { recursive: true });
    const blocked = new HerDayStore(directory, { recording: () => true });
    assert.equal(await blocked.putDay(B, entryDay('2026-12-10', 'x')), false);
  } finally { done(directory); }
});

test('what the store gives out are copies: changing one changes nothing stored', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    await store.putDays(A, [entryDay('2026-12-09', '原来的话')], fixtureWorld());
    const day = store.day(A, '2026-12-09')!;
    day.entries[0].text = '被改过'; day.next.push('不该在');
    const world = store.world(A)!; world.items.length = 0;
    assert.equal(store.day(A, '2026-12-09')!.entries[0].text, '原来的话');
    assert.deepEqual(store.day(A, '2026-12-09')!.next, []);
    assert.ok(store.world(A)!.items.length > 0);
  } finally { done(directory); }
});

test('clear removes both files and what is held; reload reads the disk again', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    const told: string[] = [];
    store.onReset = id => { told.push(id); };
    await store.putDays(A, [entryDay('2026-12-09', '会被清掉')], fixtureWorld());
    await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 1, kind: 'pat' }] });
    assert.equal(existsSync(fileOf(directory, A)) && existsSync(fileOf(directory, A, '.ledger.json')), true);
    await store.clear(A);
    assert.equal(existsSync(fileOf(directory, A)) || existsSync(fileOf(directory, A, '.ledger.json')), false);
    assert.deepEqual(store.days(A), []);
    assert.deepEqual(told, [A]);
    // Put back from outside (the recycle bin writes the files), then reload.
    writeFileSync(fileOf(directory, A), serializeDay(entryDay('2026-12-09', '又回来了')) + '\n');
    assert.deepEqual(store.days(A), [], 'still the empty copy');
    await store.reload(A);
    assert.equal(store.day(A, '2026-12-09')?.entries[0].text, '又回来了');
    assert.deepEqual(told, [A, A]);
  } finally { done(directory); }
});

test('the days kept are the knob\'s: older ones are pruned when something is written', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    const old = Array.from({ length: 40 }, (_, i) => emptyRecord(new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)));
    assert.equal(await store.putDays(A, old), true);
    assert.ok(store.days(A).length <= 30, `at most the days kept (${store.days(A).length})`);
    assert.equal(store.days(A).at(-1)!.date, '2026-11-09', 'the newest stay');
  } finally { done(directory); }
});

test('the ledger: read tolerantly, written whole, bounded', () => {
  assert.deepEqual(readLedger('').ledger, emptyLedger());
  assert.equal(readLedger('not json').damaged, true);
  assert.equal(readLedger(JSON.stringify({ v: 2 })).newer, true);
  const text = JSON.stringify({ v: 1, changes: [{ at: 5, seen: true }, { at: 'x', seen: true }, { at: 3, seen: false, reason: 'weird' }, { at: 9, seen: false, reason: 'locked' }],
    closed: [{ from: 10, to: 5 }, { from: 1, to: 4 }], interactions: [{ at: 2, kind: 'chat' }, { at: 3, kind: 'wave' }, 'x'], writtenUntil: 'soon' });
  const read = readLedger(text).ledger;
  assert.deepEqual(read.changes, [{ at: 3, seen: false, reason: 'hidden' }, { at: 5, seen: true }, { at: 9, seen: false, reason: 'locked' }], 'in order; a strange reason is hidden; a bad row is gone');
  assert.deepEqual(read.closed, [{ from: 1, to: 4, reason: 'closed' }]);
  assert.deepEqual(read.interactions, [{ at: 2, kind: 'chat' }]);
  assert.equal(read.writtenUntil, null);
  assert.deepEqual(readLedger(serializeLedger(read)).ledger, read, 'what is written reads back the same');

  const ledger = emptyLedger();
  assert.equal(appendChange(ledger, { at: 10, seen: true }), true);
  assert.equal(appendChange(ledger, { at: 11, seen: true }), false, 'the same state is not a change');
  assert.equal(appendChange(ledger, { at: 12, seen: false, reason: 'hidden' }), true);
  assert.equal(appendChange(ledger, { at: 13, seen: false, reason: 'hidden' }), false);
  assert.equal(appendChange(ledger, { at: 14, seen: false, reason: 'locked' }), true, 'another reason is a change');
  assert.equal(appendChange(ledger, { at: 8, seen: true }), true, 'a clock that went back is placed after the last change, not before it');
  assert.deepEqual(ledger.changes.map(c => c.at), [10, 12, 14, 14]);
  assert.equal(appendClosed(ledger, { from: 1, to: 5, reason: 'closed' }), true);
  assert.equal(appendClosed(ledger, { from: 1, to: 5, reason: 'closed' }), false, 'the same stretch is not told twice');
  assert.equal(appendClosed(ledger, null), false);
  assert.equal(advanceWritten(ledger, 100, 50), true);
  assert.equal(ledger.writtenUntil, 50, 'never past now');
  assert.equal(advanceWritten(ledger, 20, 60), false, 'never back');
  for (let i = 0; i < LEDGER_LIMITS.interactions + 50; i++) appendInteraction(ledger, { at: 1000 + i, kind: 'pat' });
  assert.equal(ledger.interactions.length, LEDGER_LIMITS.interactions);
  trimLedger(ledger, 1000 + 40 * 24 * HOUR);
  assert.deepEqual(ledger.interactions, [], 'what is older than the days kept goes');
  assert.ok(ledger.changes.length <= 1, 'the last change before the cut stays: it says what state she was in');
});

test('the data map covers every file the store names, and says the things it promises', () => {
  const row = DATA_MAP.find(item => item.id === 'her-day')!;
  assert.ok(row, 'her-day has a row');
  assert.equal(row.recycle, 'take');
  assert.equal(row.characterForget, 'delete');
  assert.equal(row.recordingOff, 'stops-new');
  assert.equal(row.cardExport, 'never');
  assert.equal(row.carry, 'hers');
  assert.equal(row.diagnostics, 'never');
  for (const rel of herDayFiles(A)) assert.equal(rowOf(rel), 'her-day', `${rel} belongs to the row`);
});

test('deleting a character takes her day into the bin and puts it back byte for byte; the other character\'s day is not touched', async () => withDirectory(async directory => {
  const { world, before, afterDelete, after, failed } = await roundTrip(directory);
  try {
    assert.deepEqual(failed, []);
    const doomed = herDayFiles(world.doomed), kept = herDayFiles(world.kept);
    for (const rel of [...doomed, ...kept]) assert.ok(before.has(rel), `${rel} was there`);
    for (const rel of doomed) assert.equal(afterDelete.has(rel), false, `${rel} goes with her`);
    for (const rel of kept) assert.ok(afterDelete.get(rel)!.equals(before.get(rel)!), `${rel} of the other character stays as it was`);
    for (const rel of doomed) assert.ok(after.get(rel)?.equals(before.get(rel)!), `${rel} comes back unchanged`);
    assert.deepEqual(differences(before, after), []);
    const fresh = new HerDayStore(directory, { recording: () => true });
    assert.equal(fresh.day(world.doomed, '2026-11-14')?.entries[0].source, 'return');
    assert.equal(fresh.ledger(world.doomed).writtenUntil, 9);
  } finally { await world.dispose(); }
}));

test('the files are named from the character key only (no date, no text), and what is written is plain lines', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    await store.putDays(A, [entryDay('2026-12-09', '一件事')], fixtureWorld());
    const lines = readFileSync(fileOf(directory, A), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'one day, and her world page is not in this file');
    assert.equal(lines[0], serializeDay(store.day(A, '2026-12-09')!));
    assert.equal(readFileSync(fileOf(directory, A, '.world.json'), 'utf8'), `${serializeWorld(store.world(A)!)}\n`, 'her world page is a file of its own');
    assert.deepEqual(await snapshot(directory).then(map => [...map.keys()].sort()), [`${HER_DAY_FOLDER}/${characterKey(A)}.jsonl`, `${HER_DAY_FOLDER}/${characterKey(A)}.world.json`]);
  } finally { done(directory); }
});

test('「删除角色并同时删除她的记忆」 clears her day through the registry (and only hers)', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const port = recycleRegistry(w.stores)['her-day'];
    assert.ok(port && port.per === 'character', 'her day has a way out in the recycle registry');
    const doomed = herDayFiles(w.doomed), kept = herDayFiles(w.kept);
    for (const rel of [...doomed, ...kept]) assert.ok(existsSync(path.join(directory, ...rel.split('/'))), `${rel} fixture`);
    await port.remove(w.doomed, undefined);
    for (const rel of doomed) assert.equal(existsSync(path.join(directory, ...rel.split('/'))), false, `${rel} is gone`);
    for (const rel of kept) assert.equal(existsSync(path.join(directory, ...rel.split('/'))), true, `${rel} stays`);
  } finally { await w.dispose(); }
}));
