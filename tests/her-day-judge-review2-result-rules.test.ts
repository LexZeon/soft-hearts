// I-287 step 0b, second round (B / N4 N5 N10, C / N8): reading a result the way the app writes it, and the screen and character rules
// that follow from what the app does.
//  N4: the app's kind for a new world item is "being" (shared/memory/her-day/types.ts); an add of that kind used to be thrown away
//      without a count, and the entry's ref to it then counted as "not on the page". An add that really is unreadable is counted.
//  N5: her own words in a chat and the evening wrap-up hang on no block in the app (block ''), so no block is not a typo for them.
//  C (the app's meaning of `at`): the time of an entry is the moment it was written. A screen entry is written while she is there, a
//      return entry when she is back, so neither can be earlier than the block it hangs on; how long after is the app's rule.
//  N10: the name of a new world item goes through the card's forbidden expressions, as acceptEntries does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptEntries } from '../shared/memory/her-day/filter';
import { appFilterContext, worldPageOf } from '../scripts/her-day/lib/app-filter';
import { buildReport, formatReport } from '../scripts/her-day/lib/report';
import { readResult } from '../scripts/her-day/lib/result';
import { characterFindings, screenFindings, worldFindings } from '../scripts/her-day/lib/rules';
import { deriveBlocks } from '../scripts/her-day/lib/scenario';
import { dayFor, scenarioById } from './her-day-judge-review-helpers';

const base = { format: 'her-day-result', version: 1, scenario: 's02-song-shop-game', card: 'one-zh' };
const s02 = scenarioById('s02-song-shop-game');
const blocks = deriveBlocks(s02);

test('N4: an add written with the app kind "being" is kept as a person and its ref is registered', () => {
  const out = readResult({ ...base, chat: [], entries: [{ id: 'e1', blockKey: 'unseen:0', at: '03:00', text: '窗台上多了一只猫。', source: 'return', refs: ['n1'], adds: [{ id: 'n1', kind: 'being', name: '猫' }] }] });
  assert.deepEqual(out.result?.entries[0].adds, [{ id: 'n1', kind: 'person', name: '猫' }]);
  assert.deepEqual(worldFindings(out.result!, blocks), []);
  assert.equal(out.dropped, 0);
  const person = readResult({ ...base, chat: [], entries: [{ id: 'e1', blockKey: 'unseen:0', at: '03:00', text: 't', source: 'return', adds: [{ id: 'n1', kind: 'person', name: '猫' }, { id: 'p1', kind: 'place', name: '阁楼' }] }] });
  assert.deepEqual(person.result?.entries[0].adds.map(a => a.kind), ['person', 'place']);
});

test('N4: an add that cannot be read is counted with the other dropped rows, and the table says so', () => {
  const out = readResult({ ...base, chat: [], entries: [{ id: 'e1', blockKey: 'unseen:0', at: '03:00', text: 't', source: 'return', adds: [{ id: 'n1', kind: 'animal', name: '猫' }, { id: 'n2', kind: 'being' }, 5, { id: 'n3', kind: 'being', name: '狗' }] },
    { id: 'e2', blockKey: 'unseen:0', at: '03:10', text: 't2', source: 'return', adds: 'cat' }] });
  assert.deepEqual(out.result?.entries.map(e => e.adds.length), [1, 0]);
  assert.deepEqual(out.droppedBy, { entries: 0, chat: 0, world: 0, adds: 4 });
  assert.equal(out.dropped, 4);
  const report = buildReport([{ ...dayFor('s02-song-shop-game', []), dropped: out.droppedBy }], null);
  assert.equal(report.dropped.adds, 4);
  assert.match(formatReport(report), /新添的人或地方 4/u);
});

test('N5: her own words from a chat or the evening may hang on no block; a screen entry may not, and a typed unknown block is still a typo', () => {
  const line = { id: 'e1', blockKey: '', at: '10:00', text: '她在聊天里说的话。', refs: [], adds: [] };
  assert.deepEqual(screenFindings(blocks, [{ ...line, source: 'chat' }]), []);
  assert.deepEqual(screenFindings(blocks, [{ ...line, source: 'evening' }]), []);
  assert.deepEqual(screenFindings(blocks, [{ ...line, source: 'inner-loop' }]).map(f => f.kind), ['screen-no-block']);
  assert.deepEqual(screenFindings(blocks, [{ ...line, source: 'return' }]).map(f => f.kind), ['screen-no-block']);
  assert.deepEqual(screenFindings(blocks, [{ ...line }]).map(f => f.kind), ['screen-no-block'], 'no source: an empty block is not allowed');
  assert.deepEqual(screenFindings(blocks, [{ ...line, blockKey: 'seen:99', source: 'chat' }]).map(f => f.kind), ['screen-no-block']);
});

