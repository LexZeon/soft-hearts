// 她的一天 (I-287 step 1b2): the stretch 「允许记录」 was off is a hole in the time bar of every character. Neither seen nor unseen, no block, no gap
// to write about, no fact counted across it; what was recorded before it stays and can still be written about; the state after it is the one
// recorded when it came back on. Real files in a temporary folder; every outside thing is a fake the test moves (tests/her-day-host-support.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { HerDayBlock, Span } from '../shared/memory/her-day/types';
import { timelineFacts } from '../shared/memory/her-day/facts';
import { FIRST, SECOND, HOUR, MIN, flip, makeWorld, settle, stamp, zone8, type World } from './her-day-host-support';

const T0 = stamp('2026-12-10', '09:00');
const m = (ms: number) => (ms - T0) / MIN; // minutes after 09:00, so a failure reads plainly
const spans = (list: ReadonlyArray<Span & { reason?: string; kind?: string }>) => list.map(s => [m(s.from), m(s.to), s.reason ?? s.kind]);
const overlapsAny = (blocks: readonly HerDayBlock[], from: number, to: number) => blocks.filter(b => b.from < to && from < b.to).map(b => `${b.kind} ${m(b.from)}..${m(b.to)}`);
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-off-'));
const filesOf = (dir: string) => {
  const folder = path.join(dir, 'her-day');
  try { return Object.fromEntries(readdirSync(folder).sort().map(f => [f, readFileSync(path.join(folder, f), 'utf8')])); } catch { return {}; }
};

test('switched character while it was off: the one switched away is not on the screen through the off stretch; each time bar and return view is her own', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.lifeBy = {
      [FIRST]: [{ activity: 'humming', from: T0, to: T0 + 50 * MIN }, { activity: 'daydream', from: T0 + 70 * MIN, to: T0 + 4 * HOUR }],
      [SECOND]: [{ activity: 'daydream', from: T0 + 2 * HOUR, to: T0 + 6 * HOUR }],
    };
    for (let t = 0; t <= 50; t += 10) w.tickAt(T0 + t * MIN);
    await settle(w); // the clock ticks every second: what was recorded is on the disk long before the switch goes off
    flip(w, false, T0 + HOUR);
    w.state.current = SECOND; w.tickAt(T0 + 2 * HOUR); // the user switches while it is off: nothing is recorded
    flip(w, true, T0 + 5 * HOUR);
    w.tickAt(T0 + 6 * HOUR);
    await settle(w);
    const now = T0 + 6 * HOUR;

    const first = w.host.core.gaps(FIRST, now);
    assert.deepEqual(spans(first.gaps), []);
    assert.deepEqual(first.open && spans([first.open]), [[300, 360, 'hidden']], 'from the moment it came back on she is not shown');
    assert.deepEqual(overlapsAny(w.host.core.blocksNow(FIRST, now, now), T0 + HOUR, T0 + 5 * HOUR), [], 'no block of hers in the off stretch');
    assert.ok(w.host.core.blocksNow(FIRST, now, now).some(b => b.kind === 'seen' && b.from === T0), 'what came before it stays');

    const second = w.host.core.blocksNow(SECOND, now, now);
    assert.deepEqual(overlapsAny(second, T0, T0 + 5 * HOUR), [], 'she was shown in the off stretch, and none of it is on her time bar');
    assert.deepEqual(spans(second.filter(b => b.kind === 'seen')), [[300, 360, 'seen']]);

    assert.equal(await w.host.returnView(FIRST), null, 'she has not come back yet');
    w.state.current = FIRST; w.tickAt(T0 + 7 * HOUR);
    const back = await w.host.returnView(FIRST);
    assert.deepEqual(back?.items.map(i => spans([i.gap])[0]), [[300, 420, 'hidden']], 'only the time after it came back on, never the off stretch');
    assert.equal(await w.host.returnView(SECOND), null, 'and the other one has nothing finished to write about');
  } finally { w.cleanup(); }
});

