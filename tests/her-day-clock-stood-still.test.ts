// 她的一天 (I-287 step 1j): the app's own clock stood still (the lid closed with the app open, the system hung, the clock moved forward) and the stretch
// the clock went backwards. Ticks further apart than knobs.live.stallSeconds, both reading 「允许记录」 on, are noted like the app being closed (never as the
// computer asleep: power() is not asked). One end not on: the watch makes a hole. A stretch whose end is not after its start is a hole from the last moment
// the ledger can trust to now (off-stretch.ts holeSpan), not nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { FIRST, MIN, HOUR, flip, makeWorld, settle, stamp, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '22:00');
const m = (at: number) => Math.round((at - T0) / MIN * 100) / 100;
const spans = (list: ReadonlyArray<{ from: number; to: number }>) => list.map(s => [m(s.from), m(s.to)]);
const walk = (w: World, from: number, to: number) => { for (let at = from; at < to; at += 30_000) w.tickAt(at); w.tickAt(to); };
const ledger = (w: World) => w.host.core.store.ledger(FIRST);

test('eight hours between two ticks that both read on: a closed stretch, asked about on return as the app not running', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 10 * MIN);
    w.state.power = { locked: false, asleep: true }; // whatever the power reading says, it is not asked
    w.tickAt(T0 + 8 * HOUR);
    w.state.power = null;
    walk(w, T0 + 8 * HOUR, T0 + 8 * HOUR + 5 * MIN);
    await settle(w);
    assert.deepEqual(ledger(w).closed.map(s => [m(s.from), m(s.to), s.reason]), [[10, 480, 'closed']]);
    assert.deepEqual(spans(ledger(w).unrecorded), [], 'both ends were seen: no hole');
    const gaps = w.host.core.gaps(FIRST, T0 + 8 * HOUR + 5 * MIN).gaps;
    assert.deepEqual(gaps.map(g => [m(g.from), m(g.to), g.reason]), [[10, 480, 'closed']]);
  } finally { w.cleanup(); }
});

test('a tick a little late is no stall; the knob sets where it starts', async () => {
  const limit = HER_DAY_KNOBS.live.stallSeconds * 1000;
  assert.equal(limit, 90_000);
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    w.tickAt(T0); w.tickAt(T0 + limit); w.tickAt(T0 + 2 * limit + 1); await settle(w);
    assert.deepEqual(ledger(w).closed.map(s => [m(s.from), m(s.to)]), [[1.5, 3]], 'only the second step, one millisecond over');
  } finally { w.cleanup(); }
  const loose = makeWorld({ start: T0, knobs: { ...ON, live: { ...ON.live, stallSeconds: 600 } }, clockStalls: true });
  try {
    loose.tickAt(T0); loose.tickAt(T0 + 9 * MIN); await settle(loose);
    assert.deepEqual(ledger(loose).closed, [], 'ten minutes allowed: nine is not a stall');
  } finally { loose.cleanup(); }
});

test('her own switch is off across the stall: nothing is noted for her; turned back on, her own hole covers it', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 5 * MIN); await settle(w);
    assert.equal((await w.host.setDayEnabled(FIRST, false)).ok, true);
    walk(w, T0 + 5 * MIN, T0 + 10 * MIN);
    w.tickAt(T0 + 8 * HOUR); await settle(w);
    assert.deepEqual(ledger(w).closed, [], 'not noted while she is off');
    assert.equal((await w.host.setDayEnabled(FIRST, true)).ok, true);
    await settle(w);
    const holes = spans(ledger(w).unrecorded);
    assert.equal(holes.length, 1);
    assert.ok(holes[0][0] <= 10 && holes[0][1] >= 480, `her hole covers the stall: ${JSON.stringify(holes)}`);
    assert.deepEqual(ledger(w).closed, [], 'and no closed stretch was noted for her while she was off, not even inside her hole');
  } finally { w.cleanup(); }
});

test('the gate unreadable at one end of a long silence: a hole from the last second it read on, not a closed stretch', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 10 * MIN);
    w.state.recording = null;
    w.tickAt(T0 + 8 * HOUR);
    w.state.recording = true;
    walk(w, T0 + 8 * HOUR + 5_000, T0 + 8 * HOUR + 2 * MIN);
    await settle(w);
    assert.deepEqual(ledger(w).closed, []);
    assert.deepEqual(spans(ledger(w).unrecorded), [[10, 480.08]]);
  } finally { w.cleanup(); }
});

test('a short "not known" right after the gate last read on is no hole, measured from that second (not from when "not known" was first seen)', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 10 * MIN);
    w.state.recording = null; w.tickAt(T0 + 10 * MIN + 20_000);
    w.state.recording = true; w.tickAt(T0 + 10 * MIN + 50_000);
    await settle(w);
    assert.deepEqual(ledger(w).unrecorded, [], '50 seconds since it last read on');
  } finally { w.cleanup(); }
});

test('the clock is put back while 「允许记录」 is off: the stretch is a hole from the last moment the ledger knew to now, not nothing', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 10 * MIN); await settle(w);
    flip(w, false, T0 + 60 * MIN); w.tickAt(T0 + 60 * MIN); // off at 23:00 by the clock of the time
    flip(w, true, T0 + 30 * MIN); w.tickAt(T0 + 30 * MIN); // the clock is put back: back on at 22:30
    await settle(w);
    const holes = spans(ledger(w).unrecorded);
    assert.ok(holes.some(([from, to]) => from <= 10 && to >= 30), `from 22:10 (the last tick seen on) to 22:30: ${JSON.stringify(holes)}`);
    assert.ok(holes.every(([from, to]) => to > from), 'and no hole has a negative length');
  } finally { w.cleanup(); }
});

test('her last entry is later than the ledger\'s last record when the clock goes back: the hole starts after her entry, and she keeps it', async () => {
  const w = makeWorld({ start: T0, knobs: ON, clockStalls: true });
  try {
    walk(w, T0, T0 + 10 * MIN); await settle(w);
    w.state.now = T0 + 40 * MIN;
    const said = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '把窗台的花浇了。' }] });
    assert.equal(said.kept.length, 1, 'fixture: one entry at 22:40');
    flip(w, false, T0 + 60 * MIN); w.tickAt(T0 + 60 * MIN);
    flip(w, true, T0 + 30 * MIN); w.tickAt(T0 + 30 * MIN);
    await settle(w);
    const holes = spans(ledger(w).unrecorded);
    assert.ok(holes.length > 0, 'a hole');
    assert.ok(holes.every(([from]) => from >= 40), `none starts before her entry: ${JSON.stringify(holes)}`);
    assert.equal(w.host.core.store.days(FIRST).flatMap(day => day.entries).length, 1, 'the entry is there');
  } finally { w.cleanup(); }
});
