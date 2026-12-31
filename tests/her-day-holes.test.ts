// 她的一天 (I-287 step 1b2): the pure sums of the holes (shared/memory/her-day/timeline.ts). A hole is where the ledger knows nothing: before its first
// record, and each stretch it says so (「允许记录」 was off). It runs on until the next state recorded after it, so the state before it never carries
// across; no gap and no block of any kind is in it; the time with the user on either side of it is two sessions, never one counted twice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDayBlocks, unknownStretches, unseenGaps } from '../shared/memory/her-day/timeline';
import { at, calendar, HOUR, MIN } from './her-day-support';

const T0 = at('2026-12-10', '09:00');
const h = (ms: number) => (ms - T0) / HOUR;
const rows = (list: ReadonlyArray<{ from: number; to: number }>) => list.map(s => [h(s.from), h(s.to)]);

test('the holes: before the first record, and each unrecorded stretch until the next state recorded after it (until now when there is none)', () => {
  const changes = [{ at: T0, seen: false, reason: 'hidden' as const }, { at: T0 + 4 * HOUR, seen: true }];
  assert.deepEqual(rows(unknownStretches({ changes, unrecorded: [{ from: T0 + 2 * HOUR, to: T0 + 3 * HOUR }], now: T0 + 6 * HOUR })).slice(1), [[2, 4]], 'it runs on to the next state');
  assert.deepEqual(unknownStretches({ changes, now: T0 + 6 * HOUR })[0], { from: 0, to: T0 }, 'nothing is known before the first record');
  assert.deepEqual(rows(unknownStretches({ changes: changes.slice(0, 1), unrecorded: [{ from: T0 + 2 * HOUR, to: T0 + 3 * HOUR }], now: T0 + 6 * HOUR })).slice(1), [[2, 6]], 'no state after it: up to now');
  const closedFirst = unknownStretches({ changes, closed: [{ from: T0 - 8 * HOUR, to: T0, reason: 'closed' }], now: T0 + 6 * HOUR });
  assert.equal(closedFirst[0].to, T0 - 8 * HOUR, 'a closed stretch noted before the first change is known');
  assert.deepEqual(unknownStretches({ changes: [], now: T0 }), [{ from: 0, to: T0 }], 'an empty ledger knows nothing');
});

test('unseen stretches with holes: what came before the hole is a finished stretch, nothing in it or in its run-on is unseen, the state before never carries across', () => {
  const changes = [{ at: T0, seen: false, reason: 'hidden' as const }, { at: T0 + 4 * HOUR, seen: false, reason: 'hidden' as const }, { at: T0 + 5 * HOUR, seen: true }];
  const holes = unknownStretches({ changes, unrecorded: [{ from: T0 + 2 * HOUR, to: T0 + 3 * HOUR }], now: T0 + 6 * HOUR });
  const { gaps, open } = unseenGaps({ changes, holes, now: T0 + 6 * HOUR });
  assert.deepEqual(rows(gaps), [[0, 2], [4, 5]]);
  assert.equal(open, null);
  // Still unseen at now, but a hole with no state after it began: the part before is finished, nothing is open.
  const going = [{ at: T0, seen: false, reason: 'hidden' as const }];
  const holes2 = unknownStretches({ changes: going, unrecorded: [{ from: T0 + 2 * HOUR, to: T0 + 3 * HOUR }], now: T0 + 6 * HOUR });
  const second = unseenGaps({ changes: going, holes: holes2, now: T0 + 6 * HOUR });
  assert.deepEqual(rows(second.gaps), [[0, 2]]);
  assert.equal(second.open, null);
  // Without holes nothing changes.
  assert.deepEqual(rows(unseenGaps({ changes, now: T0 + 6 * HOUR }).gaps), [[0, 5]]);
});

test('the time bar with a hole: no block in it, and the time with the user on either side of it is two sessions with their own counts', () => {
  const interactions = [{ at: T0, kind: 'chat' as const }, { at: T0 + 2 * MIN, kind: 'pat' as const }, { at: T0 + 7 * MIN, kind: 'chat' as const }];
  const hole = { from: T0 + 4 * MIN, to: T0 + 6 * MIN };
  const blocks = buildDayBlocks({ day: T0, calendar, lifeLog: [{ activity: 'humming', from: T0 - HOUR, to: T0 + HOUR }], interactions, gaps: [], holes: [hole] });
  assert.deepEqual(blocks.filter(b => b.from < hole.to && hole.from < b.to), [], 'nothing in the hole');
  const withYou = blocks.filter(b => b.kind === 'with-you');
  assert.deepEqual(withYou.map(b => b.kind === 'with-you' ? [b.chats, b.pats] : null), [[1, 1], [1, 0]], 'never one session counted on both sides');
  const plain = buildDayBlocks({ day: T0, calendar, lifeLog: [], interactions, gaps: [] });
  assert.deepEqual(plain.filter(b => b.kind === 'with-you').map(b => b.kind === 'with-you' ? [b.chats, b.pats] : null), [[2, 1]], 'without the hole it is one session');
});