test('the off stretch is not written about after switching to another character (the DeepSeek review, C3, in the hole design)', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0); await settle(w);
    w.state.current = SECOND; w.tickAt(T0 + 10 * MIN); await settle(w);
    w.state.current = FIRST; w.tickAt(T0 + 20 * MIN); await settle(w); // SECOND hidden from +20
    flip(w, false, T0 + 30 * MIN);
    flip(w, true, T0 + 3 * HOUR); // only FIRST is shown now
    w.state.current = SECOND; w.tickAt(T0 + 3 * HOUR + MIN);
    await settle(w);
    const view = await w.host.returnView(SECOND);
    assert.equal(view, null, `the off stretch was written about: ${view ? JSON.stringify(view.items.map(i => spans([i.gap])[0])) : ''}`);
    assert.deepEqual(w.host.core.gaps(SECOND, T0 + 3 * HOUR + MIN).gaps.filter(g => g.from < T0 + 3 * HOUR && T0 + 30 * MIN < g.to), [], 'no gap in it');
  } finally { w.cleanup(); }
});

test('off across a restart: what was unseen before it can still be written about, the stretch itself never; nothing is written while it is off', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.tickAt(T0);
    one.state.onScreen = false; one.tickAt(T0 + 10 * MIN); // nobody sees her from 09:10
    await settle(one);
    flip(one, false, T0 + HOUR);
    await settle(one);
    const atOff = filesOf(dir);
    // The app is closed at 11:00 and started at 12:00, still off.
    const two = makeWorld({ start: T0 + 3 * HOUR, directory: dir });
    Object.assign(two.state, { recording: false, choice: { on: false, at: T0 + HOUR }, onScreen: false,
      lastStop: { at: T0 + 2 * HOUR, closedMs: HOUR, exact: true, cause: 'tray', characterId: FIRST, clockBack: false } });
    for (let t = 3; t <= 5; t++) two.tickAt(T0 + t * HOUR);
    two.host.noteInteraction(FIRST, 'chat', T0 + 4 * HOUR);
    await settle(two);
    assert.deepEqual(filesOf(dir), atOff, 'not one byte while it is off');
    flip(two, true, T0 + 6 * HOUR); // back on, she is still hidden
    two.state.onScreen = true; two.tickAt(T0 + 7 * HOUR);
    await settle(two);
    const view = await two.host.returnView(FIRST);
    assert.deepEqual(view?.items.map(i => spans([i.gap])[0]), [[10, 60, 'hidden'], [360, 420, 'hidden']], 'before it (still unwritten) and after it, never inside');
    const ledger = two.host.core.ledger(FIRST);
    assert.deepEqual(ledger.unrecorded.map(u => [m(u.from), m(u.to)]), [[60, 360]], 'the hole starts when the user chose off (the switch\'s own time), across the restart');
    assert.deepEqual(ledger.closed, [], 'the closed night inside it is not noted (the run began off)');
    assert.deepEqual(ledger.interactions, []);
    assert.equal(ledger.writtenUntil, null, 'the pointer is not moved by switching back on: the hole keeps the stretch out');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('off across a restart with no time for the choice (a switch file from before): the hole starts at the last thing her ledger knew', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.tickAt(T0); one.state.onScreen = false; one.tickAt(T0 + 10 * MIN); await settle(one);
    one.state.recording = false; one.tickAt(T0 + HOUR); // the switch keeps no time
    const two = makeWorld({ start: T0 + 3 * HOUR, directory: dir });
    Object.assign(two.state, { recording: false, choice: { on: false, at: null }, onScreen: false });
    two.tickAt(T0 + 3 * HOUR);
    two.state.recording = true; two.state.choice = { on: true, at: null }; two.tickAt(T0 + 6 * HOUR);
    two.state.onScreen = true; two.tickAt(T0 + 7 * HOUR);
    assert.deepEqual((await two.host.returnView(FIRST))?.items.map(i => spans([i.gap])[0]), [[360, 420, 'hidden']]);
    assert.deepEqual(two.host.core.ledger(FIRST).unrecorded.map(u => [m(u.from), m(u.to)]), [[10, 360]], 'earlier rather than later');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('her own-life log in the off stretch gives the inner loop nothing: the block it is offered was before the switch went off', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 20 * MIN }, { activity: 'daydream', from: T0 + 40 * MIN, to: T0 + 90 * MIN }];
    w.tickAt(T0); w.tickAt(T0 + 20 * MIN);
    await settle(w);
    flip(w, false, T0 + 30 * MIN);
    flip(w, true, T0 + 2 * HOUR);
    w.tickAt(T0 + 2 * HOUR + MIN);
    const view = w.host.innerLoopView(FIRST);
    assert.deepEqual(view?.block && spans([view.block]), [[0, 20, 'seen']], 'never the daydream she had while it was off');
    const [today] = (await w.host.core.ensureDays(FIRST, [T0], T0 + 2 * HOUR + MIN))!;
    assert.deepEqual(overlapsAny(today.blocks, T0 + 30 * MIN, T0 + 2 * HOUR), [], 'the stored time bar has nothing there either');
  } finally { w.cleanup(); }
});

