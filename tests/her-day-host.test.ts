// 她的一天 (I-287 step 1b): the host that records the time bar: whether anybody can see her, the stretch the app was closed, the interactions, and what it
// hands the next job. No model is called anywhere in it. Real files in a temporary folder; every outside thing is a fake the test moves.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { notShown, presenceNow } from '../electron/memory/her-day/days';
import { localCalendar } from '../electron/memory/her-day/calendar';
import type { LastStop } from '../shared/foundation/app-session';
import { FIRST, SECOND, HOUR, MIN, makeWorld, settle, stamp, zone8 } from './her-day-host-support';

function worldFor(t: TestContext, options: Omit<NonNullable<Parameters<typeof makeWorld>[0]>, 'directory'>) {
  // Every call here uses makeWorld's own mkdtemp, never a directory passed in by another test.
  if ('directory' in options) throw new Error('Expected a private world');
  const world = makeWorld(options);
  const root = world.dir, owned = lstatSync(root, { bigint: true });
  const parent = realpathSync(tmpdir());
  t.after(async () => {
    if (options.atomic) {
      // Drain queued operations without retrying the deliberately failed write.
      await world.host.core.exclusive(async () => undefined);
      await world.host.core.store.flush();
    } else await settle(world);
    const current = lstatSync(root, { bigint: true });
    if (!owned.isDirectory() || !current.isDirectory() || current.isSymbolicLink() ||
        current.dev !== owned.dev || current.ino !== owned.ino ||
        realpathSync(root) !== path.join(parent, path.basename(root)) || !path.basename(root).startsWith('her-day-host-'))
      throw new Error('World directory changed');
    const check = (folder: string): void => {
      for (const name of readdirSync(folder)) {
        const entry = path.join(folder, name), stat = lstatSync(entry);
        if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1)))
          throw new Error('Unexpected link or shared entry in world');
        if (stat.isDirectory()) check(entry);
      }
    };
    check(root);
    rmSync(root, { recursive: true });
  });
  return world;
}

const T0 = stamp('2026-12-10', '09:00');

test('presence: not shown is hidden; asleep beats locked beats a window that is not up; nothing is locked or asleep when the switch is not on', () => {
  assert.deepEqual(presenceNow({ onScreen: true, power: null }), { seen: true });
  assert.deepEqual(presenceNow({ onScreen: false, power: null }), { seen: false, reason: 'hidden' });
  assert.deepEqual(notShown(5), { at: 5, seen: false, reason: 'hidden' }, 'a character who is not shown is not seen');
  assert.deepEqual(presenceNow({ onScreen: true, power: { locked: true, asleep: false } }), { seen: false, reason: 'locked' });
  assert.deepEqual(presenceNow({ onScreen: false, power: { locked: true, asleep: true } }), { seen: false, reason: 'sleep' });
  assert.deepEqual(presenceNow({ onScreen: false, power: { locked: false, asleep: false } }), { seen: false, reason: 'hidden' });
  // The switch is off (power is null): even a window that is gone is only hidden, never locked or asleep.
  for (const onScreen of [true, false]) { const said = presenceNow({ onScreen, power: null }); assert.ok(!('reason' in said) || (said.reason !== 'locked' && said.reason !== 'sleep')); }
});

test('a change is written when it changes, never once a second: an hour of ticks is one record and one write', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    for (let s = 0; s < 3600; s += 1) w.tickAt(T0 + s * 1000);
    await settle(w);
    assert.deepEqual(w.host.core.ledger(FIRST).changes, [{ at: T0, seen: true }]);
    assert.equal(w.host.writes, 1, 'one write for the first state, none for the 3599 seconds after it');
    assert.equal(w.read(`${w.files().find(f => f.endsWith('.ledger.json'))}`).includes('"seen":true'), true);
    // She goes out of sight and back: two changes, two writes more.
    w.state.onScreen = false; w.tickAt(T0 + 3601_000);
    await settle(w);
    w.state.onScreen = true; w.tickAt(T0 + 3800_000);
    await settle(w);
    assert.deepEqual(w.host.core.ledger(FIRST).changes.map(c => [c.seen, c.seen ? null : c.reason]), [[true, null], [false, 'hidden'], [true, null]]);
    assert.equal(w.host.writes, 3);
  }
});

