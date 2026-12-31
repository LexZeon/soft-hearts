// Counterexample 10 (I-287 1a review): on the local day the clock goes back, the same wall-clock minute
// happens twice. planReturn names the second stretch uHHMM (its wall clock), while buildDayBlocks
// stores it as uHHMM_2, so an away entry the model writes against the plan's id hangs on the wrong
// unseen stretch. Rule 3 (the entry must hang on the stretch it is about) + the plan/record ids.
//
// The calendar below is an ordinary 25-hour fall-back day: 2026-11-01 (UTC+8 base), at 02:00 the clock
// goes back to 01:00, so 01:10 happens at real T0+1h10m and again at real T0+2h10m.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { HerDayCalendar } from '../shared/memory/her-day/types';
import { buildDayBlocks, planReturn } from '../shared/memory/her-day/timeline';
import { DAY, HOUR, MIN, OFFSET } from './her-day-review-support';

const T0 = Date.parse('2026-10-31T16:00:00Z'); // 2026-11-01 00:00 local
const wall = (ms: number) => (ms >= T0 + 2 * HOUR ? ms - HOUR : ms); // the local wall clock, as UTC
const unshift = (w: number) => (w === T0 ? T0 : w > T0 ? w + HOUR : w); // a wall-clock instant back to real time
const dstCalendar: HerDayCalendar = {
  dateKey: ms => new Date(wall(ms) + OFFSET).toISOString().slice(0, 10),
  dayStart: ms => unshift(Math.floor((wall(ms) + OFFSET) / DAY) * DAY - OFFSET),
  nextDayStart: ms => dstCalendar.dayStart(ms) === T0 ? T0 + 25 * HOUR : dstCalendar.dayStart(ms) + DAY,
  minuteOfDay: ms => Math.floor(((((wall(ms) + OFFSET) % DAY) + DAY) % DAY) / MIN),
};

const first = { from: T0 + HOUR + 10 * MIN, to: T0 + HOUR + 45 * MIN, reason: 'hidden' as const }; // 01:10, first pass
const second = { from: T0 + 2 * HOUR + 10 * MIN, to: T0 + 2 * HOUR + 45 * MIN, reason: 'locked' as const }; // 01:10, second pass

test('planReturn mints the same block id buildDayBlocks stores for the second 01:10', () => {
  assert.equal(dstCalendar.minuteOfDay(first.from), dstCalendar.minuteOfDay(second.from), 'both start at local 01:10');
  const built = buildDayBlocks({ day: T0 + 12 * HOUR, calendar: dstCalendar, lifeLog: [], interactions: [], gaps: [first, second] });
  const stored = built.find(b => b.from === second.from);
  assert.ok(stored, 'the second stretch is on the bar');
  const planned = planReturn(second, dstCalendar).pieces[0].block;
  assert.equal(planned.id, stored.id, 'the id the model is told to use is the id the day record stores');
  assert.notEqual(built.find(b => b.from === first.from)?.id, stored.id, 'the two stretches have different ids');
});