test('started while it was off: the closed stretch before the run is not noted, and the stored time bar has nothing from the whole off stretch', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.tickAt(T0); await settle(one);
    flip(one, false, T0 + HOUR);
    const two = makeWorld({ start: T0 + 8 * HOUR, directory: dir });
    Object.assign(two.state, { recording: false, choice: { on: false, at: T0 + HOUR },
      lastStop: { at: T0 + 2 * HOUR, closedMs: 6 * HOUR, exact: true, cause: 'tray', characterId: FIRST, clockBack: false } });
    two.tickAt(T0 + 8 * HOUR);
    flip(two, true, T0 + 9 * HOUR);
    two.tickAt(T0 + 10 * HOUR);
    await settle(two);
    assert.deepEqual(two.host.core.ledger(FIRST).closed, [], 'not noted when it came back on either');
    const [today] = (await two.host.core.ensureDays(FIRST, [T0], T0 + 10 * HOUR))!;
    assert.deepEqual(overlapsAny(today.blocks, T0 + HOUR, T0 + 9 * HOUR), []);
    assert.equal(await two.host.returnView(FIRST), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the write when it came back on never landed (the app stopped first): the next run finds the ledger does not know it and adds the hole, earlier rather than later', async () => {
  const dir = temp();
  try {
    let fail = false;
    const { rename } = await import('node:fs/promises');
    const atomic = { platform: 'linux' as const, rename: (async (...args: Parameters<typeof rename>) => {
      if (fail) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return rename(...args);
    }) as typeof rename };
    const one = makeWorld({ start: T0, directory: dir, atomic });
    one.tickAt(T0); one.state.onScreen = false; one.tickAt(T0 + 10 * MIN); await settle(one);
    flip(one, false, T0 + HOUR);
    fail = true;
    flip(one, true, T0 + 5 * HOUR); await settle(one);
    assert.equal(one.host.core.hasDirty(), true, 'fixture: the write did not land');
    // The app stops here without another write. The next run starts with it on, and knows only the switch's own record.
    const two = makeWorld({ start: T0 + 6 * HOUR, directory: dir });
    Object.assign(two.state, { recording: true, choice: { on: true, at: T0 + 5 * HOUR }, onScreen: true });
    two.tickAt(T0 + 6 * HOUR);
    await settle(two);
    assert.equal(await two.host.returnView(FIRST), null, 'the off stretch is not written about');
    assert.deepEqual(two.host.core.ledger(FIRST).unrecorded.map(u => [m(u.from), m(u.to)]), [[10, 300]]);
    assert.deepEqual(two.host.core.store.ledger(FIRST).unrecorded.map(u => [m(u.from), m(u.to)]), [[10, 300]], 'and it is on the disk now');
    // A run after that does not add it again.
    const three = makeWorld({ start: T0 + 7 * HOUR, directory: dir });
    Object.assign(three.state, { recording: true, choice: { on: true, at: T0 + 5 * HOUR }, onScreen: true });
    three.tickAt(T0 + 7 * HOUR);
    assert.deepEqual(three.host.core.ledger(FIRST).unrecorded.map(u => [m(u.from), m(u.to)]), [[10, 300]]);
    assert.equal(three.host.core.hasDirty(), false, 'nothing to write: she is seen as she was');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('off and on again between two seconds: a hole of that second for everyone now, and no large hole from the safety net later', async () => {
  const dir = temp();
  try {
    const one = makeWorld({ start: T0, directory: dir });
    one.tickAt(T0);
    one.state.current = SECOND; one.tickAt(T0 + 10 * MIN); // FIRST not shown from 09:10
    one.tickAt(T0 + 2 * HOUR - 1000);
    await settle(one);
    one.state.choice = { on: true, at: T0 + 2 * HOUR - 500 }; // the host never saw it off
    one.tickAt(T0 + 2 * HOUR);
    await settle(one);
    assert.deepEqual(one.host.core.store.ledger(FIRST).unrecorded, [{ from: T0 + 2 * HOUR - 1000, to: T0 + 2 * HOUR }]);
    const two = makeWorld({ start: T0 + 3 * HOUR, directory: dir });
    Object.assign(two.state, { choice: { on: true, at: T0 + 2 * HOUR - 500 }, current: FIRST });
    two.tickAt(T0 + 3 * HOUR);
    assert.deepEqual(two.host.core.ledger(FIRST).unrecorded, [{ from: T0 + 2 * HOUR - 1000, to: T0 + 2 * HOUR }], 'the safety net finds it known');
    const view = await two.host.returnView(FIRST);
    assert.deepEqual(view?.items.map(i => spans([i.gap])[0]), [[10, m(T0 + 2 * HOUR - 1000), 'hidden'], [120, 180, 'hidden']], 'her unseen time stays, but for that one second');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('back on: one write for every character who has a ledger, none for one who never had one, and the clock does not write once a second after it', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.exists.add('third-card-00000003');
    w.tickAt(T0);
    w.state.current = SECOND; w.tickAt(T0 + MIN);
    await settle(w);
    const before = w.host.writes;
    flip(w, false, T0 + 10 * MIN);
    for (let s = 1; s <= 120; s++) w.tickAt(T0 + 10 * MIN + s * 1000);
    assert.equal(w.host.core.hasDirty(), false, 'nothing held while it is off');
    flip(w, true, T0 + HOUR);
    await settle(w);
    assert.equal(w.host.writes, before + 1, 'one write when it came back on');
    for (let s = 1; s <= 3600; s++) w.tickAt(T0 + HOUR + s * 1000);
    await settle(w);
    assert.equal(w.host.writes, before + 1, 'and none in the hour after');
    assert.deepEqual(w.files().filter(f => f.endsWith('.ledger.json')).length, 2, 'the third character, who never had a ledger, gets no file');
    assert.deepEqual(w.host.core.store.ledger(FIRST).changes.map(c => [m(c.at), c.seen ? 'seen' : c.reason]), [[0, 'seen'], [1, 'hidden'], [60, 'hidden']], 'not shown again after it, even though it is the same state');
    assert.deepEqual(w.host.core.store.ledger(SECOND).changes.map(c => [m(c.at), c.seen ? 'seen' : c.reason]), [[1, 'seen'], [60, 'seen']]);
    for (const id of [FIRST, SECOND]) assert.deepEqual(w.host.core.store.ledger(id).unrecorded.map(u => [m(u.from), m(u.to)]), [[10, 60]]);
  } finally { w.cleanup(); }
});

test('the timeline facts count the hole on no side: screen time, how long since the user, the last unseen stretch', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 6 * HOUR }];
    w.tickAt(T0);
    w.host.noteInteraction(FIRST, 'chat', T0 + 5 * MIN);
    w.tickAt(T0 + 30 * MIN);
    await settle(w);
    flip(w, false, T0 + HOUR);
    flip(w, true, T0 + 5 * HOUR);
    w.tickAt(T0 + 6 * HOUR);
    const now = T0 + 6 * HOUR, view = w.host.core.gaps(FIRST, now);
    const facts = timelineFacts({ now, calendar: zone8, blocks: w.host.core.blocksNow(FIRST, now, now), gaps: view.gaps, open: view.open, holes: view.holes,
      lastInteractionAt: T0 + 5 * MIN });
    assert.equal(facts.screenMs, 2 * HOUR, 'one hour before it went off and one after it came back, never the four hours between');
    assert.equal(facts.sinceTogetherMs, null, 'the user may have been with her in the hole: how long since is not said');
    assert.equal(facts.together.chats, 1, 'what is known is still counted');
    const lines = w.host.chatLines({ characterId: FIRST, userText: '你好' });
    assert.ok(!lines.includes('上次和用户互动'), lines);
    assert.ok(!lines.includes('6 小时') && !lines.includes('5 小时'), lines);
  } finally { w.cleanup(); }
});

