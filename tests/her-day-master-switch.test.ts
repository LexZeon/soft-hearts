// 她的一天 (I-287): the master switch (knobs.live.writing) stops the whole unit, not only the model's part. Before this the host kept the time bar
// and wrote her files as soon as 「允许记录」 was on, while every piece that reads them was still off: data of hers piling up in a real profile for
// nothing, in a format that was still changing. The app's wiring now hands the host its gate through liveRecording: master switch first, then the
// user's switch. What is already on the disk is not touched, and the user's deletions still reach it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { emptyLedger } from '../electron/memory/her-day/ledger';
import { liveRecording } from '../electron/memory/her-day/wiring';
import { FIRST, HOUR, MIN, makeWorld, stamp, type World } from './her-day-host-support';
import { world } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const OFF: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: false } };
const T = stamp('2026-12-10', '08:30');

/** A morning with everything the host would record: the app was closed overnight, she hummed, the user chatted, the window was hidden and came back. */
function morning(knobs: HerDayKnobs, directory?: string): World {
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: T, directory, gate: recording => liveRecording(recording, knobs) });
  w.state.lastStop = stop;
  w.tickAt(T);
  w.state.life = [{ activity: 'humming', from: T, to: T + 20 * MIN }];
  w.host.noteInteraction(FIRST, 'chat', T + 25 * MIN);
  w.state.onScreen = false; w.tickAt(T + 30 * MIN);
  w.state.onScreen = true; w.tickAt(T + 2 * HOUR);
  return w;
}

test('liveRecording: with the master switch off the answer is off whatever the user chose, and the user\'s switch is not asked', () => {
  for (const choice of [true, false, null]) {
    let asked = 0;
    assert.equal(liveRecording(() => { asked++; return choice; }, OFF)(), false, String(choice));
    assert.equal(asked, 0, 'not asked');
    assert.equal(liveRecording(() => { asked++; return choice; }, ON)(), choice, 'on: the user\'s switch decides, not known stays not known');
    assert.equal(asked, 1);
  }
});

test('master switch off: a whole morning leaves no file and no time bar, gives no view, and takes nothing in', async () => {
  const w = morning(OFF);
  try {
    await w.host.flush();
    assert.deepEqual(w.files(), [], 'no file of hers');
    assert.deepEqual(w.host.core.ledger(FIRST), emptyLedger(), 'nothing held in memory either');
    assert.equal(w.host.innerLoopView(FIRST), null);
    assert.equal(await w.host.returnView(FIRST), null);
    const taken = await w.host.accept({ characterId: FIRST, source: 'return', drafts: [{ text: '在小木屋里待着', block: '2026-12-10/u0000' }], limit: 2 });
    assert.equal(taken.refused, 'off');
    assert.deepEqual(await w.host.saveGeneratedWorld(FIRST, world()), { ok: false, why: 'off' });
    assert.deepEqual(w.files(), []);
  } finally { w.cleanup(); }
});

test('master switch on: the same morning is recorded (the gate is the only difference)', async () => {
  const w = morning(ON);
  try {
    await w.host.flush();
    assert.ok(w.files().some(file => file.endsWith('.ledger.json')), w.files().join(','));
    assert.ok(w.host.core.ledger(FIRST).changes.length > 0);
    assert.equal(w.host.core.ledger(FIRST).interactions.length, 1);
  } finally { w.cleanup(); }
});

test('what an earlier run wrote stays byte for byte while the master switch is off, and the user can still delete it', async () => {
  const on = morning(ON);
  try {
    await on.host.saveGeneratedWorld(FIRST, world());
    await on.host.flush();
    const files = on.files();
    assert.ok(files.length >= 2, files.join(','));
    const before = files.map(file => on.read(file));
    const off = morning(OFF, on.dir);
    off.tickAt(T + 5 * HOUR);
    await off.host.flush();
    assert.deepEqual(off.files(), files);
    assert.deepEqual(off.files().map(file => off.read(file)), before, 'not a byte changed');
    await off.host.core.store.clear(FIRST);
    assert.deepEqual(off.files(), [], 'the user\'s deletion is not gated');
  } finally { on.cleanup(); }
});
