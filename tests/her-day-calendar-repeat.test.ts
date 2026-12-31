// 她的一天 (I-287 step 1b2): two corners of the host's calendar (electron/memory/her-day/calendar.ts) found by DeepSeek's counterexample review (C1, C2),
// its tests taken in as they were written, with the imports moved.
// C1: a zone that moves across the date line lives one local date twice (Kwajalein, 1969-09-30: UTC+11 to UTC-12, a 47-hour day). nextDayStart
//     guessed "30 hours after the day began" and fell back to start + 24 h inside the same date: nextDayStart(x) <= x, and splitByDate gave two
//     pieces with one date. The rule now: for any zone that depends only on the instant, nextDayStart(x) > x and its date is another one.
// C2: an absurdly large time cut to the last second of 9999, plus a zone east of UTC, gave the key '+010000-01'. Keys are always YYYY-MM-DD.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { localCalendar } from '../electron/memory/her-day/calendar';
import { splitByDate } from '../shared/memory/her-day/timeline';
import { serializeLedger, emptyLedger } from '../electron/memory/her-day/ledger';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, makeWorld, settle } from './her-day-host-support';

const HOUR = 3_600_000;
const SWITCH = Date.UTC(1969, 8, 30, 13, 0);
const kwajalein = (ms: number): number => (ms < SWITCH ? 660 : -720);
const cal = localCalendar(kwajalein);

test('a 47-hour day: nextDayStart is after every instant and on another date', () => {
  const inside = SWITCH + 6 * HOUR; // an ordinary instant in the second 09-30
  const start = cal.dayStart(inside);
  assert.equal(cal.dateKey(start), '1969-09-30', 'fixture: the day that began is 09-30');
  assert.ok(start <= inside);
  const next = cal.nextDayStart(inside);
  assert.ok(next > inside, `nextDayStart(x) must be after x (it is ${new Date(next).toISOString()}, x is ${new Date(inside).toISOString()})`);
  assert.equal(cal.dateKey(next), '1969-10-01');
  for (const x of [SWITCH - 20 * HOUR, SWITCH - 1, SWITCH, SWITCH + 1, SWITCH + 30 * HOUR]) {
    const n = cal.nextDayStart(x);
    assert.ok(n > x && cal.dateKey(n) !== cal.dateKey(x), `at ${new Date(x).toISOString()}`);
  }
  // An ordinary zone is unchanged: one day is 24 hours.
  const east = localCalendar(() => 480), noon = Date.UTC(2026, 11, 10, 4);
  assert.equal(east.nextDayStart(noon) - east.dayStart(noon), 24 * HOUR);
});

test('a 47-hour day: splitByDate gives one piece per date, end to end, adding up to the span', () => {
  const span = { from: SWITCH - 20 * HOUR, to: SWITCH + 24 * HOUR };
  const pieces = splitByDate(span, cal);
  assert.deepEqual(pieces.map(p => cal.dateKey(p.from)), ['1969-09-30', '1969-10-01']);
  for (let i = 1; i < pieces.length; i++) assert.equal(pieces[i].from, pieces[i - 1].to);
  assert.equal(pieces.reduce((sum, p) => sum + (p.to - p.from), 0), span.to - span.from);
});

test('an absurdly large time in a zone east of UTC still gives a YYYY-MM-DD key', () => {
  const east = localCalendar(() => 480);
  for (const bad of [Number.MAX_SAFE_INTEGER, 1e300, 8.64e15]) {
    const key = east.dateKey(bad);
    assert.match(key, /^\d{4}-\d{2}-\d{2}$/u, `dateKey(${bad}) is ${JSON.stringify(key)}`);
    assert.ok(Number.isFinite(east.dayStart(bad)));
    assert.ok(east.dayStart(bad) <= Math.max(bad, 253_402_300_799_000));
  }
});

test('on the host: every piece of a return plan on the 47-hour day names a block that is really in the stored day', async () => {
  // The same date-line shape in 2026 (the ledger only takes times >= 0).
  const HOST_SWITCH = Date.UTC(2026, 11, 10, 13, 0);
  const hostCal = localCalendar(ms => (ms < HOST_SWITCH ? 660 : -720));
  const start = HOST_SWITCH + 24 * HOUR;
  const w = makeWorld({ start, calendar: hostCal });
  try {
    mkdirSync(path.join(w.dir, 'her-day'), { recursive: true });
    writeFileSync(path.join(w.dir, 'her-day', `${characterKey(FIRST)}.ledger.json`), `${serializeLedger({
      ...emptyLedger(),
      changes: [{ at: HOST_SWITCH - 23 * HOUR, seen: true }, { at: HOST_SWITCH + 2 * HOUR, seen: false, reason: 'hidden' }, { at: start, seen: true }],
    })}\n`);
    w.tickAt(start);
    await settle(w);
    const view = await w.host.returnView(FIRST);
    assert.ok(view && view.items.length > 0, 'fixture: there is a stretch to write about');
    for (const item of view!.items) for (const piece of item.plan.pieces) {
      const record = w.host.core.store.day(FIRST, piece.date);
      assert.ok(record, `the day ${piece.date} is stored`);
      assert.ok(record.blocks.some(block => block.id === piece.block.id), `${piece.date}/${piece.block.id} is in it (${record.blocks.map(b => `${b.kind}:${b.id}`).join(',')})`);
    }
  } finally { w.cleanup(); }
});
