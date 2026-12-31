// Counterexample 1 (I-287 1a review): a later line that parses as JSON but whose parts are the
// wrong shape must not replace the good day / world line before it. Rule 8: "一行坏了不连累别的行".
import assert from 'node:assert/strict';
import test from 'node:test';
import { readStore, serializeDay, serializeWorld } from '../shared/memory/her-day/storage';
import { at, emptyRecord, world } from './her-day-review-support';

test('a later day line whose blocks/entries are not arrays does not erase the good day before it', () => {
  const good = {
    ...emptyRecord('2026-12-10'),
    entries: [{ id: 'e1', block: '', at: at('2026-12-10', '10:00'), text: '哼了首歌。', source: 'chat' as const, keep: false, tell: 'private' as const, uses: [] }],
  };
  const broken = JSON.stringify({ v: 1, type: 'day', date: '2026-12-10', blocks: 'nope', entries: [] });
  const read = readStore([serializeDay(good), broken].join('\n'));
  assert.equal(read.days.length, 1);
  assert.equal(read.days[0].entries.length, 1, 'the good line is not replaced by an empty record');
  assert.equal(read.dropped, 1, 'the broken line is counted as dropped');
});

test('a later world line whose items are not an array does not erase the good world page', () => {
  const read = readStore([serializeWorld(world()), JSON.stringify({ v: 1, type: 'world', items: 'nope' })].join('\n'));
  assert.equal(read.world?.items.length, 8, 'the good world page is still there');
});