test('the facts, pure: a hole after the last time with the user or the last unseen stretch silences it; a day with nothing known neither adds nor breaks the run of days', () => {
  const DAY = 24 * HOUR, now = T0 + 6 * HOUR;
  const blocks: HerDayBlock[] = [
    { kind: 'with-you', id: 'w0900', from: T0, to: T0 + MIN, chats: 1, pats: 0, feeds: 0 },
    { kind: 'seen', id: 's0901', from: T0 + MIN, to: T0 + HOUR, activity: 'humming' },
    { kind: 'seen', id: 's0900', from: T0 - 2 * DAY, to: T0 - 2 * DAY + HOUR, activity: 'humming' },
  ];
  const gaps = [{ from: T0 - 3 * HOUR, to: T0 - 2 * HOUR, reason: 'hidden' as const }];
  const base = { now, calendar: zone8, blocks, gaps, open: null };
  const plain = timelineFacts(base);
  assert.equal(plain.sinceTogetherMs, 6 * HOUR - MIN);
  assert.equal(plain.lastUnseen?.from, T0 - 3 * HOUR);
  assert.equal(plain.daysInARow, 1, 'yesterday nobody saw her: the run is one day');
  const holes = [{ from: T0 + 2 * HOUR, to: T0 + 3 * HOUR }, { from: zone8.dayStart(T0) - DAY, to: zone8.dayStart(T0) }];
  const holed = timelineFacts({ ...base, holes });
  assert.equal(holed.sinceTogetherMs, null);
  assert.equal(holed.lastUnseen, null);
  assert.equal(holed.daysInARow, 2, 'yesterday is not known: skipped, and the day before counts');
  assert.equal(holed.screenMs, plain.screenMs);
});

