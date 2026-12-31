/**
 * 知道你别的程序的窗口在哪, tried to break by somebody else (docs/claude/2026-12-24-where-windows-are.md 「复查」). Each of these was wrong before:
 * a screen already locked when the app starts, an "off" that could not be saved, a display's scale changed under still windows, a trace of your
 * windows in her mood's record, a place left in her page while she is hidden. And her own looking while windows go wild, on a real model.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { NOBODY_S, REST_MS, screenAway, WindowPlaces, windowPlacesUse, WindowsPlacesReader, type PlacesHelper, type PlacesReader } from '../electron/senses/window-places';
import { SightHost } from '../electron/stage/real-looking';
import { RealLook, lookTemper, windowSaid, type SightsReading } from '../shared/behaviors/real-looking';
import { RealLooking } from '../src/unbound/her/real-looking';
import type { WindowPlacesReading } from '../shared/senses/window-places';
import { USER_ACTIVITY_KNOBS } from '../shared/behaviors/user-activity/knobs';
import { lookRun, seeded } from './helpers/real-looking-run';

const READING: WindowPlacesReading = { front: 1, windows: [{ id: 1, rect: { x: 10, y: 20, width: 300, height: 200 } }] };

test('the screen was locked before the app started (or its state cannot be told): not to be read; the events still count at once', () => {
  let state: unknown = 'locked'; const on = new Map<string, () => void>(); let moved = 0, asked = 0;
  const away = screenAway({ on: (event, then) => { on.set(event, then); }, state: seconds => { asked = seconds; return state; } }, () => { moved++; });
  assert.equal(away(), true, 'locked, and no event ever came'); state = 'active'; assert.equal(away(), false); state = 'idle'; assert.equal(away(), true, 'nobody at the keys for a while: away, also while 「知道你是不是在忙」 is off');
  assert.equal(asked, NOBODY_S); assert.equal(NOBODY_S, USER_ACTIVITY_KNOBS.presence.awayAfterMinutes * 60, 'the same five minutes as everywhere');
  for (const odd of ['unknown', undefined, null]) { state = odd; assert.equal(away(), true, String(odd)); }
  state = 'active'; on.get('lock-screen')!(); assert.equal(away(), true); assert.equal(moved, 1, 'told at once'); on.get('unlock-screen')!(); assert.equal(away(), false);
  on.get('suspend')!(); assert.equal(away(), true); on.get('resume')!(); assert.equal(away(), false); assert.equal(moved, 4);
  assert.equal(screenAway({ on: () => {}, state: () => { throw new Error('gone'); } }, () => {})(), true);
});

test('"off" that cannot be written is tried again, and never comes back as "on"', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'window-places-off-'));
  try {
    let now = 0, full = false, writes = 0; const reader: PlacesReader = { start: () => {}, stop: () => {} };
    const make = () => new WindowPlaces({ directory: () => dir, reader, use: () => 'yes', clock: () => now, write: async (file, text) => { writes++; if (full) throw new Error('ENOSPC'); await (await import('node:fs/promises')).writeFile(file, text); } });
    const a = make(); a.set(true); await a.flush(); assert.match(await readFile(path.join(dir, 'window-places.json'), 'utf8'), /true/);
    full = true; a.set(false); await a.flush(); assert.equal(a.view().enabled, false);
    const b = make(); await b.load(); assert.equal(b.view().enabled, false, 'after a restart it is still off'); assert.deepEqual(await readdir(dir), [], 'no file: off');
    full = false; const n = writes; for (let k = 0; k < 20; k++) { now += 1000; a.tick(); } await a.flush(); assert.ok(writes > n && writes < n + 5, `${writes - n}`); assert.match(await readFile(path.join(dir, 'window-places.json'), 'utf8'), /false/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the switch hammered: one helper, not ten; the last click counts', () => {
  let now = 0, starts = 0, running = false; const host = new WindowPlaces({ directory: () => null, reader: { start: () => { starts++; running = true; }, stop: () => { running = false; } }, use: () => 'yes', clock: () => now });
  for (let k = 0; k < 20; k++) { host.set(k % 2 === 0); now += 40; } assert.equal(starts, 1); assert.equal(running, false);
  host.set(true); now += REST_MS; host.tick(); assert.equal(starts, 2); assert.equal(running, true); for (let k = 0; k < 5; k++) { host.set(true); host.tick(); } assert.equal(starts, 2);
});

test('a display is unplugged or scaled anew while no window moves: the places are measured again, not repeated', () => {
  let say = (_: string) => {}, scale = 1; const heard: (WindowPlacesReading | null)[] = [];
  const helper: PlacesHelper = { onData: l => { say = l; }, onExit: () => {}, kill: () => {}, ended: false };
  const reader = new WindowsPlacesReader(() => helper, r => ({ x: r.x / scale, y: r.y / scale, width: r.width / scale, height: r.height / scale }), 7);
  reader.start(r => heard.push(r), () => {}); say('w 1 1,300,300,900,900\n'); scale = 1.5; say('=\n');
  assert.deepEqual(heard.map(r => r!.windows[0]!.rect), [{ x: 300, y: 300, width: 600, height: 600 }, { x: 200, y: 200, width: 400, height: 400 }]);
});

test('200 rounds of anything in any order (the switch hammered, lock, sleep, hiding, a helper that ends or speaks late): never two helpers, never a reading when there may be none, never an old one', () => {
  let known = 0, helpers = 0;
  for (let round = 0; round < 200; round++) {
    const random = seeded(round * 7919 + 13), helper: { now: { heard(r: WindowPlacesReading | null): void; ended(): void } | null } = { now: null }; let now = 0, use: 'yes' | 'no-use' | 'wait' = 'yes', on = false, saidAt = -Infinity;
    const reader: PlacesReader = { start: (heard, ended) => { assert.equal(helper.now, null, 'two helpers'); helper.now = { heard, ended }; helpers++; }, stop: () => { helper.now = null; } };
    const host = new WindowPlaces({ directory: () => null, reader, use: () => use, clock: () => now });
    for (let k = 0; k < 400; k++) {
      const r = random();
      if (r < 0.12) { on = random() < 0.5; host.set(on); } else if (r < 0.24) use = (['yes', 'yes', 'no-use', 'wait'] as const)[Math.floor(random() * 4)]!;
      else if (r < 0.55) { if (helper.now) { helper.now.heard(READING); saidAt = now; } } else if (r < 0.6) { const gone = helper.now; helper.now = null; if (gone) { gone.ended(); saidAt = -Infinity; } }
      else now += random() * 3000;
      const read = host.read(); if (!on || use !== 'yes') { assert.equal(read, null); assert.equal(helper.now, null, 'a helper runs that may not'); saidAt = -Infinity; } else if (read) { known++; assert.ok(now - saidAt <= 3500, 'old'); }
      if (random() < 0.5) host.tick();
    }
    host.dispose(); assert.equal(helper.now, null);
  }
  assert.ok(known > 5000 && helpers > 1000, `${known} ${helpers}`);
});

test('another program\'s window leaves no trace: neither a switch nor a window you name is told to her mood (its moments are written down with the time)', () => {
  const at = { x: -3, y: 0.2 }, run = (id: string, kind: 'said' | 'switched' | 'opened') => {
    const look = new RealLook(seeded(3)), events: string[] = []; let looked = 0;
    for (let n = 0; n < 40; n++) for (let k = 0; k < 1300; k++) { const { kind: now } = look.frame({ dt: 0.05, may: 'all', seen: n && k < 80 ? [{ id: `${id}:${n}`, kind, at }] : [], pointer: null, youKnown: true, onHer: false, temper: lookTemper(null, null) }); if (now === kind) looked++; events.push(...look.takeEvents()); }
    return { looked, noticed: events.filter(e => e === 'noticed').length };
  };
  const switched = run('switched', 'switched'), theirs = run('theirs', 'said'); assert.ok(switched.looked > 0 && theirs.looked > 0); assert.equal(switched.noticed, 0); assert.equal(theirs.noticed, 0);
  assert.ok(run('said', 'said').noticed > 0, 'a corner of the screen you name is still something seen'); assert.ok(run('opened', 'opened').noticed > 0);
  // The host marks which is which.
  const host = new SightHost({ now: () => 0, followsMouse: () => false, cursor: () => ({ x: 0, y: 0 }), ownWindows: () => [], display: () => ({ x: 0, y: 0, width: 1920, height: 1080 }), screens: () => [{ x: 0, y: 0, width: 1920, height: 1080 }], otherWindows: () => READING }, () => true);
  host.heard('你看左边那个窗口'); assert.match(host.read({ x: 900, y: 600, width: 300, height: 400 })!.sights[0]!.id, /^theirs:/); host.heard('你看右上角'); assert.match(host.read({ x: 900, y: 600, width: 300, height: 400 })!.sights[0]!.id, /^said:/);
  host.heard('你看右边那个窗口'); assert.match(host.read({ x: 900, y: 600, width: 300, height: 400 })!.sights[0]!.id, /^theirs:/, 'no window there: the right side, and the record does not tell which of the two it was');
});

test('caught while she looks at the window you went over to: she still looks aside or back at you, and reddens, but her mood is told nothing', () => {
  const run = (kind: 'switched' | 'window', shy: number) => {
    let caught = 0, red = 0; const told: string[] = [];
    for (let n = 1; n <= 80; n++) {
      const real = new RealLooking(seeded(n * 53), true); real.onEvent = event => { told.push(event); }; let since = -1, over = -1;
      for (let k = 0; k < 30 * 6; k++) {
        const now = k / 30, { kind: was } = real.out; if (was === kind && since < 0) since = now; if (since >= 0 && over < 0 && now - since >= 0.4) over = now;
        real.set({ pointer: over >= 0 ? { x: 0, y: 0.7 } : { x: 6, y: 5 }, sights: k > 45 ? [{ id: `${kind}:1`, kind, x: -7, y: 0.4 }] : [] }); // your cursor comes to her face a moment into her look
        real.frame(1 / 30, { may: 'all', noPeek: true, view: null, character: { shy } as never, eyes: { x: 0, y: 0.7 }, tall: { x: 1.2, y: 1.6 }, headYaw: 0 });
        if (over >= 0 && now - over < 0.6 && was === kind && (real.out.kind === 'aside' || real.out.kind === 'back')) caught++;
        red = Math.max(red, (real as unknown as { red: number }).red);
      }
    }
    return { caught, red, told: told.length };
  };
  const theirs = { shy: run('switched', 95), bold: run('switched', 5) }, own = { shy: run('window', 95), bold: run('window', 5) }, all = JSON.stringify({ theirs, own });
  for (const r of [theirs.shy, theirs.bold, own.shy, own.bold]) assert.ok(r.caught >= 8, all);
  assert.ok(own.shy.told >= 8 && own.bold.told >= 8, `the app's own window: her mood hears of it, as before ${all}`);
  assert.deepEqual([theirs.shy.told, theirs.bold.told], [0, 0], all); assert.ok(theirs.shy.red > 0.3 && own.shy.red > 0.3, all);
});

test('the helper started anew while nobody asked (a locked screen, a hidden page): its number 2 is another window now, and she does not turn to that', () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1080 }, her = { x: 900, y: 600, width: 300, height: 400 }, w = (id: number, x: number) => ({ id, rect: { x, y: 100, width: 500, height: 600 } }); let now = 0, windows: WindowPlacesReading = { front: 1, windows: [w(1, 1300), w(2, 20)] };
  const host = new SightHost({ now: () => now, followsMouse: () => false, cursor: () => ({ x: 0, y: 0 }), ownWindows: () => [], display: () => screen, screens: () => [screen], otherWindows: () => windows }, () => true);
  host.read(her); host.heard('你看左边那个窗口'); assert.ok(host.read(her)!.sights[0]!.x < 0); now = 5000; windows = { front: 1, windows: [w(1, 20), w(2, 1300)] }; assert.deepEqual(host.read(her)!.sights, []);
});

/** The real reader, the switch and her looking joined up, with a made-up helper. */
function whole() {
  const screen = { x: 0, y: 0, width: 1920, height: 1080 }, her = { x: 900, y: 600, width: 300, height: 400 }, w = { now: 0, use: 'yes' as 'yes' | 'wait' }, helpers: { say(line: string): void; end(): void }[] = [];
  const reader = new WindowsPlacesReader(() => { let say = (_: string) => {}, end = () => {}; helpers.push({ say: line => say(line), end: () => end() }); return { onData: l => { say = l; }, onExit: l => { end = l; }, kill: () => {}, ended: false }; }, r => r, 7);
  const places = new WindowPlaces({ directory: () => null, reader, use: () => w.use, clock: () => w.now });
  const sights = new SightHost({ now: () => w.now, followsMouse: () => false, cursor: () => ({ x: 0, y: 0 }), ownWindows: () => [], display: () => screen, screens: () => [screen], otherWindows: () => places.read() }, () => true);
  /** She sleeps and wakes (or the switch is clicked off and on) and the next helper speaks, all while her page is busy and asks nothing. */
  const anew = (line: string) => { w.use = 'wait'; places.tick(); w.use = 'yes'; w.now += REST_MS; places.tick(); helpers.at(-1)!.say(line); };
  places.set(true);
  return { w, helpers, places, sights, anew, look: () => sights.read(her)!.sights };
}
const LEFT = '20,100,520,700', RIGHT = '1300,100,1800,700';

