import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { markKept, readDayAnswer, readEntryDraft, readEvening } from '../shared/memory/her-day/answers';
import { agedKeepers, daysBetween, HER_DAY_FORMAT, pruneDays, readDayRecord, readStore, serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import type { HerDayEntry, HerDayRecord } from '../shared/memory/her-day/types';
import { at, emptyRecord, world } from './her-day-support';

const entry = (id: string, extra: Partial<HerDayEntry> = {}): HerDayEntry => ({ id, block: 's1405', at: at('2026-12-10', '14:30'), text: '哼了首歌。', source: 'inner-loop', keep: false, tell: 'private', uses: ['w2'], ...extra });
const record = (date = '2026-12-10', entries: HerDayEntry[] = [entry('e1')]): HerDayRecord => ({
  date, entries, next: ['烤饼干'],
  blocks: [{ kind: 'seen', id: 's1405', from: at(date, '14:05'), to: at(date, '14:50'), activity: 'humming' }, { kind: 'unseen', id: 'u0000', from: at(date), to: at(date, '07:30'), reason: 'sleep' },
    { kind: 'with-you', id: 'w1000', from: at(date, '10:00'), to: at(date, '10:20'), chats: 2, pats: 1, feeds: 0 }],
});

test('a record and the world page round-trip through their lines', () => {
  const text = [serializeDay(record()), serializeWorld(world())].join('\n');
  const read = readStore(text);
  assert.deepEqual(read.days, [record()]);
  assert.deepEqual(read.world, world());
  assert.deepEqual([read.dropped, read.newer], [0, 0]);
  assert.equal(JSON.parse(serializeDay(record())).v, HER_DAY_FORMAT);
});

test('bad JSON, a line with no version, a line of a type we do not know: dropped, and the good lines around them stay', () => {
  const text = ['{broken', serializeDay(record('2026-12-08')), 'null', '{"type":"day","date":"2026-12-09"}', JSON.stringify({ v: 1, type: 'moon' }), '', serializeDay(record('2026-12-09'))].join('\r\n');
  const read = readStore(text);
  assert.deepEqual(read.days.map(d => d.date), ['2026-12-08', '2026-12-09']);
  assert.equal(read.dropped, 4);
  assert.deepEqual(readStore(undefined), { days: [], world: null, dropped: 0, newer: 0 });
  assert.deepEqual(readStore(''), { days: [], world: null, dropped: 0, newer: 0 });
});

test('a line from a newer format is left alone (counted), not guessed at', () => {
  const read = readStore([serializeDay(record()), JSON.stringify({ v: HER_DAY_FORMAT + 1, type: 'day', date: '2026-12-11', blocks: [], entries: [], next: [] })].join('\n'));
  assert.deepEqual([read.days.length, read.newer, read.dropped], [1, 1, 0]);
});

test('a later line for the same day replaces the earlier one (an update is an appended line); days come back oldest first', () => {
  const updated = record('2026-12-10', [entry('e1'), entry('e2', { text: '又哼了一首。' })]);
  const read = readStore([serializeDay(record('2026-12-10')), serializeDay(record('2026-12-02')), serializeDay(updated)].join('\n'));
  assert.deepEqual(read.days.map(d => d.date), ['2026-12-02', '2026-12-10']);
  assert.equal(read.days[1].entries.length, 2);
});

test('inside a line the bad parts go and the rest stay', () => {
  const line = JSON.stringify({ v: 1, type: 'day', date: '2026-12-10', next: ['好', 5, '  '], blocks: [{ kind: 'seen', id: 's1', from: 5, to: 9, activity: 'moon' }, { kind: 'seen', id: 's2', from: 5, to: 9, activity: 'humming' }, { kind: 'unseen', id: 'u1', from: 9, to: 5, reason: 'sleep' }, 'x'],
    entries: [entry('e1'), { ...entry('e2'), source: 'dream' }, { ...entry('e3'), text: '' }, { ...entry('e1'), text: '重复编号' }, { ...entry('e4'), text: '长'.repeat(500) }, { ...entry('e5'), tell: 'whatever', keep: 'yes', uses: ['w1', 'zz', 7] }] });
  const read = readDayRecord(JSON.parse(line));
  assert.ok(read);
  assert.deepEqual(read.blocks.map(b => b.id), ['s2']);
  assert.deepEqual(read.entries.map(e => e.id), ['e1', 'e5']);
  assert.deepEqual([read.entries[1].tell, read.entries[1].keep, read.entries[1].uses], ['private', false, ['w1']]);
  assert.deepEqual(read.next, ['好']);
  assert.equal(readDayRecord({ date: 'yesterday' }), null);
  assert.equal(readDayRecord('x'), null);
});

test('a file with more than the day may hold is cut to the knobs, and old days are pruned', () => {
  const many = Array.from({ length: HER_DAY_KNOBS.day.entriesPerDay + 5 }, (_, i) => entry(`e${i + 1}`, { text: `第${i}件事` }));
  assert.equal(readStore(serializeDay(record('2026-12-10', many))).days[0].entries.length, HER_DAY_KNOBS.day.entriesPerDay);
  const days = Array.from({ length: HER_DAY_KNOBS.store.daysKept + 4 }, (_, i) => emptyRecord(new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)));
  const kept = pruneDays(days.slice().reverse());
  assert.equal(kept.length, HER_DAY_KNOBS.store.daysKept);
  assert.equal(kept.at(-1)?.date, days.at(-1)?.date);
});

