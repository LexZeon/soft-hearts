// 她的一天 (I-287 step 1b): the experience-journal line for a batch of entries carries numbers and closed words only: never a word she wrote, a name, or a card.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMemoryJournalEntry, describeMemoryJournalEntry, memoryJournalReason } from '../shared/memory/journal-entries';
import { FIRST, makeWorld, stamp } from './her-day-host-support';

const SECRET = '只有她知道的一句话', NAME = '阿福的小屋';

test('the line is built from closed fields: unknown fields, text and unknown drop reasons are not carried', () => {
  const built = buildMemoryJournalEntry('her-day', { source: 'return', kept: 2, worldItems: 5, text: SECRET, name: NAME, dropped: { 'note-like': 1, duplicate: 2, [SECRET]: 4, 'not-a-reason': 3 } }, FIRST);
  assert.ok(built && built.type === 'her-day');
  assert.deepEqual(built, { type: 'her-day', characterId: FIRST, source: 'return', kept: 2, dropped: { duplicate: 2, 'note-like': 1 }, worldItems: 5 });
  const everything = JSON.stringify(built) + memoryJournalReason(built) + describeMemoryJournalEntry(built, memoryJournalReason(built), (text: string, ...rest: unknown[]) => text.replace(/\{(\d+)\}/gu, (_m, n) => String(rest[Number(n)])));
  assert.equal(everything.includes(SECRET), false);
  assert.equal(everything.includes(NAME), false);
  assert.equal(buildMemoryJournalEntry('her-day', { source: 'somewhere', kept: 1, worldItems: 0 }, FIRST), null);
  assert.equal(buildMemoryJournalEntry('her-day', { source: 'chat', kept: -1, worldItems: 0 }, FIRST), null);
  assert.equal(buildMemoryJournalEntry('her-day', { source: 'chat', kept: 1, worldItems: 'many' }, FIRST), null);
});

test('what the host hands the journal after a batch has exactly the numbers and nothing else, whatever the entries said', async () => {
  const w = makeWorld({ start: stamp('2026-12-10', '09:00') });
  try {
    w.state.note = text => text.includes('像笔记');
    w.tickAt(stamp('2026-12-10', '09:00'));
    const outcome = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: `窗外有一只鸟，${SECRET}` }, { text: '这条像笔记一样' }, { text: `窗外有一只鸟，${SECRET}` }] });
    assert.equal(outcome.kept.length, 1);
    assert.equal(w.state.journal.length, 1);
    const line = w.state.journal[0];
    assert.deepEqual(Object.keys(line).sort(), ['characterId', 'dropped', 'kept', 'source', 'worldItems']);
    assert.deepEqual({ ...line, dropped: Object.keys(line.dropped).sort() }, { characterId: FIRST, source: 'chat', kept: 1, dropped: ['duplicate', 'note-like'], worldItems: 0 });
    assert.equal(JSON.stringify(line).includes(SECRET), false);
    const built = buildMemoryJournalEntry('her-day', line as unknown as Record<string, unknown>, FIRST);
    assert.ok(built);
    assert.equal(JSON.stringify(built).includes('鸟'), false);
  } finally { w.cleanup(); }
});