test('the helper started anew within a second or two, nobody having asked meanwhile: its numbers are other windows, so what was kept of the old ones is gone', () => {
  const named = whole(); named.helpers[0]!.say(`w 1 1,${RIGHT};2,${LEFT}\n`); named.look();
  named.sights.heard('你看左边那个窗口'); assert.ok(named.look()[0]!.x < 0);
  named.anew(`w 1 1,${LEFT};2,${RIGHT}\n`); assert.equal(named.helpers.length, 2); assert.ok(named.w.now < 3000);
  assert.deepEqual(named.look(), [], 'number 2 is the right one now: she does not turn to it');
  named.sights.heard('你看左边那个窗口'); assert.ok(named.look()[0]!.x < 0, 'named again: the left one, by its new number');

  // The window you work in is number 1, then number 2: you went nowhere.
  const same = whole(); same.helpers[0]!.say(`w 1 1,${RIGHT};2,${LEFT}\n`); same.look();
  same.anew(`w 2 2,${RIGHT};1,${LEFT}\n`); for (let k = 0; k < 30; k++) { same.w.now += 100; assert.deepEqual(same.look(), [], 'no window you went over to'); }

  // "The other window" counts from the one you were in: that is not known of the old numbers either, also when the line comes before her page asks.
  const other = whole(); other.helpers[0]!.say(`w 1 1,${RIGHT};2,${LEFT}\n`); other.look(); other.helpers[0]!.say(`w o 1,${RIGHT};2,${LEFT}\n`); other.look();
  other.anew(`w o 2,${RIGHT};1,${LEFT}\n`); other.sights.heard('你看另一个窗口'); assert.ok(!(other.look()[0]?.x! > 0), 'not the very window you were in');
});