test('entries of days older than the keep days that she marked to keep go on; the ones she let go of do not', () => {
  const old = record('2026-11-20', [entry('e1', { keep: true }), entry('e2'), entry('e3', { keep: true, tell: 'let-go' })]);
  const recent = record('2026-12-05', [entry('e1', { keep: true })]);
  const go = agedKeepers([old, recent], '2026-12-10');
  assert.deepEqual(go.map(g => `${g.date}/${g.entry.id}`), ['2026-11-20/e1']);
  assert.equal(daysBetween('2026-11-30', '2026-12-10'), 10);
  assert.equal(daysBetween('2026-12-31', '2027-01-02'), 2);
});

test('answers: the three fields are read on their own; one bad field does not take the others', () => {
  const read = readDayAnswer('说明 {"say":"hi","day":{"block":"s1405","text":" 哼了首歌 ","uses":["w2",3],"keep":true,"tell":"for-you","adds":{"kind":"place","name":"茶馆","note":"新的"}},"away":[{"text":"睡了一觉"},{"nope":1},"x",{"block":"2026-12-09/u2210","text":"早早睡下","adds":{"kind":"planet","name":"月亮"}}],"evening":{"next":["烤饼干","","去河边","散步","第四条"],"keep":["e2","zz","e2"]}} 结束');
  assert.deepEqual(read.day, { text: '哼了首歌', block: 's1405', keep: true, tell: 'for-you', uses: ['w2'], adds: { kind: 'place', name: '茶馆', note: '新的' } });
  assert.deepEqual(read.away.map(d => d.text), ['睡了一觉', '早早睡下']);
  assert.equal(read.away[1].adds, undefined);
  // Read, not cut to the day's three (step 1j): the host checks first and cuts after (tests/her-day-evening-check-first.test.ts).
  assert.deepEqual(read.evening, { next: ['烤饼干', '去河边', '散步', '第四条'], keep: ['e2'] });
  assert.deepEqual(readDayAnswer('not json'), { day: null, away: [], evening: null });
  assert.deepEqual(readDayAnswer(null), { day: null, away: [], evening: null });
  assert.deepEqual(readDayAnswer({ day: 'text', away: 'nope', evening: 3 }), { day: null, away: [], evening: null });
  assert.equal(readEntryDraft({ text: '  ' }), null);
  assert.equal(readEvening({ next: [], keep: [] }), null);
});

test('marking entries to keep stops at the day limit and ignores ids the day does not have', () => {
  const entries = [entry('e1'), entry('e2'), entry('e3'), entry('e4'), entry('e5', { keep: true })];
  const marked = markKept(entries, ['e1', 'e2', 'e3', 'e4', 'e9'], HER_DAY_KNOBS.day.keepPerDay);
  assert.deepEqual(marked.filter(e => e.keep).map(e => e.id), ['e1', 'e2', 'e5']);
});

test('the highest world id ever given is written and read back (a removed item keeps its number)', () => {
  const page = { ...world(), top: 20 };
  assert.equal(readStore(serializeWorld(page)).world?.top, 20);
  assert.equal(readStore(serializeWorld(world())).world?.top, undefined);
  assert.equal(readStore(serializeWorld({ ...world(), top: 3 })).world?.top, undefined, 'a number below the ids on the page adds nothing');
});
