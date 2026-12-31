// 她的一天 (I-287 step 1, after the DeepSeek review of the three merges): two rules of the store.
//  - the pointer "written until" is never on the disk ahead of her entries: while her days are waiting (a write of them failed), a ledger write
//    retries them first and, if they still wait, writes the pointer the disk already has;
//  - the bin puts her files back as ONE step of the store's write queue: nothing of hers can be written between the removal, the bin's copies
//    and the re-read, and a write asked for meanwhile is refused.
// Real files in a temporary folder.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emptyLedger, type HerDayLedger } from '../electron/memory/her-day/ledger';
import { HER_DAY_FOLDER, HerDayStore } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { at, world as fixtureWorld } from './her-day-support';

const A = 'character-aaaa-0001';
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-restore-'));
const done = (directory: string) => { try { rmSync(directory, { recursive: true, force: true }); } catch { /* temporary */ } };
const entryDay = (date: string, text: string): HerDayRecord => ({ date, blocks: [{ kind: 'unseen', id: 'u2200', from: at(date, '22:00'), to: at(date, '23:00'), reason: 'closed' }], next: [],
  entries: [{ id: 'e1', block: 'u2200', at: at(date, '23:30'), text, source: 'return', keep: false, tell: 'private', uses: [] }] });
const fileOf = (directory: string, suffix: string) => path.join(directory, HER_DAY_FOLDER, `${characterKey(A)}${suffix}`);
const text = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
/** What a store opened afresh reads from the disk. */
const onDisk = (directory: string) => new HerDayStore(directory, { recording: () => true });
const ledgerAt = (writtenUntil: number | null, changes: HerDayLedger['changes'] = [{ at: 1000, seen: false, reason: 'hidden' }]): HerDayLedger => ({ ...emptyLedger(), changes, writtenUntil });

/** A store whose days file cannot be written while `state.failDays` is set; `renamed` lists the files that did reach the disk, in order. */
function failingDays(directory: string) {
  const state = { failDays: false, renamed: [] as string[] };
  const store = new HerDayStore(directory, { recording: () => true, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    const target = String(args[1]);
    if (state.failDays && target.endsWith('.jsonl')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    await rename(...args);
    state.renamed.push(target.endsWith('.jsonl') ? 'days' : target.endsWith('.ledger.json') ? 'ledger' : 'world');
  }) as typeof rename } });
  return { store, state };
}

test('her entries are not on the disk yet: the ledger file gets the pointer the disk already has, memory keeps the new one, and the answer is "kept"', async () => {
  const directory = temp();
  try {
    const { store, state } = failingDays(directory);
    assert.equal(await store.writeLedger(A, ledgerAt(5000)), 'stored');
    state.failDays = true;
    assert.equal(await store.writeDays(A, [entryDay('2026-12-09', '在小木屋里待着')]), 'kept');
    const moved = ledgerAt(9000, [{ at: 1000, seen: false, reason: 'hidden' }, { at: 8000, seen: true }]);
    assert.equal(await store.writeLedger(A, moved), 'kept', 'not "stored": the pointer is not on the disk');
    assert.equal(store.ledger(A).writtenUntil, 9000, 'in memory she has written until there: she is not asked again in this run');
    const disk = onDisk(directory).ledger(A);
    assert.equal(disk.writtenUntil, 5000, 'the disk still says the stretch is not written: a run that ends here asks her again');
    assert.deepEqual(disk.changes, moved.changes, 'the rest of the ledger is written as it is');
    assert.deepEqual(onDisk(directory).days(A), [], 'fixture: her entry is not on the disk');
  } finally { done(directory); }
});

test('the disk takes her days again: one ledger write puts the days first and then the pointer', async () => {
  const directory = temp();
  try {
    const { store, state } = failingDays(directory);
    await store.writeLedger(A, ledgerAt(null));
    state.failDays = true;
    await store.writeDays(A, [entryDay('2026-12-09', '在小木屋里待着')]);
    assert.equal(await store.writeLedger(A, ledgerAt(9000)), 'kept');
    assert.equal(onDisk(directory).ledger(A).writtenUntil, null, 'no pointer on the disk before there was one, either');
    state.failDays = false; state.renamed.length = 0;
    assert.equal(await store.writeLedger(A, ledgerAt(9000)), 'stored');
    assert.deepEqual(state.renamed, ['days', 'ledger'], 'her entries reach the disk before the pointer that speaks of them');
    const disk = onDisk(directory);
    assert.deepEqual([disk.ledger(A).writtenUntil, disk.days(A).flatMap(day => day.entries.map(entry => entry.text))], [9000, ['在小木屋里待着']]);
  } finally { done(directory); }
});

test('her days are waiting but the pointer did not move forward: the ledger is written as it is', async () => {
  const directory = temp();
  try {
    const { store, state } = failingDays(directory);
    await store.writeLedger(A, ledgerAt(5000));
    state.failDays = true;
    await store.writeDays(A, [entryDay('2026-12-09', '在小木屋里待着')]);
    assert.equal(await store.writeLedger(A, ledgerAt(5000, [{ at: 1000, seen: false, reason: 'hidden' }, { at: 6000, seen: true }])), 'stored', 'the same pointer');
    assert.equal(await store.writeLedger(A, ledgerAt(3000)), 'stored', 'a pointer that went back (the clock was put right)');
    assert.equal(onDisk(directory).ledger(A).writtenUntil, 3000);
    assert.equal(await store.writeLedger(A, ledgerAt(4000)), 'kept', 'forward again from what the disk has: held back');
    assert.equal(onDisk(directory).ledger(A).writtenUntil, 3000);
  } finally { done(directory); }
});