test('a helper that ended is not heard any more, and one that was started before cannot speak for, or end, the one that runs', () => {
  const line = `w 1 1,${LEFT}\n`, heard: unknown[] = []; let say = (_: string) => {}, end = () => {}, ended = 0;
  const reader = new WindowsPlacesReader(() => ({ onData: l => { say = l; }, onExit: l => { end = l; }, kill: () => {}, ended: false }), r => r, 7);
  reader.start(r => heard.push(r), () => { ended++; }); say(line); end(); say(line); end(); // what was still in its pipe comes after its end
  assert.deepEqual([heard.length, ended], [1, 1]);

  const runs: { heard(r: WindowPlacesReading | null): void; ended(): void }[] = []; let now = 0, use: 'yes' | 'wait' = 'yes';
  const host = new WindowPlaces({ directory: () => null, reader: { start: (h, e) => { runs.push({ heard: h, ended: e }); }, stop: () => {} }, use: () => use, clock: () => now });
  host.set(true); use = 'wait'; host.tick(); use = 'yes'; now += REST_MS; host.tick(); assert.equal(runs.length, 2);
  runs[0]!.heard(READING); assert.equal(host.read(), null, 'the old one speaks: not known'); runs[1]!.heard(READING); assert.ok(host.read());
  runs[0]!.ended(); assert.ok(host.read()); assert.equal(host.view().state, 'reading'); host.set(false); now += REST_MS; host.set(true); assert.equal(runs.length, 3);
});

