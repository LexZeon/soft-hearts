// 她的一天 (I-287 step 1b): the local calendar the host builds from a zone offset. The time zone is always handed in (never the process's own), and the
// daylight-saving days (23 and 25 hours) are the point: a time bar cut at local midnight must follow them without a gap or an overlap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { localCalendar, systemZoneOffset, type ZoneOffset } from '../electron/memory/her-day/calendar';
import { buildDayBlocks, splitByDate } from '../shared/memory/her-day/timeline';
import type { HerDayBlock } from '../shared/memory/her-day/types';

const MIN = 60_000, HOUR = 60 * MIN;
/** New York in 2026: summer time began 2026-03-08 02:00 (07:00 UTC) and ends 2026-11-01 02:00 (06:00 UTC). */
const newYork: ZoneOffset = ms => (ms >= Date.UTC(2026, 2, 8, 7) && ms < Date.UTC(2026, 10, 1, 6) ? -240 : -300);
const ny = localCalendar(newYork);
/** Local time in New York as an instant. */
const at = (y: number, m: number, d: number, h = 0, min = 0) => {
  let guess = Date.UTC(y, m - 1, d, h, min) + 300 * MIN;
  guess = Date.UTC(y, m - 1, d, h, min) - newYork(guess) * MIN;
  return guess;
};

test('an ordinary day is 24 hours and its local date, start and minute are what the clock says', () => {
  const noon = at(2026, 1, 15, 12, 30);
  assert.equal(ny.dateKey(noon), '2026-01-15');
  assert.equal(ny.dayStart(noon), at(2026, 1, 15));
  assert.equal(ny.nextDayStart(noon), at(2026, 1, 16));
  assert.equal(ny.nextDayStart(noon) - ny.dayStart(noon), 24 * HOUR);
  assert.equal(ny.minuteOfDay(noon), 12 * 60 + 30);
  assert.equal(ny.minuteOfDay(ny.dayStart(noon)), 0);
  assert.equal(ny.minuteOfDay(ny.nextDayStart(noon) - 1), 1439);
});

test('the day summer time begins is 23 hours, the day it ends is 25 hours', () => {
  const spring = at(2026, 3, 8, 15), fall = at(2026, 11, 1, 15);
  assert.equal(ny.nextDayStart(spring) - ny.dayStart(spring), 23 * HOUR);
  assert.equal(ny.nextDayStart(fall) - ny.dayStart(fall), 25 * HOUR);
  assert.equal(ny.dateKey(ny.dayStart(spring)), '2026-03-08');
  assert.equal(ny.dateKey(ny.dayStart(spring) - 1), '2026-03-07');
  assert.equal(ny.dateKey(ny.nextDayStart(fall) - 1), '2026-11-01');
  assert.equal(ny.dateKey(ny.nextDayStart(fall)), '2026-11-02');
  // Every moment of those days belongs to the day that contains it (no instant falls between two days).
  for (const day of [spring, fall]) {
    const start = ny.dayStart(day), end = ny.nextDayStart(day);
    for (let t = start; t < end; t += 15 * MIN) { assert.equal(ny.dayStart(t), start, new Date(t).toISOString()); assert.equal(ny.nextDayStart(t), end); }
  }
});

test('a stretch nobody saw that crosses the short and the long day is cut into pieces that touch and add up, and the day bars do not overlap', () => {
  const span = { from: at(2026, 3, 7, 20), to: at(2026, 3, 9, 10) };
  const pieces = splitByDate(span, ny);
  assert.deepEqual(pieces.map(p => ny.dateKey(p.from)), ['2026-03-07', '2026-03-08', '2026-03-09']);
  assert.equal(pieces[1].to - pieces[1].from, 23 * HOUR);
  for (let i = 1; i < pieces.length; i++) assert.equal(pieces[i].from, pieces[i - 1].to);
  assert.equal(pieces.reduce((sum, p) => sum + p.to - p.from, 0), span.to - span.from);

  for (const [day, hours] of [[at(2026, 3, 8, 12), 23], [at(2026, 11, 1, 12), 25]] as const) {
    const blocks = buildDayBlocks({ day, calendar: ny, lifeLog: [{ activity: 'humming', from: ny.dayStart(day) + 3 * HOUR, to: ny.dayStart(day) + 4 * HOUR }], interactions: [],
      gaps: [{ from: ny.dayStart(day) - 10 * HOUR, to: ny.dayStart(day) + 2 * HOUR, reason: 'sleep' }, { from: ny.dayStart(day) + 20 * HOUR, to: ny.nextDayStart(day) + 5 * HOUR, reason: 'closed' }] });
    const sorted = blocks.slice().sort((a: HerDayBlock, b: HerDayBlock) => a.from - b.from);
    for (let i = 0; i < sorted.length; i++) {
      assert.ok(sorted[i].from >= ny.dayStart(day) && sorted[i].to <= ny.nextDayStart(day), 'a block only holds its own day');
      if (i) assert.ok(sorted[i].from >= sorted[i - 1].to, 'no overlap');
    }
    assert.equal(sorted[0].from, ny.dayStart(day));
    assert.equal(sorted[sorted.length - 1].to, ny.nextDayStart(day));
    assert.equal(ny.nextDayStart(day) - ny.dayStart(day), hours * HOUR);
  }
});

