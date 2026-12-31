// 她的一天 (I-287 step 1, after the DeepSeek review of the three merges): time her ledger cannot know is a hole, never the last state going on.
//  - what was waiting to be written when 「允许记录」 went off is dropped, so the time since it began is a hole when the switch comes back;
//  - the switch reading "not known" for a moment (every change of character) is nothing; reading it for a minute or longer is an off stretch;
//  - the ledger the bin puts back knows nothing of the time since its last record;
//  - a hole never starts before the last thing she wrote (an entry is only taken while the switch is on), so the stretch she wrote about keeps its block;
//  - the closed stretch before a run never begins before the last thing her ledger knows;
//  - the pointer "written until" never stays ahead of both the clock and the ledger's records.
// Real files in a temporary folder; every outside thing is a fake the test moves (tests/her-day-host-support.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyLedger, forgetFuture } from '../electron/memory/her-day/ledger';
import { coverResume, holeStart, OffWatch, UNKNOWN_IS_OFF_MS } from '../electron/memory/her-day/off-stretch';
import type { HerDayBlock, Span } from '../shared/memory/her-day/types';
import { FIRST, HOUR, MIN, flip, makeWorld, settle, stamp } from './her-day-host-support';
import { world as worldPage } from './her-day-support';

const T0 = stamp('2026-12-10', '09:00');
const DATE = '2026-12-10';
const SECOND_MS = 1000;
const m = (ms: number) => (ms - T0) / MIN; // minutes after 09:00, so a failure reads plainly
const spans = (list: readonly Span[]) => list.map(s => [m(s.from), m(s.to)]);
const overlapsAny = (blocks: readonly HerDayBlock[], from: number, to: number) => blocks.filter(b => b.from < to && from < b.to).map(b => `${b.kind} ${m(b.from)}..${m(b.to)}`);
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-unknown-'));

test('off again before the hole of the first off stretch was written: back on, the two off stretches and the time between them are one hole', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 6 * HOUR }];
    w.tickAt(T0); await settle(w); // seen from 09:00: on the disk
    flip(w, false, T0 + HOUR);
    flip(w, true, T0 + 2 * HOUR); // the hole 60..120 is in the working copy; its write has not had its turn
    assert.equal(w.host.core.hasDirty(), true);
    flip(w, false, T0 + 3 * HOUR); // off again: the write finds the switch off, and the working copy is dropped
    flip(w, true, T0 + 4 * HOUR);
    const now = T0 + 5 * HOUR;
    w.tickAt(now); await settle(w);
    assert.deepEqual(spans(w.host.core.store.ledger(FIRST).unrecorded), [[60, 240]], 'one hole from the first second it was off');
    const view = w.host.core.gaps(FIRST, now);
    assert.deepEqual(overlapsAny(w.host.core.blocksNow(FIRST, now, now, view), T0 + HOUR, T0 + 4 * HOUR), [], 'no block in it, seen or unseen');
    assert.deepEqual(spans(view.gaps), [], 'and nothing to write about');
  } finally { w.cleanup(); }
});

test('a change dropped unsaved when the switch went off: the hole begins where that change did, not where the switch went off', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); await settle(w);
    w.state.onScreen = false; w.tickAt(T0 + HOUR); // she leaves the screen at 10:00: in the working copy, its write has not had its turn
    flip(w, false, T0 + HOUR + 30 * SECOND_MS); // off half a minute later: that change is dropped with the working copy
    flip(w, true, T0 + 3 * HOUR);
    await settle(w);
    const ledger = w.host.core.store.ledger(FIRST);
    assert.deepEqual(spans(ledger.unrecorded), [[60, 180]], 'from 10:00, when the dropped change was made');
    assert.deepEqual(ledger.changes.filter(c => c.at < T0 + 3 * HOUR).map(c => [m(c.at), c.seen]), [[0, true]], 'fixture: the change at 10:00 was never stored');
  } finally { w.cleanup(); }
});