test('the bin puts her days back as one step: a write asked for in the middle or while it waits is refused, and what came back is byte for byte', async () => {
  const directory = temp();
  try {
    const store = onDisk(directory);
    await store.putDays(A, [entryDay('2026-12-09', '删之前的一天')], fixtureWorld());
    await store.putLedger(A, ledgerAt(7000));
    const bin = ['.jsonl', '.ledger.json'].map(suffix => [fileOf(directory, suffix), readFileSync(fileOf(directory, suffix), 'utf8')] as const);
    const page = text(fileOf(directory, '.world.json'));
    await store.clearDays(A);
    assert.equal(await store.putDays(A, [entryDay('2026-12-10', '删掉之后新写的一天')]), true);
    const told: string[] = [];
    store.onReset = () => { told.push('reset'); }; store.onRestored = () => { told.push('restored'); };

    let inTheMiddle: Promise<boolean> | null = null;
    const restoring = store.restore(A, 'days', async () => {
      assert.equal(existsSync(fileOf(directory, '.jsonl')), false, 'what was there is removed before the copies are written');
      inTheMiddle = store.putLedger(A, ledgerAt(1)); // asked for while the copies are being written
      writeFileSync(bin[0][0], bin[0][1]);
      store.days(A); // a read in the middle (the chat asks at any time) sees half of it; it must not stay
      await new Promise(resolve => setTimeout(resolve, 5));
      writeFileSync(bin[1][0], bin[1][1]);
    });
    const whileWaiting = store.putDays(A, [entryDay('2026-12-11', '找回排着队时来的一天')]);
    await restoring;
    assert.deepEqual([await inTheMiddle, await whileWaiting], [false, false]);
    assert.deepEqual(bin.map(([file]) => text(file)), bin.map(([, bytes]) => bytes), 'byte for byte what the bin held');
    assert.equal(text(fileOf(directory, '.world.json')), page, 'her world page was not touched');
    assert.deepEqual([store.days(A).map(day => day.date), store.ledger(A).writtenUntil], [['2026-12-09'], 7000], 'read again from what came back');
    assert.deepEqual(told, ['reset', 'restored'], 'whoever holds a copy drops it, then learns it came from the bin');
    // The next change, made from what is there now, is written.
    assert.equal(await store.putDays(A, [entryDay('2026-12-12', '找回之后写的')]), true);
    assert.deepEqual(store.days(A).map(day => day.date), ['2026-12-09', '2026-12-12']);
  } finally { done(directory); }
});

test('putting all three back removes her world page too; a write-back that fails is told to the caller and what is held is read again', async () => {
  const directory = temp();
  try {
    const store = onDisk(directory);
    await store.putDays(A, [entryDay('2026-12-09', '一天')], fixtureWorld());
    const days = readFileSync(fileOf(directory, '.jsonl'), 'utf8');
    await store.restore(A, 'all', async () => { writeFileSync(fileOf(directory, '.jsonl'), days); }); // the bin held no world page
    assert.deepEqual([store.world(A), store.days(A).length, existsSync(fileOf(directory, '.world.json'))], [null, 1, false]);

    const told: string[] = [];
    store.onReset = () => { told.push('reset'); }; store.onRestored = () => { told.push('restored'); };
    await assert.rejects(() => store.restore(A, 'all', async () => { throw new Error('the bin could not be read'); }), /the bin could not be read/u);
    assert.deepEqual(told, ['reset', 'restored']);
    assert.deepEqual(store.days(A), [], 'what is held is what the disk has now');
    assert.equal(await store.putDays(A, [entryDay('2026-12-10', '之后照常写')]), true, 'and the queue goes on');
    await assert.rejects(() => store.restore('', 'all', async () => undefined));
  } finally { done(directory); }
});

test('a days file in which not one day can be read is not written over; with one readable day the bad lines are dropped as before', async () => {
  const directory = temp();
  try {
    const first = onDisk(directory);
    await first.putDays(A, [entryDay('2026-12-09', '一天')]);
    const junk = `${JSON.stringify({ v: 1, type: 'day', date: '2026-12-09', blocks: [{ kind: 'moon' }], entries: [{ id: 'x' }], next: [] })}\n{"cut off\n`;
    writeFileSync(fileOf(directory, '.jsonl'), junk);
    const store = onDisk(directory);
    assert.deepEqual([store.days(A), store.writable(A)], [[], false]);
    assert.equal(await store.writeDays(A, [entryDay('2026-12-10', '新的一天')]), 'blocked');
    assert.equal(text(fileOf(directory, '.jsonl')), junk, 'byte for byte what was there');
    assert.equal(await store.writeLedger(A, ledgerAt(5000)), 'stored', 'her ledger is another file');
    await store.clearDays(A); // the user's own deletion is the way out
    assert.equal(await onDisk(directory).writeDays(A, [entryDay('2026-12-10', '新的一天')]), 'stored');

    writeFileSync(fileOf(directory, '.jsonl'), `${readFileSync(fileOf(directory, '.jsonl'), 'utf8')}{"cut off\n`);
    const mixed = onDisk(directory);
    assert.equal(await mixed.writeDays(A, [entryDay('2026-12-11', '再一天')]), 'stored');
    assert.deepEqual(onDisk(directory).days(A).map(day => day.date), ['2026-12-10', '2026-12-11']);
  } finally { done(directory); }
});