test('a zone whose clock jumps at midnight still finds the first moment of the date', () => {
  // On 2026-06-10 the local clock jumps from 23:59:59 of the 9th straight to 01:00:00 of the 10th: local midnight does not exist.
  const jump = Date.UTC(2026, 5, 10, 0);
  const odd = localCalendar(ms => (ms < jump ? 0 : 60));
  const noon = Date.UTC(2026, 5, 10, 12);
  assert.equal(odd.dateKey(noon), '2026-06-10');
  assert.equal(odd.dayStart(noon), jump);
  assert.equal(odd.dateKey(jump - 1), '2026-06-09');
  assert.equal(odd.nextDayStart(noon), Date.UTC(2026, 5, 10, 23));
  assert.equal(odd.minuteOfDay(jump), 60);
});

test('a bad clock does not throw: the date of a number that is not a time is some date, and the minute stays inside the day', () => {
  for (const bad of [NaN, Infinity, -Infinity, 1e300]) {
    assert.match(ny.dateKey(bad), /^\d{4}-\d{2}-\d{2}$/);
    const minute = ny.minuteOfDay(bad);
    assert.ok(minute >= 0 && minute < 1440);
    assert.ok(Number.isFinite(ny.dayStart(bad)));
  }
  assert.ok(Number.isFinite(localCalendar(() => NaN).dayStart(Date.UTC(2026, 0, 1))));
});

test('the default calendar reads the process zone through Date and holds the same rules whatever that zone is', () => {
  const system = localCalendar();
  for (const day of [Date.UTC(2026, 0, 15, 12), Date.UTC(2026, 2, 8, 12), Date.UTC(2026, 2, 29, 12), Date.UTC(2026, 9, 25, 12), Date.UTC(2026, 10, 1, 12)]) {
    for (let step = -30; step <= 30; step++) {
      const t = day + step * HOUR, start = system.dayStart(t), end = system.nextDayStart(t);
      assert.ok(start <= t && t < end, 'the instant is inside its day');
      assert.equal(system.dayStart(end - 1), start);
      assert.equal(system.dayStart(end), end);
      assert.notEqual(system.dateKey(end), system.dateKey(start));
      const length = end - start;
      assert.ok(length >= 22 * HOUR && length <= 26 * HOUR);
    }
  }
  assert.equal(systemZoneOffset(Date.UTC(2026, 5, 1)), -new Date(Date.UTC(2026, 5, 1)).getTimezoneOffset());
});

// Codex T-697. The system calendar has no history of where the computer has been (after a change of zone every past instant is read in the new one), so these two do
// not happen to a user today; they are the contract of nextDayStart for any offset that depends on the instant, which splitByDate leans on.
const EAST = Date.UTC(2026, 0, 20, 22), WEST = Date.UTC(2026, 0, 21, 18);
const eastward = localCalendar(ms => (ms < EAST ? -600 : 540)), westward = localCalendar(ms => (ms < WEST ? 540 : -600));
const named = (pieces: Array<{ from: number; to: number }>, cal: typeof ny) => pieces.map(p => [cal.dateKey(p.from), p.from, p.to]);

test('a clock moved far east in the middle of the 20th: the 21st begins at that instant, not at the midnight after it', () => {
  const from = EAST - HOUR, midnight = Date.UTC(2026, 0, 21, 15), to = midnight + HOUR;
  assert.equal(eastward.nextDayStart(from), EAST);
  assert.deepEqual(named(splitByDate({ from, to }, eastward), eastward), [['2026-01-20', from, EAST], ['2026-01-21', EAST, midnight], ['2026-01-22', midnight, to]]);
});

test('a clock moved far west, back into a date that was over: each stretch is its own piece, none is joined to the date after it', () => {
  const first = Date.UTC(2026, 0, 21, 15), second = Date.UTC(2026, 0, 22, 10), from = first - HOUR, to = second + HOUR;
  assert.deepEqual(named(splitByDate({ from, to }, westward), westward),
    [['2026-01-21', from, first], ['2026-01-22', first, WEST], ['2026-01-21', WEST, second], ['2026-01-22', second, to]]);
});

test('whatever the clock did, the next day starts after the instant asked about, and the date is one and the same until then', () => {
  for (const [cal, middle] of [[eastward, EAST], [westward, WEST], [ny, Date.UTC(2026, 2, 8, 7)], [ny, Date.UTC(2026, 10, 1, 6)]] as const) {
    for (let t = middle - 60 * HOUR; t <= middle + 60 * HOUR; t += 30 * MIN) {
      const next = cal.nextDayStart(t), key = cal.dateKey(t), when = new Date(t).toISOString();
      assert.ok(next > t, when);
      assert.notEqual(cal.dateKey(next), key, when);
      for (let u = t; u < next; u += 30 * MIN) assert.equal(cal.dateKey(u), key, when);
      assert.equal(cal.dateKey(next - 1), key, when);
    }
  }
});