test('nothing waiting when the switch goes off: the hole is the off stretch and no more', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    w.state.onScreen = false; w.tickAt(T0 + HOUR); await settle(w); // written
    assert.equal(w.host.core.hasDirty(), false);
    flip(w, false, T0 + 2 * HOUR);
    flip(w, true, T0 + 3 * HOUR);
    await settle(w);
    assert.deepEqual(spans(w.host.core.store.ledger(FIRST).unrecorded), [[120, 180]]);
    assert.deepEqual(spans(w.host.core.gaps(FIRST, T0 + 3 * HOUR).gaps), [[60, 120]], 'the hour nobody saw her before it can still be written about');
  } finally { w.cleanup(); }
});

test('the switch reads "not known" for a moment (a change of character): no hole, and what was recorded goes on', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); await settle(w);
    for (let n = 0; n < 60; n++) { // sixty changes of character, each a little under the limit (from the last second it read on: step 1j)
      const at = T0 + (n + 1) * 2 * MIN;
      w.tickAt(at - SECOND_MS);
      w.state.recording = null; w.tickAt(at); w.tickAt(at + UNKNOWN_IS_OFF_MS - 3 * SECOND_MS);
      w.state.recording = true; w.tickAt(at + UNKNOWN_IS_OFF_MS - 2 * SECOND_MS);
    }
    await settle(w);
    assert.deepEqual(spans(w.host.core.store.ledger(FIRST).unrecorded), []);
  } finally { w.cleanup(); }
});

test('the switch reads "not known" for a minute or longer: a hole from the last second it was seen on', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 4 * HOUR }];
    w.tickAt(T0); w.tickAt(T0 + 10 * MIN); await settle(w);
    w.state.recording = null; // the profile cannot be read
    w.tickAt(T0 + 10 * MIN + SECOND_MS); w.tickAt(T0 + HOUR);
    assert.equal(w.host.core.store.ledger(FIRST).changes.length, 1, 'nothing is recorded while it is not known');
    w.state.recording = true; w.tickAt(T0 + 10 * MIN + SECOND_MS + UNKNOWN_IS_OFF_MS);
    await settle(w);
    const now = T0 + 11 * MIN + SECOND_MS;
    assert.deepEqual(spans(w.host.core.store.ledger(FIRST).unrecorded), [[10, m(now)]]);
    assert.deepEqual(overlapsAny(w.host.core.blocksNow(FIRST, now, now, w.host.core.gaps(FIRST, now)), T0 + 10 * MIN, now), []);
  } finally { w.cleanup(); }
});

test('"not known" and then off: the off stretch began at the last second it was seen on, not when the switch says it was turned off', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); w.tickAt(T0 + 30 * MIN); await settle(w);
    w.state.recording = null; w.tickAt(T0 + 31 * MIN);
    flip(w, false, T0 + 45 * MIN); // the switch file says 09:45; nobody knows what it was between 09:30 and then
    flip(w, true, T0 + 2 * HOUR);
    await settle(w);
    assert.deepEqual(spans(w.host.core.store.ledger(FIRST).unrecorded), [[30, 120]]);
  } finally { w.cleanup(); }
});

test('"not known" from the start of a run means nothing: the run records from the first second it is on', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.recording = null; w.tickAt(T0); w.tickAt(T0 + 10 * MIN);
    assert.deepEqual(w.files(), []);
    w.state.recording = true; w.tickAt(T0 + 11 * MIN); await settle(w);
    const ledger = w.host.core.store.ledger(FIRST);
    assert.deepEqual([spans(ledger.unrecorded), ledger.changes.map(c => m(c.at))], [[], [11]]);
  } finally { w.cleanup(); }
});

test('OffWatch, pure: a short "not known" gives no resume, a long one gives one from the last second on, and one before it was ever on gives none', () => {
  // Measured from the last second it read on (step 1j: the time before the first "not known" was not seen either; a clock that stood still just
  // before is caught this way).
  const short = new OffWatch();
  short.sawOn(1000); short.sawUnknown(2000); short.sawUnknown(30_000);
  assert.equal(short.known(1000 + UNKNOWN_IS_OFF_MS - 1), null);
  const long = new OffWatch();
  long.sawOn(1000); long.sawUnknown(50_000);
  assert.deepEqual(long.known(1000 + UNKNOWN_IS_OFF_MS), { from: 1000, to: 1000 + UNKNOWN_IS_OFF_MS }, 'the first "not known" came late: the minute still counts from the last on');
  assert.equal(long.known(900_000), null, 'told once');
  const start = new OffWatch();
  start.sawUnknown(1000);
  assert.equal(start.known(900_000), null);
  const thenOff = new OffWatch();
  thenOff.sawOn(1000); thenOff.sawUnknown(2000); thenOff.sawOff(70_000, { on: false, at: 65_000 });
  assert.deepEqual(thenOff.resumed(90_000), { from: 1000, to: 90_000 });
});

