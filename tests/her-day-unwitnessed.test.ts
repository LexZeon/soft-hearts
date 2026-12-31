// 她的一天 (I-287 step 1j): time the small ledger did not see for itself is a hole (electron/memory/her-day/unwitnessed.ts). While the shared gate is off
// or not known nothing of hers may be written, so where the ledger stopped seeing goes into the app's own run record (one number, witnessedUntil) and
// the next run reads it there. These tests run the real app-session record on the same temporary profile as her files.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { APP_SESSION_FILE, APP_STOP_FILE, AppSessionHost } from '../electron/memory/app-session/host';
import { previousRun, startResume, offReachesBack, stalled } from '../electron/memory/her-day/unwitnessed';
import { OffWatch, UNKNOWN_IS_OFF_MS } from '../electron/memory/her-day/off-stretch';
import type { LastStop } from '../shared/foundation/app-session';
import { FIRST, HOUR, MIN, SECOND, makeWorld, settle, stamp, type World } from './her-day-host-support';

const T0 = stamp('2026-12-10', '09:00');
const m = (at: number) => Math.round((at - T0) / MIN * 100) / 100;
const spans = (list: ReadonlyArray<{ from: number; to: number }>) => list.map(s => [m(s.from), m(s.to)]);
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-unwitnessed-'));

/** One run of the app: its run record (hand-driven clock, no timer) and her day on the same profile, wired the way memory-her-day-wiring.ts wires them. */
function run(dir: string, at: number, atomic?: NonNullable<Parameters<typeof makeWorld>[0]>['atomic']) {
  const clock = { now: at };
  const session = new AppSessionHost({ directory: () => dir, characterId: () => FIRST, clock: () => clock.now, every: () => () => undefined });
  const lastStop = session.begin();
  const world = makeWorld({ start: at, directory: dir, clockStalls: true, atomic });
  world.state.lastStop = lastStop;
  session.useWitness(() => world.host.witnessedUntil());
  return {
    world, session, lastStop,
    tick(when: number) { clock.now = when; world.tickAt(when); },
    /** Ticks every minute from `from` to `to` (the app's clock running: no stretch long enough to count as a stall). */
    walk(from: number, to: number) { for (let when = from; when < to; when += MIN) this.tick(when); this.tick(to); },
    beat(when: number) { clock.now = when; session.beat(); },
    async quit(when: number) { clock.now = when; world.state.now = when; await settle(world); session.stop('tray'); await session.settled(); },
  };
}
const ledgerOf = (w: World, id = FIRST) => w.host.core.store.ledger(id);

