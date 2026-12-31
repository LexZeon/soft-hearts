// 她的一天 (I-287 step 1b, second batch): a line of the right shape whose contents are ALL unreadable is a damaged line, not an empty record: it is dropped
// and counted, and it does not replace the good line for the same day (or the good world page) that came before it. What the user emptied on purpose is
// written as empty arrays: that stays a valid, effective line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readStore, serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { at, emptyRecord, world } from './her-day-support';

const goodDay = (): HerDayRecord => ({ ...emptyRecord('2026-12-10'), blocks: [{ kind: 'unseen', id: 'u2200', from: at('2026-12-09', '22:00'), to: at('2026-12-09', '23:00'), reason: 'closed' }],
  entries: [{ id: 'e1', block: 'u2200', at: at('2026-12-10', '10:00'), text: '哼了首歌。', source: 'chat', keep: false, tell: 'private', uses: [] }] });

test('a world line with items but not one readable is dropped and counted; the good page before it stays', () => {
  const bad = JSON.stringify({ v: 1, type: 'world', items: [{ id: 'not-an-id', kind: 'moon' }, 'x'] });
  const read = readStore([serializeWorld(world()), bad].join('\n'));
  assert.equal(read.world?.items.length, world().items.length);
  assert.equal(read.dropped, 1);
  assert.equal(readStore(bad).world, null, 'and alone it is no page at all');
});

test('a world line the user emptied (items: []) is a valid page and replaces the one before it', () => {
  const emptied = serializeWorld({ items: [], top: 9 });
  const read = readStore([serializeWorld(world()), emptied].join('\n'));
  assert.deepEqual(read.world, { items: [], top: 9 });
  assert.equal(read.dropped, 0);
});

test('a world line with some good items keeps the good ones (only an all-bad line is dropped)', () => {
  const half = JSON.stringify({ v: 1, type: 'world', items: [{ id: 'w1', kind: 'home', name: '小木屋', note: '', added: 'd', by: 'you' }, { id: 'bad' }] });
  const read = readStore(half);
  assert.deepEqual(read.world?.items.map(item => item.id), ['w1']);
  assert.equal(read.dropped, 0);
});

test('a day line whose blocks and entries are all unreadable does not erase the good day before it', () => {
  const junk = JSON.stringify({ v: 1, type: 'day', date: '2026-12-10', blocks: [{ kind: 'moon' }, 3], entries: [{ id: 'x' }], next: [] });
  const read = readStore([serializeDay(goodDay()), junk].join('\n'));
  assert.equal(read.days.length, 1);
  assert.equal(read.days[0].entries.length, 1, 'the good line is not replaced by an empty record');
  assert.equal(read.days[0].blocks.length, 1);
  assert.equal(read.dropped, 1);
  assert.equal(readStore(junk).days.length, 0, 'alone it is no day at all');
});

test('a day line the user emptied (empty arrays) is valid and replaces the day before it', () => {
  const emptied = serializeDay({ ...emptyRecord('2026-12-10'), next: [] });
  const read = readStore([serializeDay(goodDay()), emptied].join('\n'));
  assert.equal(read.days.length, 1);
  assert.deepEqual([read.days[0].entries.length, read.days[0].blocks.length], [0, 0]);
  assert.equal(read.dropped, 0);
});

test('a day line with one readable block or entry among broken ones is kept with the good ones', () => {
  const mixed = JSON.stringify({ v: 1, type: 'day', date: '2026-12-11', blocks: [{ kind: 'moon' }, goodDay().blocks[0]], entries: [], next: [] });
  const read = readStore(mixed);
  assert.equal(read.days[0]?.blocks.length, 1);
  assert.equal(read.dropped, 0);
});