test('her files put back from the bin: the ledger that came back gets a hole from its last record to now, and what was built meanwhile is gone', async () => {
  const w = makeWorld({ start: T0 });
  try {
    const { store } = w.host.core;
    w.tickAt(T0);
    w.state.onScreen = false; w.tickAt(T0 + HOUR); await settle(w); // nobody sees her from 10:00: on the disk
    const kept = store.relativeDaysFiles(FIRST).filter(rel => existsSync(path.join(w.dir, rel))).map(rel => [path.join(w.dir, rel), readFileSync(path.join(w.dir, rel), 'utf8')] as const);
    await store.clearDays(FIRST); // the user's Claude deletes her days at 11:00
    w.state.onScreen = true; w.tickAt(T0 + 2 * HOUR); w.tickAt(T0 + 3 * HOUR); await settle(w); // a new ledger begins; she is with the user all afternoon
    w.state.now = T0 + 6 * HOUR;
    await store.restore(FIRST, 'days', async () => { for (const [file, text] of kept) writeFileSync(file, text); }); // found back at 15:00
    w.tickAt(T0 + 6 * HOUR); await settle(w);
    const ledger = store.ledger(FIRST);
    assert.deepEqual(spans(ledger.unrecorded), [[60, 360]], 'not "nobody saw her from 10:00 to 15:00"');
    assert.deepEqual(spans(w.host.core.gaps(FIRST, T0 + 6 * HOUR).gaps), [], 'so she is not asked what she did then');
    assert.deepEqual(ledger.changes.map(c => [m(c.at), c.seen]), [[0, true], [60, false], [360, true]], 'the state after the hole is the one found now');
  } finally { w.cleanup(); }
});