test('locked and asleep are said only while 「知道你是不是在忙」 is on: with it off they never appear, whatever the computer does', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.state.power = null; w.state.onScreen = false; // the switch is off: nothing is known about the lock or sleep
    w.tickAt(T0); w.tickAt(T0 + MIN);
    w.state.power = { locked: true, asleep: false }; w.state.onScreen = true; w.tickAt(T0 + 2 * MIN); // now the switch is on and the screen is locked
    w.state.power = { locked: true, asleep: true }; w.tickAt(T0 + 3 * MIN);
    w.state.power = null; w.state.onScreen = false; w.tickAt(T0 + 4 * MIN); // switched off again
    w.state.power = null; w.state.onScreen = true; w.tickAt(T0 + 5 * MIN);
    await settle(w);
    const reasons = w.host.core.ledger(FIRST).changes.map(c => (c.seen ? 'seen' : c.reason));
    assert.deepEqual(reasons, ['hidden', 'locked', 'sleep', 'hidden', 'seen']);
    // The first and the fourth are exactly the ones with the switch off.
    const off = worldFor(t, { start: T0 });
    { off.state.power = null; off.state.onScreen = false; for (let i = 0; i < 30; i++) off.tickAt(T0 + i * MIN); await settle(off); assert.deepEqual(off.host.core.ledger(FIRST).changes.map(c => (c.seen ? 'seen' : c.reason)), ['hidden']); }
  }
});

test('a character who is not the shown one counts as unseen (hidden) from the moment she is not shown, and seen again when she is', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.tickAt(T0);
    w.state.current = SECOND; w.tickAt(T0 + 10 * MIN);
    w.state.current = FIRST; w.tickAt(T0 + 70 * MIN);
    await settle(w);
    assert.deepEqual(w.host.core.ledger(FIRST).changes.map(c => [c.at - T0, c.seen ? 'seen' : c.reason]), [[0, 'seen'], [10 * MIN, 'hidden'], [70 * MIN, 'seen']]);
    assert.deepEqual(w.host.core.ledger(SECOND).changes.map(c => [c.at - T0, c.seen ? 'seen' : c.reason]), [[10 * MIN, 'seen'], [70 * MIN, 'hidden']], 'the other one was never recorded before she was shown, and is hidden again when she is not');
    const gaps = w.host.core.gaps(FIRST, T0 + 80 * MIN).gaps;
    assert.deepEqual(gaps.map(g => [g.from - T0, g.to - T0, g.reason]), [[10 * MIN, 70 * MIN, 'hidden']]);
  }
});

test('a character switch does not read the previous character\'s data: her interactions, days and world stay hers', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.tickAt(T0);
    w.host.noteInteraction(FIRST, 'chat', T0 + MIN);
    await w.host.core.ensureDays(FIRST, [T0], T0 + 5 * MIN);
    await w.host.saveGeneratedWorld(FIRST, { items: [{ id: 'w1', kind: 'place', name: '面包店', note: '街角', added: '2026-12-10', by: 'card' }] });
    w.state.current = SECOND; w.tickAt(T0 + 6 * MIN);
    assert.deepEqual(w.host.core.ledger(SECOND).interactions, []);
    assert.equal(w.host.world(SECOND), null);
    assert.deepEqual(w.host.core.store.days(SECOND), []);
    assert.equal(w.host.innerLoopView(SECOND)?.world.items.length, 0);
    assert.equal(w.host.chatLines({ characterId: SECOND, userText: '面包店' }), '');
    assert.equal(w.host.world(FIRST)?.items[0].name, '面包店');
  }
});