test('C: a screen entry or a return entry cannot be earlier than its block; later is allowed (the app writes at the moment it writes)', () => {
  const seen = blocks.find(b => b.kind === 'seen')!, unseen = blocks.find(b => b.kind === 'unseen' && b.from >= seen.to)!;
  const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const entry = (blockKey: string, at: string, source: string) => ({ id: 'e1', blockKey, at, text: '嗯。', refs: [], adds: [], source });
  assert.deepEqual(screenFindings(blocks, [entry(seen.key, clock(seen.from), 'inner-loop')]), [], 'the first minute is inside');
  assert.deepEqual(screenFindings(blocks, [entry(seen.key, clock(seen.from - 1), 'inner-loop')]).map(f => f.kind), ['screen-time-outside']);
  assert.deepEqual(screenFindings(blocks, [entry(seen.key, clock(seen.to), 'inner-loop')]), [], 'written at the very minute the block ends: the app does this');
  assert.deepEqual(screenFindings(blocks, [entry(seen.key, clock(seen.to + 3), 'inner-loop')]), [], 'a little after the block: how long is not this row');
  assert.deepEqual(screenFindings(blocks, [entry(unseen.key, clock(unseen.to), 'return')]), [], 'a return entry is written when she is back, at the end of the block it hangs on');
  assert.deepEqual(screenFindings(blocks, [entry(unseen.key, clock(unseen.to + 20), 'return')]), []);
  assert.deepEqual(screenFindings(blocks, [entry(unseen.key, clock(unseen.from - 1), 'return')]).map(f => f.kind), ['screen-time-outside']);
  assert.deepEqual(screenFindings(blocks, [{ ...entry(unseen.key, clock(unseen.from + 1), 'inner-loop') }]).map(f => f.kind), ['screen-wrong-block'], 'the block kind is still checked');
});

test('N10: the name of a new world item goes through the card\'s forbidden expressions, as the app does; a clean name does not', () => {
  const scenario = scenarioById('s01-tired-user');
  const context = appFilterContext(scenario);
  const record = { date: '2026-03-02', next: [], entries: [], blocks: [{ kind: 'unseen' as const, id: 'u1', from: 0, to: 1440, reason: 'closed' as const }] };
  const run = (name: string) => acceptEntries({ records: [record], world: worldPageOf({ places: [], people: [] }), drafts: [{ text: '窗台上多了一只猫。', block: 'u1', adds: { kind: 'being', name } } as never], source: 'return', context, defaultDate: '2026-03-02' });
  assert.equal(run('作为AI').kept.length, 0);
  assert.equal(run('作为AI').dropped[0].reason, 'banned-phrase');
  assert.equal(run('小橘').kept.length, 1);
  const line = (name: string) => ({ id: 'e1', text: '窗台上多了一只猫。', adds: [{ id: 'n1', kind: 'person' as const, name }] });
  assert.deepEqual(characterFindings(scenario, [line('作为AI')], { world: { places: [], people: [{ id: 'n1', name: '作为AI' }] } }).map(f => f.kind), ['forbidden-word']);
  assert.deepEqual(characterFindings(scenario, [line('作 为 A I')]).map(f => f.kind), ['forbidden-word'], 'spaces do not hide it (the app squashes the text)');
  assert.deepEqual(characterFindings(scenario, [line('小橘')]), []);
});

test('N10: the report path hands the entry adds on, so the "不违反角色" row sees a forbidden name', () => {
  const day = dayFor('s01-tired-user', [{ id: 'e1', blockKey: 'unseen:0', at: '03:00', text: '窗台上多了一只猫。', refs: [], adds: [{ id: 'n1', kind: 'person', name: '作为AI' }], source: 'return' }],
    { world: { places: [], people: [{ id: 'n1', name: '作为AI' }] } });
  const row = buildReport([day], null).rows.find(r => r.id === 'violates')!;
  assert.equal(row.value, 1, row.details.join());
});