test('a hole never starts before the last thing she wrote: the stretch she wrote about keeps its block, and her entry still hangs on it', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.state.life = [{ activity: 'humming', from: T0, to: T0 + 50 * MIN }];
    one.tickAt(T0); one.tickAt(T0 + 55 * MIN);
    await one.host.saveGeneratedWorld(FIRST, worldPage());
    const block = one.host.innerLoopView(FIRST)!.block!;
    const taken = await one.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ block: block.id, text: '在窗边哼了首歌' }] });
    assert.equal(taken.kept.length, 1, 'fixture: her line was taken');
    await settle(one);
    // The app is closed at 10:30. 「允许记录」 is turned on at 11:00 while it is closed (so it had been off since a moment nobody knows): the hole of
    // the next run starts at the last thing known. The ledger's last record is 09:00; her entry was written at 09:55.
    const two = makeWorld({ start: T0 + 2 * HOUR, directory: dir });
    two.state.lastStop = { at: T0 + 90 * MIN, closedMs: 30 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    two.state.choice = { on: true, at: T0 + 2 * HOUR };
    two.tickAt(T0 + 2 * HOUR); await settle(two);
    assert.deepEqual(spans(two.host.core.store.ledger(FIRST).unrecorded), [[55, 120]], 'from 09:55, not from 09:00');
    const record = two.host.core.store.day(FIRST, DATE)!;
    assert.deepEqual(record.entries.map(entry => [entry.text, record.blocks.some(b => b.id === entry.block)]), [['在窗边哼了首歌', true]]);
    two.cleanup(); one.cleanup();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('coverResume, pure: the last thing she wrote moves the start of the hole later, never earlier, and never past the resume', () => {
  const ledger = () => ({ ...emptyLedger(), changes: [{ at: 1000, seen: true }] });
  const a = ledger();
  assert.equal(coverResume(a, { from: null, to: 9000 }, 5000), true);
  assert.deepEqual([a.unrecorded, holeStart(a, 9000), holeStart(a, 8000)], [[{ from: 5000, to: 9000 }], 5000, null]);
  const b = ledger();
  coverResume(b, { from: 7000, to: 9000 }, 5000); // it went off after her entry: the hole is the off stretch
  assert.deepEqual(b.unrecorded, [{ from: 7000, to: 9000 }]);
  const c = ledger();
  coverResume(c, { from: null, to: 9000 }, 500); // an entry older than the ledger's last record changes nothing
  assert.deepEqual(c.unrecorded, [{ from: 1000, to: 9000 }]);
  const d = ledger();
  coverResume(d, { from: null, to: 9000 }, 9500); // an entry "after" the resume (a clock that moved) is not a witness of the time before it
  assert.deepEqual(d.unrecorded, [{ from: 1000, to: 9000 }]);
});

test('the closed stretch before a run never begins before the last thing her ledger knows', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.tickAt(T0);
    one.state.onScreen = false; one.tickAt(T0 + HOUR); await settle(one); // her ledger knows 10:00
    // The run was killed: the app's last sign of life is 09:30, half an hour before the last thing her ledger recorded.
    const two = makeWorld({ start: T0 + 5 * HOUR, directory: dir });
    two.state.lastStop = { at: T0 + 30 * MIN, closedMs: 4.5 * HOUR, exact: false, cause: null, characterId: FIRST, clockBack: false };
    two.tickAt(T0 + 5 * HOUR); await settle(two);
    assert.deepEqual(spans(two.host.core.store.ledger(FIRST).closed), [[60, 300]]);
    two.cleanup(); one.cleanup();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the pointer after the clock was set back a little: with nothing recorded after now it goes back to now, and a new stretch nobody saw her is asked about', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); w.tickAt(T0 + HOUR);
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + HOUR), true, 'fixture: written until 10:00');
    await settle(w);
    const again = makeWorld({ start: T0, directory: w.dir }); // the next run: the clock says 09:00 again
    again.state.onScreen = false; again.tickAt(T0);
    again.state.onScreen = true; again.tickAt(T0 + 30 * MIN);
    assert.equal(again.host.core.ledger(FIRST).writtenUntil, T0);
    const view = await again.host.returnView(FIRST);
    assert.deepEqual(view?.items.map(item => [m(item.gap.from), m(item.gap.to)]), [[0, 30]]);
    again.cleanup();
  } finally { w.cleanup(); }
});

test('forgetFuture, pure: a pointer ahead of now is pulled back unless the ledger still holds a record after now', () => {
  const now = 10 * HOUR;
  const alone = { ...emptyLedger(), changes: [{ at: now - HOUR, seen: true }], writtenUntil: now + HOUR };
  assert.equal(forgetFuture(alone, now), true);
  assert.equal(alone.writtenUntil, now);
  const withRecord = { ...emptyLedger(), changes: [{ at: now - HOUR, seen: true }, { at: now + 30 * MIN, seen: false }], writtenUntil: now + HOUR };
  assert.equal(forgetFuture(withRecord, now), false, 'a record after now may be a stretch she has written about: the pointer stays');
  assert.equal(withRecord.writtenUntil, now + HOUR);
  const behind = { ...emptyLedger(), changes: [{ at: now - HOUR, seen: true }], writtenUntil: now - 30 * MIN };
  assert.equal(forgetFuture(behind, now), false);
  assert.equal(behind.writtenUntil, now - 30 * MIN);
});

test('ensureDays with 「允许记录」 off says nothing was done, also when there was nothing to ensure', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); await settle(w);
    assert.deepEqual(await w.host.core.ensureDaysResult(FIRST, [], T0), { records: [], stored: true });
    w.state.recording = false;
    assert.deepEqual([await w.host.core.ensureDaysResult(FIRST, [], T0), await w.host.core.ensureDays(FIRST, [T0], T0)], [null, null]);
    w.state.recording = null;
    assert.equal(await w.host.core.ensureDaysResult(FIRST, [], T0), null);
  } finally { w.cleanup(); }
});