test('recording off: no time bar, no entry, no world change, no file at all, and what exists stays', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.tickAt(T0);
    await w.host.core.ensureDays(FIRST, [T0], T0);
    await settle(w);
    const before = Object.fromEntries(w.files().map(f => [f, w.read(f)]));
    assert.ok(Object.keys(before).length >= 2, 'fixture: something is on the disk');
    w.state.recording = false;
    for (let i = 0; i < 20; i++) { w.state.onScreen = i % 2 === 0; w.tickAt(T0 + (i + 1) * MIN); }
    w.host.noteInteraction(FIRST, 'chat');
    assert.deepEqual(w.host.core.ledger(FIRST).interactions, [], 'nothing is held for later either: it would be written the moment the switch came back on');
    const accepted = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '今天窗外有只鸟路过' }] });
    assert.equal(accepted.refused, 'off');
    assert.deepEqual(await w.host.userSetWorldItem(FIRST, { kind: 'place', name: '河边', note: '' }), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.saveGeneratedWorld(FIRST, { items: [] }), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-10', { next: ['明天去河边'], keep: [] }), { ok: false, why: 'off' });
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + 50 * MIN), false);
    assert.equal(await w.host.returnView(FIRST), null);
    assert.equal(w.host.innerLoopView(FIRST), null);
    assert.equal(w.host.chatLines({ characterId: FIRST, userText: '你好' }), '');
    await settle(w);
    assert.deepEqual(Object.fromEntries(w.files().map(f => [f, w.read(f)])), before, 'not one byte changed');
    assert.equal(w.host.writes, 1);
  }
  const never = worldFor(t, { start: T0 });
  {
    never.state.recording = null;
    for (let i = 0; i < 10; i++) never.tickAt(T0 + i * MIN);
    never.host.noteInteraction(FIRST, 'pat');
    await settle(never);
    assert.equal(existsSync(path.join(never.dir, 'her-day')), false, 'not known yet counts as off: not even the folder');
  }
});

test('switching 「允许记录」 back on does not write about the time it was off: it is a hole (the pointer is not moved)', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.state.onScreen = false; w.tickAt(T0); // hidden from 09:00
    await settle(w);
    w.state.recording = false; w.tickAt(T0 + 30 * MIN); // no time for the choice: the last second it was seen on (09:00) starts the hole
    w.state.recording = true; w.tickAt(T0 + 5 * HOUR);
    await settle(w);
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, null, 'the pointer stays: unseen time from before it went off could still be written');
    assert.deepEqual(w.host.core.ledger(FIRST).unrecorded, [{ from: T0, to: T0 + 5 * HOUR }]);
    assert.equal(await w.host.returnView(FIRST), null, 'she has not come back yet: no finished stretch');
    w.state.onScreen = true; w.tickAt(T0 + 8 * HOUR); // she stays hidden three more hours after it came back on, then is seen
    const later = await w.host.returnView(FIRST);
    assert.deepEqual(later?.items.map(i => [i.gap.from - T0, i.gap.to - T0, i.gap.reason]), [[5 * HOUR, 8 * HOUR, 'hidden']], 'only from when recording came back');
  }
});

test('the app was closed overnight: the next start knows the closed stretch, once, from the app\'s own stop record', async (t) => {
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 20 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = worldFor(t, { start: stamp('2026-12-10', '08:30') });
  {
    w.state.lastStop = stop;
    w.tickAt(stamp('2026-12-10', '08:30'));
    w.tickAt(stamp('2026-12-10', '08:30') + 1000);
    await settle(w);
    assert.deepEqual(w.host.core.ledger(FIRST).closed, [{ from: stop.at, to: stop.at + stop.closedMs, reason: 'closed' }], 'told once');
    const view = await w.host.returnView(FIRST);
    assert.ok(view, 'there is a stretch to write about');
    assert.equal(view!.items.length, 1);
    assert.equal(view!.items[0].gap.reason, 'closed');
    assert.equal(view!.items[0].gap.from, stop.at);
    assert.deepEqual(view!.items[0].plan.pieces.map(p => p.date), ['2026-12-09', '2026-12-10']);
    // The day records exist now, with the closed block the plan names.
    for (const piece of view!.items[0].plan.pieces) assert.ok(w.host.core.store.day(FIRST, piece.date)?.blocks.some(b => b.id === piece.block.id && b.kind === 'unseen'));
    assert.equal(await w.host.markReturnWritten(FIRST, view!.items[0].gap.to), true);
    assert.equal(await w.host.returnView(FIRST), null, 'written about: not asked again');
  }
});