test('the gate reads "not known" for ten minutes and the app quits before it reads on: the next run makes it a hole, not her screen time', async () => {
  const dir = temp();
  try {
    const one = run(dir, T0);
    one.world.state.life = [{ activity: 'humming', from: T0, to: T0 + 30 * MIN }];
    one.tick(T0); one.tick(T0 + MIN); await settle(one.world);
    one.world.state.recording = null; // the profile cannot be read from 09:02 on
    for (let minute = 2; minute <= 10; minute++) one.tick(T0 + minute * MIN);
    await one.quit(T0 + 10 * MIN);
    assert.equal(JSON.parse(readFileSync(path.join(dir, APP_STOP_FILE), 'utf8')).witnessedUntil, T0 + MIN, 'the stop record says where the ledger stopped seeing');
    const two = run(dir, T0 + 20 * MIN);
    assert.equal(two.lastStop?.witnessedUntil, T0 + MIN);
    two.world.state.life = one.world.state.life;
    two.tick(T0 + 20 * MIN); await settle(two.world);
    const ledger = ledgerOf(two.world);
    assert.deepEqual(spans(ledger.unrecorded), [[1, 20]], 'from the last second the ledger saw to now');
    assert.deepEqual(spans(ledger.closed), [], 'not a closed stretch either: what the gate said while it was closed is not known');
    const day = two.world.host.core.store.day(FIRST, '2026-12-10')!;
    assert.deepEqual(day.blocks.filter(b => b.from < T0 + 20 * MIN && T0 + MIN < b.to).map(b => [b.kind, m(b.from), m(b.to)]), [], 'no block of any kind in it');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a whole run with the gate off (the master switch off in that version) or never readable: the next run makes it a hole, closed stretches and all', async () => {
  for (const between of [false, null] as const) {
    const dir = temp();
    try {
      const one = run(dir, T0);
      one.walk(T0, T0 + 30 * MIN); await one.quit(T0 + 30 * MIN);
      const two = run(dir, T0 + HOUR);
      two.world.state.recording = between;
      for (let minute = 60; minute <= 120; minute += 10) two.tick(T0 + minute * MIN);
      two.beat(T0 + 120 * MIN);
      await two.quit(T0 + 2 * HOUR);
      assert.equal(two.session.lastStop()?.witnessedUntil, T0 + 30 * MIN, 'fixture: the first run saw to its end');
      const three = run(dir, T0 + 3 * HOUR);
      assert.equal(three.lastStop?.witnessedUntil, T0 + 30 * MIN, `a run that never saw it carries the moment over (gate ${between})`);
      three.tick(T0 + 3 * HOUR); await settle(three.world);
      const ledger = ledgerOf(three.world);
      assert.deepEqual(spans(ledger.unrecorded), [[30, 180]], `gate ${between}: from the first run's last second to the third run's first`);
      assert.deepEqual(spans(ledger.closed), [], 'neither closed stretch is told: the gate was not seen on across them');
      assert.deepEqual(spans(three.world.host.core.gaps(FIRST, T0 + 3 * HOUR).gaps), [], 'so nothing is asked about it on return');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('the previous run saw to its end: the closed stretch is told as before, and only a slow start of this run is a hole', async () => {
  const dir = temp();
  try {
    const one = run(dir, T0);
    one.walk(T0, T0 + 30 * MIN); await one.quit(T0 + 30 * MIN);
    const two = run(dir, T0 + HOUR);
    two.world.state.recording = null; // the profile is read five minutes after the start
    for (let minute = 60; minute < 65; minute++) two.tick(T0 + minute * MIN);
    two.world.state.recording = true; two.walk(T0 + 65 * MIN, T0 + 90 * MIN); await settle(two.world);
    const ledger = ledgerOf(two.world);
    assert.deepEqual(spans(ledger.closed), [[30, 60]], 'the app was closed: its own record says so');
    assert.deepEqual(spans(ledger.unrecorded), [[60, 65]], 'and the five minutes nobody could read the gate are a hole');
    await two.quit(T0 + 90 * MIN); // a quick start after a clean quit: no hole at all
    const four = run(dir, T0 + 100 * MIN);
    four.tick(T0 + 100 * MIN + 3_000); await settle(four.world);
    assert.deepEqual(spans(ledgerOf(four.world).unrecorded), [[60, 65]], 'a few seconds before the gate is read is no hole');
    assert.deepEqual(spans(ledgerOf(four.world).closed), [[30, 60], [90, 100]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('her own switch was off when the gate went unreadable and the app quit: the shared hole and hers make a union, neither cuts the other short', async () => {
  const dir = temp();
  try {
    const one = run(dir, T0 - 10 * MIN);
    one.world.state.current = SECOND; one.tick(T0 - 10 * MIN);
    one.world.state.current = FIRST; one.tick(T0); await settle(one.world);
    assert.equal((await one.world.host.setDayEnabled(FIRST, false)).ok, true, 'fixture: her own switch goes off at 09:00');
    one.tick(T0 + 9 * MIN);
    one.world.state.recording = null; // 09:10: the gate cannot be read; the app quits at 09:20
    for (let minute = 10; minute <= 20; minute++) one.tick(T0 + minute * MIN);
    await one.quit(T0 + 20 * MIN);
    const two = run(dir, T0 + HOUR);
    two.tick(T0 + HOUR); await settle(two.world);
    assert.deepEqual(spans(ledgerOf(two.world, SECOND).unrecorded), [[9, 60]], 'the other character: the shared hole');
    assert.deepEqual(spans(ledgerOf(two.world, FIRST).unrecorded), [], 'hers is not touched while she is off');
    two.world.state.now = T0 + 2 * HOUR;
    assert.equal((await two.world.host.setDayEnabled(FIRST, true)).ok, true);
    await settle(two.world);
    assert.deepEqual(spans(ledgerOf(two.world, FIRST).unrecorded), [[0, 120]], 'her own hole from 09:00 to 11:00 covers the shared one whole');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the app\'s run record: written only once something reports it; a run that never saw it carries the last one; an older record says nothing', async () => {
  const dir = temp();
  try {
    const clock = { now: T0 };
    const bare = new AppSessionHost({ directory: () => dir, characterId: () => null, clock: () => clock.now, every: () => () => undefined });
    bare.begin(); clock.now += MIN; bare.beat(); await bare.settled();
    assert.equal('witnessedUntil' in JSON.parse(readFileSync(path.join(dir, APP_SESSION_FILE), 'utf8')), false, 'nobody reported: the record is as before');
    bare.stop('tray');
    clock.now += MIN;
    const never = new AppSessionHost({ directory: () => dir, characterId: () => null, clock: () => clock.now, every: () => () => undefined });
    assert.equal(never.begin()?.witnessedUntil, undefined, 'an older record: nothing claimed (believed to its end, as before)');
    never.useWitness(() => null); clock.now += MIN; never.beat(); await never.settled();
    assert.equal(JSON.parse(readFileSync(path.join(dir, APP_SESSION_FILE), 'utf8')).witnessedUntil, null, 'reported, never seen, nothing to carry: null');
    never.stop('tray');
    const seeing = new AppSessionHost({ directory: () => dir, characterId: () => null, clock: () => clock.now, every: () => () => undefined });
    assert.equal(seeing.begin()?.witnessedUntil, null);
    seeing.useWitness(() => T0 + 5 * MIN); clock.now += MIN; seeing.beat(); await seeing.settled();
    assert.equal(JSON.parse(readFileSync(path.join(dir, APP_SESSION_FILE), 'utf8')).witnessedUntil, T0 + 5 * MIN);
    // Killed: no stop. The next run reads the beat's number; a run after it that never sees the gate carries it over.
    const carry = new AppSessionHost({ directory: () => dir, characterId: () => null, clock: () => clock.now, every: () => () => undefined });
    assert.equal(carry.begin()?.witnessedUntil, T0 + 5 * MIN);
    carry.useWitness(() => { throw Error('a reader that throws says nothing'); });
    carry.stop('tray');
    assert.equal(JSON.parse(readFileSync(path.join(dir, APP_STOP_FILE), 'utf8')).witnessedUntil, T0 + 5 * MIN);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the her-day wiring hands the app\'s run record its witness (a source line: the wiring is not run in tests)', () => {
  const wiring = readFileSync(path.join(import.meta.dirname, '..', 'electron', 'wiring', 'memory-her-day-wiring.ts'), 'utf8');
  assert.match(wiring, /needs\.appSession\.useWitness\(\(\) => host\.witnessedUntil\(\)\)/);
});

test('pure: what the previous run did not see, and where this run\'s start is a hole', () => {
  const stop = (fields: Partial<LastStop>): LastStop => ({ at: T0, closedMs: HOUR, exact: true, cause: 'tray', characterId: FIRST, clockBack: false, ...fields });
  assert.equal(previousRun(null), null);
  assert.deepEqual(previousRun(stop({})), { watched: true, from: T0, begun: T0 + HOUR, stoppedAt: T0 }, 'an older record: believed to its end');
  assert.deepEqual(previousRun(stop({ witnessedUntil: T0 - 2_000 })), { watched: true, from: T0, begun: T0 + HOUR, stoppedAt: T0 }, 'a second or two short: saw to its end');
  assert.deepEqual(previousRun(stop({ witnessedUntil: T0 - UNKNOWN_IS_OFF_MS - 1 })), { watched: false, from: T0 - UNKNOWN_IS_OFF_MS - 1, begun: T0 + HOUR, stoppedAt: T0 });
  assert.deepEqual(previousRun(stop({ witnessedUntil: null })), { watched: false, from: null, begun: T0 + HOUR, stoppedAt: T0 }, 'never seen: from the last thing each ledger knows');
  assert.equal(previousRun(stop({ clockBack: true, closedMs: 0 }))?.begun, null);
  assert.equal(startResume(previousRun(stop({})), T0 + HOUR + UNKNOWN_IS_OFF_MS), null, 'a start within the tolerance');
  assert.deepEqual(startResume(previousRun(stop({})), T0 + HOUR + UNKNOWN_IS_OFF_MS + 1), { from: T0 + HOUR, to: T0 + HOUR + UNKNOWN_IS_OFF_MS + 1 });
  assert.deepEqual(startResume(previousRun(stop({ witnessedUntil: T0 - HOUR })), T0 + 2 * HOUR), { from: T0 - HOUR, to: T0 + 2 * HOUR });
  assert.equal(offReachesBack(previousRun(stop({}))), T0, 'a run that begins off reaches back to the stop (it notes no closed stretch)');
  assert.equal(offReachesBack(previousRun(stop({ witnessedUntil: null }))), null);
  assert.equal(offReachesBack(null), undefined);
  assert.deepEqual(stalled(T0, T0 + 91_000, 90_000), { from: T0, to: T0 + 91_000 });
  assert.equal(stalled(T0, T0 + 90_000, 90_000), null);
  assert.equal(stalled(T0, T0 - HOUR, 90_000), null, 'a clock put back is not a stall');
  const watch = new OffWatch();
  watch.sawOff(T0, { on: false, at: T0 });
  watch.reachBack(T0 - HOUR);
  assert.deepEqual(watch.resumed(T0 + HOUR), { from: T0 - HOUR, to: T0 + HOUR }, 'the earlier of the two');
  const unknown = new OffWatch();
  unknown.sawOff(T0, null); unknown.reachBack(T0 - HOUR);
  assert.deepEqual(unknown.resumed(T0 + HOUR), { from: null, to: T0 + HOUR }, 'not known stays not known');
});

test('a run that begins off reaches its off stretch back over what the previous run did not see', async () => {
  const dir = temp();
  try {
    const one = run(dir, T0);
    one.tick(T0); one.tick(T0 + MIN); await settle(one.world);
    one.world.state.recording = null;
    for (let minute = 2; minute <= 30; minute += 4) one.tick(T0 + minute * MIN);
    await one.quit(T0 + 30 * MIN);
    const two = run(dir, T0 + HOUR);
    two.world.state.recording = false; two.world.state.choice = { on: false, at: T0 + 20 * MIN }; // turned off somewhere in the unreadable stretch
    two.tick(T0 + HOUR);
    two.world.state.recording = true; two.world.state.choice = { on: true, at: T0 + 70 * MIN };
    two.tick(T0 + 70 * MIN); await settle(two.world);
    assert.deepEqual(spans(ledgerOf(two.world).unrecorded), [[1, 70]], 'from the last second run one saw, not from 09:20');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('what this run could not write down does not count as seen: the run record says the earliest moment still waiting, and the next run makes the rest a hole', async () => {
  const dir = temp();
  const refuse = { ledger: false };
  const atomic = { platform: 'linux' as const, rename: (async (...args: Parameters<typeof rename>) => {
    if (refuse.ledger && String(args[1]).endsWith('.ledger.json')) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
    return rename(...args);
  }) as typeof rename };
  try {
    const one = run(dir, T0, atomic);
    one.walk(T0, T0 + 5 * MIN); await settle(one.world);
    refuse.ledger = true; // from here the ledger file does not take a write
    one.world.state.onScreen = false; one.walk(T0 + 5 * MIN, T0 + 20 * MIN);
    await one.quit(T0 + 20 * MIN);
    const stopped = JSON.parse(readFileSync(path.join(dir, APP_STOP_FILE), 'utf8')).witnessedUntil;
    assert.ok(stopped <= T0 + 6 * MIN, `the hidden window from 09:05 never reached the disk: the record says ${m(stopped)}`);
    refuse.ledger = false;
    const two = run(dir, T0 + HOUR);
    two.tick(T0 + HOUR); await settle(two.world);
    const holes = spans(ledgerOf(two.world).unrecorded);
    assert.equal(holes.length, 1);
    assert.ok(holes[0][0] <= 6 && holes[0][1] === 60, `a hole from where the disk stopped knowing: ${JSON.stringify(holes)}`);
    assert.deepEqual(spans(ledgerOf(two.world).closed), [], 'no closed stretch claimed after it');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