test('every way the things it needs can stand, one after another: read only when all of them do, and not one place kept otherwise', () => {
  const names = ['switched', 'looking', 'unlocked', 'shown', 'awake', 'here'] as const, all = 2 ** names.length; let now = 0, state = 0, running = 0, known = 0;
  const is = (name: typeof names[number]) => !!(state & 1 << names.indexOf(name)); let heard: (r: WindowPlacesReading | null) => void = () => {};
  const host = new WindowPlaces({ directory: () => null, clock: () => now, use: () => windowPlacesUse({ looking: is('looking'), locked: !is('unlocked'), shown: is('shown'), asleep: !is('awake'), userAway: !is('here') }),
    reader: { start: h => { assert.equal(++running, 1); heard = h; }, stop: () => { running--; } } });
  const place: WindowPlacesReading = { front: 1, windows: [{ id: 1, rect: { x: 71317, y: 20, width: 300, height: 200 } }] }, kept = () => /71317/.test(JSON.stringify(host));
  for (let from = 0; from < all; from++) for (const to of [all - 1, from, all - 1, all - 1 - from]) {
    state = to; host.set(is('switched')); now += REST_MS; host.tick(); if (running) heard(place);
    if (to === all - 1) { known++; assert.deepEqual(host.read(), place); assert.ok(kept()); }
    else { assert.equal(running, 0, `a helper runs: ${to.toString(2)}`); heard(place); assert.ok(!kept(), `a place is kept: ${to.toString(2)}`); assert.equal(host.read(), null); }
  }
  assert.ok(known >= 2 * all);
});