test('the closed stretch belongs to the character who was shown when the app stopped; a clock that went back gives none', async (t) => {
  const stop: LastStop = { at: stamp('2026-12-09', '23:00'), closedMs: 9 * HOUR, exact: false, cause: null, characterId: SECOND, clockBack: false };
  const w = worldFor(t, { start: stamp('2026-12-10', '08:00') });
  {
    w.state.lastStop = stop; w.tickAt(stamp('2026-12-10', '08:00'));
    await settle(w);
    assert.equal(w.host.core.ledger(SECOND).closed.length, 1);
    assert.equal(w.host.core.ledger(FIRST).closed.length, 0);
  }
  const back = worldFor(t, { start: stamp('2026-12-10', '08:00') });
  {
    back.state.lastStop = { at: stamp('2026-12-11', '08:00'), closedMs: 0, exact: true, cause: 'tray', characterId: FIRST, clockBack: true };
    back.tickAt(stamp('2026-12-10', '08:00'));
    await settle(back);
    assert.deepEqual(back.host.core.ledger(FIRST).closed, []);
  }
  const gone = worldFor(t, { start: stamp('2026-12-10', '08:00') });
  {
    gone.state.lastStop = { ...stop, characterId: 'deleted-character-id' }; gone.tickAt(stamp('2026-12-10', '08:00'));
    assert.equal(gone.host.core.ledger(FIRST).closed.length, 1, 'a character that is gone: it falls to the one shown now');
  }
});

test('the clock going backwards loses nothing: the ledger stays in order, the days written stay, no throw', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.tickAt(T0);
    await w.host.core.ensureDays(FIRST, [T0, T0 - 24 * HOUR], T0);
    const days = w.host.core.store.days(FIRST).map(d => d.date);
    w.state.onScreen = false; w.tickAt(T0 + HOUR);
    w.state.onScreen = true; w.tickAt(T0 - 3 * HOUR); // the clock jumped three hours before the first tick
    w.state.onScreen = false; w.tickAt(T0 - 2 * HOUR);
    w.host.noteInteraction(FIRST, 'chat', T0 - 4 * HOUR);
    await settle(w);
    const ledger = w.host.core.ledger(FIRST);
    assert.deepEqual(ledger.changes.map(c => c.at), [...ledger.changes.map(c => c.at)].sort((a, b) => a - b), 'in order');
    assert.ok(ledger.interactions.every((i, n, all) => n === 0 || i.at >= all[n - 1].at));
    assert.deepEqual(w.host.core.store.days(FIRST).map(d => d.date), days, 'the days are all still there');
    assert.doesNotThrow(() => w.host.core.gaps(FIRST, T0 - 5 * HOUR));
  }
});

test('a write that fails (the disk, a locked file) leaves the ledger waiting; the next tick tries again and nothing else is lost', async (t) => {
  let fail = true;
  const { rename } = await import('node:fs/promises');
  const w = worldFor(t, { start: T0, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (fail) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return rename(...args);
  }) as typeof rename } });
  {
    w.tickAt(T0); await settle(w);
    assert.equal(w.files().length, 0, 'nothing reached the disk');
    assert.equal(w.host.core.hasDirty(), true, 'it is still waiting');
    fail = false;
    w.tickAt(T0 + 1000); await settle(w);
    // The ledger, and the day record whose write had failed with it: a ledger write carries the days that are waiting (store.ts writeLedger).
    assert.deepEqual(w.files().map(f => f.slice(f.indexOf('.'))), ['.jsonl', '.ledger.json']);
    assert.equal(w.host.core.hasDirty(), false);
    assert.deepEqual(w.host.core.store.ledger(FIRST).changes, [{ at: T0, seen: true }]);
  }
});

