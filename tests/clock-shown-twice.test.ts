// The night the clocks go back, one hour is shown twice; the night they go forward, one is left out. Said during the second one, "at 01:45" means the 01:45 still to come: for the user's reminder,
// for an alarm she sets herself, and for a plan she asks after later. Every word here is made up.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { parseAlarmMarker } from '../shared/behaviors/alarms/parse';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { UPCOMING_KNOBS } from '../shared/behaviors/upcoming/knobs';
import { resolveDue } from '../shared/behaviors/upcoming/due';
import { wallTime } from '../shared/foundation/wall-clock';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const oldTZ = process.env.TZ;
after(() => { if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ; });
const clear = (at: number | null | undefined) => at === null || at === undefined ? null : new Date(at).toISOString();

const reminder = (words: string, now: number) => { const asked = parseReminderRequest(words, now); return clear(asked && 'dueAt' in asked ? asked.dueAt : null); };
const alarm = (body: string, now: number) => { const mark = parseAlarmMarker(`alarm|${body}|note=看书`, now); return clear(mark?.kind === 'set' ? mark.spec.at : null); };

test('during the second 01:05, 01:45 is forty minutes away, however it is said', () => {
  process.env.TZ = 'America/Los_Angeles';
  const now = Date.parse('2026-11-01T01:05:00-08:00'), due = clear(now + 40 * MINUTE);
  for (const words of ['今天凌晨01:45提醒我看书', '01:45提醒我看书', '凌晨1点45分提醒我看书', 'remind me at 1:45 am to read']) assert.equal(reminder(words, now), due, words);
  assert.equal(alarm('at=01:45', now), due);
  assert.equal(alarm('day=2026-11-01|at=01:45', now), due);
  const later = clear(now + 40 * MINUTE + UPCOMING_KNOBS.due.clockDelayMinutes * MINUTE);
  assert.equal(clear(resolveDue('今天凌晨01:45', now)), later);
  assert.equal(clear(resolveDue('凌晨01:45', now)), later);
});

test('during the first 01:05 it is the first 01:45, not the one an hour on', () => {
  process.env.TZ = 'America/Los_Angeles';
  const now = Date.parse('2026-11-01T01:05:00-07:00'), due = clear(now + 40 * MINUTE);
  assert.equal(reminder('今天凌晨01:45提醒我看书', now), due);
  assert.equal(alarm('at=01:45', now), due);
});

test('once both have gone by, a time alone is the next one the clock shows', () => {
  process.env.TZ = 'America/Los_Angeles';
  const now = Date.parse('2026-11-01T01:50:00-08:00');
  assert.equal(alarm('at=01:45', now), clear(now + 24 * HOUR - 5 * MINUTE));
});

test('an ordinary day, the evening before the spring night and a zone without a change are as they were', () => {
  for (const [zone, at] of [['America/Los_Angeles', '2026-05-04T01:50:00-07:00'], ['America/Los_Angeles', '2026-03-08T00:10:00-08:00'], ['UTC', '2026-11-01T01:50:00Z'], ['Asia/Shanghai', '2026-11-01T01:50:00+08:00']] as const) {
    process.env.TZ = zone;
    const now = Date.parse(at), day = new Date(now);
    for (const [hour, minute] of [[0, 30], [1, 45], [2, 30], [9, 0]] as const) {
      assert.equal(wallTime(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, now), new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime(), `${zone} ${hour}:${minute}`);
    }
  }
});

test('where the clocks go back by half an hour, too', () => {
  process.env.TZ = 'Australia/Lord_Howe';
  const now = Date.parse('2026-04-05T01:35:00+10:30');
  assert.equal(alarm('at=01:50', now), clear(now + 15 * MINUTE));
});

test('the night the clocks go forward: a time that was left out and is behind is gone, the next one the clock shows is meant', () => {
  for (const [zone, at, words, body, next] of [
    ['Europe/London', '2026-03-29T02:05:00+01:00', '凌晨一点半提醒我喝水', 'at=01:30', '2026-03-30T01:30:00+01:00'],
    ['America/Los_Angeles', '2026-03-08T03:05:00-07:00', '凌晨两点半提醒我喝水', 'at=02:30', '2026-03-09T02:30:00-07:00'],
    ['America/Santiago', '2026-09-06T01:10:00-03:00', '凌晨零点半提醒我喝水', 'at=00:30', '2026-09-07T00:30:00-03:00'],
    ['Australia/Lord_Howe', '2026-10-04T02:32:00+11:00', '凌晨两点十分提醒我喝水', 'at=02:10', '2026-10-05T02:10:00+11:00']] as const) {
    process.env.TZ = zone;
    const now = Date.parse(at), due = clear(Date.parse(next));
    assert.equal(reminder(words, now), due, zone);
    assert.equal(alarm(body, now), due, zone);
  }
  process.env.TZ = 'Europe/London';
  assert.equal(reminder('一点半提醒我开窗', Date.parse('2026-03-29T02:05:00+01:00')), clear(Date.parse('2026-03-29T13:30:00+01:00')), 'one or thirteen: the next of the two that comes');
});

test('said before the jump, a time that will be left out comes as much later as the clock jumps', () => {
  process.env.TZ = 'Europe/London';
  const now = Date.parse('2026-03-29T00:40:00+00:00'), due = clear(Date.parse('2026-03-29T02:30:00+01:00'));
  assert.equal(reminder('凌晨一点半提醒我喝水', now), due);
  assert.equal(alarm('at=01:30', now), due);
});
