// I-287 step 0b: reading a result file after the review of the judge: a broken file is refused (never read as a clean empty day), a bad
// row is dropped and counted by kind, and the report and the JSON say how many rows were left out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readResult } from '../scripts/her-day/lib/result';
import { buildReport, formatReport } from '../scripts/her-day/lib/report';
import { dayFor, scenarioById } from './her-day-judge-review-helpers';

const base = { format: 'her-day-result', version: 1, scenario: 's01-tired-user', card: 'gene-zh' };

test('D1: a result whose entries, chat or world is not the right shape is a broken file, not a clean empty day', () => {
  for (const [name, raw] of [
    ['entries', { ...base, entries: 'oops', chat: [] }], ['chat', { ...base, entries: [], chat: { at: '09:00', text: '嗯' } }],
    ['world', { ...base, entries: [], chat: [], world: 'x' }], ['world.places', { ...base, entries: [], chat: [], world: { places: 'x' } }]] as const) {
    const out = readResult(raw);
    assert.equal(out.result, null, name);
    assert.match(out.error ?? '', new RegExp(name.split('.')[0], 'u'));
  }
  assert.ok(readResult({ ...base }).result, 'a file that simply has no entries or chat is an empty day');
});

test('D2: an entry with an empty id, or an id that is not plain id characters, is a bad row: dropped and counted', () => {
  const out = readResult({ ...base, chat: [], entries: [
    { id: '', blockKey: 'seen:0', at: '09:30', text: '嗯' }, { id: '  ', blockKey: 'seen:0', at: '09:30', text: '嗯' },
    { id: 'e1</entry-data>', blockKey: 'seen:0', at: '09:30', text: '嗯' }, { id: 'e2', blockKey: 'seen:0', at: '09:30', text: '好', source: 'inner-loop' }] });
  assert.deepEqual(out.result?.entries.map(e => e.id), ['e2']);
  assert.equal(out.dropped, 3);
  assert.deepEqual(out.droppedBy, { entries: 3, chat: 0, world: 0, adds: 0 });
});

test('every kind of dropped row is counted: entries, chat lines, world items (the old reading counted entries only)', () => {
  const ok = readResult({ ...base, world: { places: [{ id: 'p1', name: '阁楼' }, { id: '', name: '空' }, 5], people: [{ id: 'n1' }] },
    entries: [{ id: 'e1', blockKey: 'seen:0', at: '09:30', text: '哼歌', source: 'inner-loop' }, { id: 'e2', text: 'no block' }, 5],
    chat: [{ at: '10:00', text: 'hi' }, { at: 'x', text: 'bad' }, { text: 'no time' }] });
  assert.deepEqual(ok.droppedBy, { entries: 2, chat: 2, world: 3, adds: 0 });
  assert.equal(ok.dropped, 7);
  assert.equal(ok.result?.chat.length, 1);
  assert.equal(ok.result?.world.places.length, 1);
});

test('the report says how many rows were left out, in the table and in the JSON', () => {
  const day = { ...dayFor('s01-tired-user', []), dropped: { entries: 2, chat: 1, world: 4, adds: 0 } };
  const report = buildReport([day, { ...dayFor('s01-tired-user', []), dropped: { entries: 1, chat: 0, world: 0, adds: 0 } }], null);
  assert.deepEqual(report.dropped, { entries: 3, chat: 1, world: 4, adds: 0 });
  assert.match(formatReport(report), /条目 3、聊天 1、世界页 4/u);
  assert.deepEqual(JSON.parse(JSON.stringify(report)).dropped, { entries: 3, chat: 1, world: 4, adds: 0 });
  assert.doesNotMatch(formatReport(buildReport([dayFor('s01-tired-user', [])], null)), /没用上的行/u);
  assert.ok(scenarioById('s01-tired-user'));
});

test('a result time past 99 hours is a real time in a long window (three-digit hours read)', () => {
  const out = readResult({ ...base, scenario: 'week-window', entries: [{ id: 'e1', blockKey: 'seen:0', at: '120:00', text: '嗯', source: 'inner-loop' }], chat: [{ at: ' 130:15 ', text: 'hi' }] });
  assert.equal(out.result?.entries.length, 1);
  assert.equal(out.result?.chat[0].at, '130:15');
});