test('interactions are a time and a kind and nothing else; the user\'s chat, pat and feeding make a with-you block of the day', async (t) => {
  const w = worldFor(t, { start: T0 });
  {
    w.tickAt(T0);
    w.host.noteInteraction(FIRST, 'chat', T0 + 20 * MIN); w.host.noteInteraction(FIRST, 'pat', T0 + 22 * MIN); w.host.noteInteraction(FIRST, 'feed', T0 + 24 * MIN);
    w.host.noteInteraction('', 'chat'); w.host.noteInteraction(FIRST, 'wave' as never, T0);
    await settle(w);
    assert.deepEqual(w.host.core.ledger(FIRST).interactions.map(i => i.kind), ['chat', 'pat', 'feed']);
    assert.ok(!w.read(w.files().find(f => f.endsWith('.ledger.json'))!).match(/text|message|content/u));
    const [today] = (await w.host.core.ensureDays(FIRST, [T0 + 30 * MIN], T0 + 30 * MIN))!;
    const withYou = today.blocks.filter(b => b.kind === 'with-you');
    assert.equal(withYou.length, 1);
    assert.deepEqual(withYou.map(b => b.kind === 'with-you' ? [b.chats, b.pats, b.feeds] : null), [[1, 1, 1]]);
  }
});

test('a day with 23 or 25 hours: the time bar the host stores has no overlap and covers only its own day', async (t) => {
  const newYork = (ms: number) => (ms >= Date.UTC(2026, 2, 8, 7) && ms < Date.UTC(2026, 10, 1, 6) ? -240 : -300);
  const calendar = localCalendar(newYork);
  for (const noon of [Date.UTC(2026, 2, 8, 16), Date.UTC(2026, 10, 1, 17)]) {
    const w = worldFor(t, { start: noon, calendar });
    {
      const day = calendar.dayStart(noon), next = calendar.nextDayStart(noon);
      w.state.life = [{ activity: 'humming', from: day + HOUR, to: day + 2 * HOUR }, { activity: 'daydream', from: day + 3 * HOUR, to: day + 4 * HOUR }];
      // Recorded from 00:30 (her own-life log before the first thing the ledger recorded is a hole: nobody knows whether anything was recorded then).
      w.state.onScreen = true; w.tickAt(day + 30 * MIN); w.tickAt(day + 5 * HOUR);
      w.state.onScreen = false; w.tickAt(day + 6 * HOUR);
      w.state.onScreen = true; w.tickAt(day + 20 * HOUR);
      const [record] = (await w.host.core.ensureDays(FIRST, [noon], day + 21 * HOUR))!;
      const blocks = record.blocks.slice().sort((a, b) => a.from - b.from);
      assert.ok(blocks.length >= 3);
      for (let i = 0; i < blocks.length; i++) {
        assert.ok(blocks[i].from >= day && blocks[i].to <= next, 'inside its own day');
        if (i) assert.ok(blocks[i].from >= blocks[i - 1].to, 'no overlap');
      }
      assert.ok(blocks.some(b => b.kind === 'unseen' && b.to - b.from === 14 * HOUR), 'the unseen stretch is its real length');
    }
  }
});

test('the host asks no model and adds nothing to any prompt: its options have no model call at all', (t) => {
  const w = worldFor(t, { start: T0 });
  {
    assert.deepEqual(Object.keys(w.host).filter(k => /model|claude|generate|prompt/i.test(k)), []);
    assert.equal(zone8.dateKey(T0), '2026-12-10');
  }
});
