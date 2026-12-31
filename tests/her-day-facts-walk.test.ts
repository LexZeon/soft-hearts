// 她的一天 (I-287, after the step 1b2 merge): every ledger has a hole that reaches back from its first record to the beginning of time, and a
// day with nothing known on it does not end the days in a row. The count must still stop at the first day she was there for: walking the whole cap
// (400 days of calendar sums) on every chat turn is waste, and it is the same answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineFacts } from '../shared/memory/her-day/facts';
import type { HerDayBlock, HerDayCalendar } from '../shared/memory/her-day/types';
import { calendar as zone8 } from './her-day-support';

const H = 3_600_000, DAY = 24 * H;
const now = Date.UTC(2026, 11, 10, 7, 0, 0); // 15:00 in the fixture's zone
const seen = (from: number): HerDayBlock => ({ kind: 'seen', id: 's', from, to: from + H, activity: 'humming' });
/** The calendar, counting how often a day's start is asked for. */
function counting(): { calendar: HerDayCalendar; asked: () => number } {
  let n = 0;
  return { calendar: { ...zone8, dayStart: at => { n++; return zone8.dayStart(at); } }, asked: () => n };
}

test('days in a row with the hole before the first record: the same count, and the walk ends at the first day she was there', () => {
  const blocks = [seen(now - 3 * H), seen(now - DAY - 3 * H), seen(now - 2 * DAY - 3 * H)];
  const leading = [{ from: 0, to: now - 2 * DAY - 4 * H }];
  const { calendar, asked } = counting();
  const facts = timelineFacts({ now, calendar, blocks, gaps: [], open: null, lastInteractionAt: null, holes: leading });
  assert.equal(facts.daysInARow, 3);
  assert.ok(asked() < 20, `asked for a day's start ${asked()} times: it walked into the hole`);
  assert.equal(timelineFacts({ now, calendar: zone8, blocks, gaps: [], open: null, lastInteractionAt: null }).daysInARow, 3, 'the same without holes');
});

test('a day nothing is known about is still skipped, not counted and not the end (the rule the walk keeps)', () => {
  // there today and three days ago; the two days between are a hole (the switch was off)
  const blocks = [seen(now - 3 * H), seen(now - 3 * DAY - 3 * H)];
  const off = [{ from: zone8.dayStart(now - 2 * DAY), to: zone8.dayStart(now) }];
  assert.equal(timelineFacts({ now, calendar: zone8, blocks, gaps: [], open: null, lastInteractionAt: null, holes: off }).daysInARow, 2);
  // without the hole those two days are days she was known to be away: the run is today only
  assert.equal(timelineFacts({ now, calendar: zone8, blocks, gaps: [], open: null, lastInteractionAt: null }).daysInARow, 1);
});

test('nothing she was there for at all: zero, without a walk', () => {
  const { calendar, asked } = counting();
  assert.equal(timelineFacts({ now, calendar, blocks: [], gaps: [], open: null, lastInteractionAt: null, holes: [{ from: 0, to: now }] }).daysInARow, 0);
  assert.ok(asked() < 5, String(asked()));
});
