import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { buildDayBlocks, closedSpan, gapsToWrite, gapTier, mergeSpans, mergeUnseen, planReturn, splitByDate, subtractSpans, unseenGaps, withYouBlocks } from '../shared/memory/her-day/timeline';
import type { PresenceChange } from '../shared/memory/her-day/timeline';
import { at, calendar, DAY, HOUR, MIN } from './her-day-support';

const hide = (time: number, reason: 'hidden' | 'locked' | 'sleep' | 'closed' = 'hidden'): PresenceChange => ({ at: time, seen: false, reason });
const show = (time: number): PresenceChange => ({ at: time, seen: true });

test('an unseen stretch that crosses midnight is cut into one piece per local date', () => {
  const pieces = splitByDate({ from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30') }, calendar);
  assert.deepEqual(pieces.map(p => calendar.dateKey(p.from)), ['2026-12-09', '2026-12-10']);
  assert.equal(pieces[0].to, at('2026-12-10', '00:00'));
  assert.equal(pieces[1].from, at('2026-12-10', '00:00'));
  const plan = planReturn({ from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' }, calendar);
  assert.deepEqual(plan.pieces.map(p => `${p.date}/${p.block.id}`), ['2026-12-09/u2210', '2026-12-10/u0000']);
  assert.equal(plan.tier, 'night');
});

test('a day only holds its own time: a block over midnight appears on both days, cut at the edge', () => {
  const gap = { from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' as const };
  const d9 = buildDayBlocks({ day: at('2026-12-09', '12:00'), calendar, lifeLog: [], interactions: [], gaps: [gap] });
  const d10 = buildDayBlocks({ day: at('2026-12-10', '12:00'), calendar, lifeLog: [], interactions: [], gaps: [gap] });
  assert.deepEqual(d9.map(b => [b.from, b.to]), [[gap.from, at('2026-12-10')]]);
  assert.deepEqual(d10.map(b => [b.from, b.to]), [[at('2026-12-10'), gap.to]]);
});

test('a clock that jumps back never makes a negative or overlapping stretch', () => {
  // hidden 10:00, the clock goes back to 09:00 (a time-sync), shown at 12:00 by the new clock.
  const result = unseenGaps({ changes: [hide(at('2026-12-10', '10:00')), show(at('2026-12-10', '09:00')), hide(at('2026-12-10', '09:30')), show(at('2026-12-10', '12:00'))], now: at('2026-12-10', '13:00') });
  for (const gap of result.gaps) assert.ok(gap.to > gap.from);
  const sorted = result.gaps.map(g => [g.from, g.to]);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i][0] >= sorted[i - 1][1], 'no overlap');
  // The clamped event is zero length; the later hide..show is the one that counts: 10:00 (clamped) to 12:00.
  assert.deepEqual(sorted, [[at('2026-12-10', '10:00'), at('2026-12-10', '12:00')]]);
  // The closed-app stretch with a start before the last beat is nothing.
  assert.equal(closedSpan(at('2026-12-10', '10:00'), at('2026-12-10', '09:00')), null);
  assert.equal(closedSpan(null, at('2026-12-10', '09:00')), null);
  assert.equal(closedSpan(Number.NaN, at('2026-12-10', '09:00')), null);
});

test('two overlapping unseen stretches become one; the reason is the one that covered most', () => {
  const merged = mergeUnseen([
    { from: 0, to: 3 * HOUR, reason: 'hidden' },
    { from: 2 * HOUR, to: 10 * HOUR, reason: 'closed' },
    { from: 10 * HOUR, to: 11 * HOUR, reason: 'sleep' },
  ]);
  assert.deepEqual(merged, [{ from: 0, to: 11 * HOUR, reason: 'closed' }]);
  assert.deepEqual(mergeSpans([{ from: 5, to: 9 }, { from: 1, to: 5 }, { from: 20, to: 10 }]), [{ from: 1, to: 9 }]);
  assert.deepEqual(subtractSpans([{ from: 0, to: 10 }], [{ from: 2, to: 4 }, { from: 3, to: 6 }]), [{ from: 0, to: 2 }, { from: 6, to: 10 }]);
});

test('hidden, then the screen locked, then asleep: one stretch, and the closed-app gap joins it', () => {
  const result = unseenGaps({
    changes: [hide(at('2026-12-10', '20:00'), 'hidden'), hide(at('2026-12-10', '21:00'), 'locked'), hide(at('2026-12-10', '23:00'), 'sleep'), show(at('2026-12-11', '07:00'))],
    closed: [{ from: at('2026-12-11', '06:00'), to: at('2026-12-11', '08:00'), reason: 'closed' }],
    now: at('2026-12-11', '08:30'),
  });
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].from, at('2026-12-10', '20:00'));
  assert.equal(result.gaps[0].to, at('2026-12-11', '08:00'));
});

test('empty log and empty changes give nothing, and a day with nothing is an empty bar', () => {
  assert.deepEqual(unseenGaps({ changes: [], now: 1 }), { gaps: [], open: null });
  assert.deepEqual(buildDayBlocks({ day: at('2026-12-10', '12:00'), calendar, lifeLog: [], interactions: [], gaps: [] }), []);
  assert.deepEqual(gapsToWrite([], null), []);
});

test('a hundred days away is one stretch with a capped number of entries', () => {
  const gap = { from: at('2026-09-01', '10:00'), to: at('2026-12-10', '10:00'), reason: 'closed' as const };
  const plan = planReturn(gap, calendar);
  assert.equal(plan.tier, 'days');
  assert.equal(plan.days, 100);
  assert.equal(plan.count, HER_DAY_KNOBS.away.maxReturnEntries);
  assert.equal(plan.pieces.length, 101);
});

test('a stretch under 30 minutes is not her own time; 30 exactly is', () => {
  const short = unseenGaps({ changes: [hide(at('2026-12-10', '10:00')), show(at('2026-12-10', '10:29'))], now: at('2026-12-10', '11:00') });
  assert.deepEqual(short.gaps, []);
  const exact = unseenGaps({ changes: [hide(at('2026-12-10', '10:00')), show(at('2026-12-10', '10:30'))], now: at('2026-12-10', '11:00') });
  assert.equal(exact.gaps.length, 1);
  // Cutting out the time with the user can bring a stretch under the line.
  const cut = unseenGaps({ changes: [hide(at('2026-12-10', '10:00')), show(at('2026-12-10', '10:40'))], together: [{ from: at('2026-12-10', '10:15'), to: at('2026-12-10', '10:25') }], now: at('2026-12-10', '11:00') });
  assert.deepEqual(cut.gaps, []);
});

test('a stretch still going on is `open`, not a gap, and only once it is long enough', () => {
  const young = unseenGaps({ changes: [hide(at('2026-12-10', '10:00'))], now: at('2026-12-10', '10:20') });
  assert.equal(young.open, null);
  const old = unseenGaps({ changes: [hide(at('2026-12-10', '10:00'), 'locked')], now: at('2026-12-10', '12:00') });
  assert.deepEqual(old.gaps, []);
  assert.equal(old.open?.reason, 'locked');
  assert.equal(old.open?.to, at('2026-12-10', '12:00'));
});

test('tiers and counts follow the length', () => {
  const span = (hours: number) => ({ from: 0, to: hours * HOUR });
  assert.equal(gapTier(span(2)), 'short');
  assert.equal(gapTier(span(9)), 'night');
  assert.equal(gapTier(span(72)), 'days');
  const plan = (hours: number) => planReturn({ from: at('2026-12-07', '10:00'), to: at('2026-12-07', '10:00') + hours * HOUR, reason: 'closed' }, calendar);
  assert.equal(plan(2).count, HER_DAY_KNOBS.away.countShort);
  assert.equal(plan(9).count, HER_DAY_KNOBS.away.countNight);
  assert.equal(plan(72).count, Math.min(HER_DAY_KNOBS.away.maxReturnEntries, 3 * HER_DAY_KNOBS.away.perDayWhenDays));
});

test('gaps already written about are not written again; a half-written one starts where it stopped', () => {
  const gaps = [{ from: at('2026-12-09', '10:00'), to: at('2026-12-09', '13:00'), reason: 'closed' as const }, { from: at('2026-12-10', '01:00'), to: at('2026-12-10', '07:00'), reason: 'sleep' as const }];
  assert.equal(gapsToWrite(gaps, at('2026-12-09', '13:00')).length, 1);
  const half = gapsToWrite(gaps, at('2026-12-10', '03:00'));
  assert.deepEqual(half.map(g => [g.from, g.to]), [[at('2026-12-10', '03:00'), at('2026-12-10', '07:00')]]);
  assert.deepEqual(gapsToWrite(gaps, at('2026-12-10', '06:45')), [], 'what is left is under 30 minutes');
});

test('time with the user wins over everything else and no two blocks overlap', () => {
  const day = at('2026-12-10', '12:00');
  const blocks = buildDayBlocks({
    day, calendar,
    lifeLog: [{ activity: 'daydream', from: at('2026-12-10', '09:00'), to: at('2026-12-10', '10:00') }, { activity: 'humming', from: at('2026-12-10', '09:30'), to: at('2026-12-10', '11:00') },
      { activity: 'thinking', from: at('2026-12-10', '10:58'), to: at('2026-12-10', '11:01') }],
    interactions: [{ at: at('2026-12-10', '09:40'), kind: 'chat' }, { at: at('2026-12-10', '09:44'), kind: 'chat' }, { at: at('2026-12-10', '09:46'), kind: 'pat' }, { at: at('2026-12-10', '15:00'), kind: 'feed' }],
    gaps: [{ from: at('2026-12-10', '13:00'), to: at('2026-12-10', '15:30'), reason: 'locked' }],
  });
  for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i].from >= blocks[i - 1].to, `overlap at ${i}`);
  const together = blocks.filter(b => b.kind === 'with-you');
  assert.equal(together.length, 2);
  assert.deepEqual(together[0].kind === 'with-you' && [together[0].chats, together[0].pats, together[0].feeds], [2, 1, 0]);
  // The feeding at 15:00 sits inside the locked stretch: the stretch is cut around it.
  const unseen = blocks.filter(b => b.kind === 'unseen');
  assert.ok(unseen.length >= 1 && unseen.every(b => b.to <= at('2026-12-10', '15:00') || b.from >= at('2026-12-10', '15:01')));
  // A life-log row under 5 minutes does not become a block; two rows over the same time count once.
  assert.ok(!blocks.some(b => b.kind === 'seen' && b.activity === 'thinking'));
  const seenMs = blocks.filter(b => b.kind === 'seen').reduce((sum, b) => sum + (b.to - b.from), 0);
  assert.ok(seenMs <= 2 * HOUR);
  assert.match(blocks[0].id, /^[swu]\d{4}/);
});

test('with-you sessions: a pause longer than the gap starts a new one', () => {
  const day = { from: at('2026-12-10'), to: at('2026-12-11') };
  const sessions = withYouBlocks([{ at: at('2026-12-10', '10:00'), kind: 'chat' }, { at: at('2026-12-10', '10:09'), kind: 'chat' }, { at: at('2026-12-10', '10:30'), kind: 'pat' }], day);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].chats, 2);
  assert.equal(sessions[1].pats, 1);
});

test('more blocks than the day may hold: the shortest screen blocks go first', () => {
  const lifeLog = Array.from({ length: 80 }, (_, i) => ({ activity: 'daydream' as const, from: at('2026-12-10') + i * 15 * MIN, to: at('2026-12-10') + i * 15 * MIN + (6 + (i % 7)) * MIN }));
  const blocks = buildDayBlocks({ day: at('2026-12-10', '12:00'), calendar, lifeLog, interactions: [], gaps: [] });
  assert.equal(blocks.length, HER_DAY_KNOBS.store.maxBlocksPerDay);
  assert.equal(new Set(blocks.map(b => b.id)).size, blocks.length, 'ids are unique');
  assert.ok(DAY > 0);
});