test('a clock that was a year ahead and is put right: new records are where they happened, the pointer is not past now', async () => {
  const YEAR = 365 * 24 * HOUR;
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    w.state.onScreen = false; w.tickAt(T0 + YEAR);
    w.state.onScreen = true; w.tickAt(T0 + YEAR + HOUR);
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + YEAR + HOUR), true, 'fixture: written up to a time a year ahead');
    await settle(w);
    w.state.onScreen = false; w.tickAt(T0 + 2 * HOUR); // the clock is right again
    w.state.onScreen = true; w.tickAt(T0 + 3 * HOUR);
    await settle(w);
    const ledger = w.host.core.store.ledger(FIRST);
    assert.ok(ledger.changes.every(c => c.at <= T0 + 3 * HOUR), JSON.stringify(ledger.changes.map(c => m(c.at))));
    assert.ok(ledger.writtenUntil !== null && ledger.writtenUntil <= T0 + 3 * HOUR, 'the pointer is not in the future');
    assert.deepEqual(ledger.unrecorded.map(u => [m(u.from), m(u.to)]), [[0, 120]], 'what happened under the wrong clock is not known');
    assert.deepEqual((await w.host.returnView(FIRST))?.items.map(i => spans([i.gap])[0]), [[120, 180, 'hidden']]);
  } finally { w.cleanup(); }
  // Read from the disk by a later run whose clock is right: the same.
  const dir = temp();
  try {
    const one = makeWorld({ start: T0 + YEAR, directory: dir });
    one.tickAt(T0 + YEAR); one.host.noteInteraction(FIRST, 'pat', T0 + YEAR + MIN); await settle(one);
    const two = makeWorld({ start: T0, directory: dir });
    const read = two.host.core.ledger(FIRST); // read before anything is recorded: dropped as it is read
    assert.deepEqual([read.changes.length, read.interactions.length], [0, 0]);
    two.tickAt(T0);
    assert.deepEqual(two.host.core.ledger(FIRST).interactions, []);
    assert.deepEqual(two.host.core.ledger(FIRST).changes.map(c => m(c.at)), [0]);
    two.host.noteInteraction(FIRST, 'chat', T0 + YEAR); // and a new one from a wrong clock is refused
    assert.deepEqual(two.host.core.ledger(FIRST).interactions, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

export type { World };