test('she is hidden: her page keeps no place, and coming back she does not look where a window was', () => {
  const real = new RealLooking(seeded(2), true), frame = () => real.frame(1 / 60, { may: 'all', view: null, character: null, eyes: { x: 0, y: 0.7 }, tall: { x: 1.2, y: 1.6 }, headYaw: 0 });
  real.set({ pointer: null, sights: [] }); for (let k = 0; k < 90; k++) { real.set({ pointer: null, sights: [] }); frame(); }
  for (let k = 0; k < 60; k++) { real.set({ pointer: null, sights: [{ id: 'theirs:1', kind: 'said', x: -7.31, y: 3.17 }] }); frame(); } assert.equal(real.out.kind, 'said');
  real.forget(); const kept = JSON.stringify(real, (_, v) => v instanceof Map ? [...v] : v); assert.doesNotMatch(kept, /7\.31|3\.17/); assert.doesNotMatch(kept, /"x":-6\.09/, 'nor measured from her eyes');
  for (let k = 0; k < 30; k++) assert.notEqual(frame().kind, 'said');
});

test('words that are no window on the screen', () => {
  for (const line of ['那个窗口期快过了', '那扇窗漏风', '左边那扇窗的玻璃碎了', '把那扇窗关上，冷', '我关了左边那个窗口', '左边那个窗口被我关掉了']) assert.equal(windowSaid(line), null, line);
  for (const line of ['左边那个窗口是什么', '你看那个窗口']) assert.ok(windowSaid(line), line);
});

for (const model of ['Gene', 'One'] as const) test(`${model}: windows fly about, close, come back, and the reading drops out: her head never jumps, and she lets go`, async () => {
  const random = seeded(77); let x = -4, y = 0, n = 1, there = true, lastMove = -9;
  const wild = (t: number): SightsReading => {
    if (t > 12) return { pointer: null, sights: [] };
    if (t - lastMove >= 1) { lastMove = t; x = random() * 16 - 8; y = random() * 10 - 5; if (random() < 0.4) n++; there = random() < 0.8; } // the helper speaks once a second
    return { pointer: null, sights: there ? [{ id: `theirs:${n}`, kind: 'said', x, y }, { id: `switched:${n}`, kind: 'switched', x: -x, y }] : [] };
  };
  for (const fps of [30, 60]) {
    x = -4; y = 0; n = 1; there = true; lastMove = -9; const r = await lookRun(model, fps, { seconds: 18, sights: wild });
    const k = fps / 60;
    assert.ok(r.jerk * k ** 2 < 0.35 && r.step * k < 3, `jerk ${r.jerk * k ** 2} step ${r.step * k}`); assert.equal(r.shots.at(-1)!.kind, null); assert.ok(Math.abs(r.shots.at(-1)!.body) < 0.02);
  }
});
