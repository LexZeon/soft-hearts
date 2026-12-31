/**
 * 她看向那扇窗 (docs/claude/2026-12-24-where-windows-are.md): which window your words or hers mean, which spot of it is to be seen, when you
 * went over to another one, what her looking makes of it, how her mood changes it and what comes back; then on real models, frame by frame.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { REAL_LOOKING, RealLook, fillsScreen, lookTemper, meantWindow, seenSpot, windowSaid, WindowSwitch, type LookKind, type WindowMeant } from '../shared/behaviors/real-looking';
import { SightHost } from '../electron/stage/real-looking';
import { lookMood } from '../src/unbound/her/real-looking';
import { moodLooksAway, realLookMay, stolenLookHeld } from '../shared/stage';
import type { WindowPlacesReading } from '../shared/senses/window-places';
import { herView, type Her } from './helpers/mood-body-view';
import { apart, lookRun, seeded } from './helpers/real-looking-run';

const SCREEN = { x: 0, y: 0, width: 1920, height: 1080 }, SECOND = { x: 1920, y: 0, width: 1280, height: 720 };
const win = (id: number, x: number, y: number, width: number, height: number) => ({ id, rect: { x, y, width, height } });
const LEFT = win(1, 40, 100, 700, 800), RIGHT = win(2, 1180, 100, 700, 800);
const two = (front: WindowPlacesReading['front'] = 2): WindowPlacesReading => ({ front, windows: front === 1 ? [LEFT, RIGHT] : [RIGHT, LEFT] });

test('which window a line means, and what is no window at all', () => {
  const user: [string, WindowMeant | null][] = [['你看左边那个窗口', 'left'], ['左边那个', 'left'], ['右边那个是什么', 'right'], ['我左边那个窗口', 'left'], ['你左边那个窗口', 'right'], ['上面那个窗口', 'up'],
    ['那个窗口好吵', 'front'], ['你前面那个', 'front'], ['你前面那个窗口挡住你了', 'front'], ['后面那个窗口', 'behind'], ['另一个窗口', 'other'], ['the window on the left', 'left'], ['the window on your left', 'right'], ['look at that window', 'front'], ['the other window please', 'other'],
    ['左边那个人是谁', null], ['别看那个窗口', null], ['窗外下雨了', null], ['那扇窗外面', null], ['银行那个窗口排队', null], ['我把窗口关了', null], ['下一个窗口', null], ['上个窗口', null], ['往左边看', null], ['a car window', null], ["don't look at that window", null], ['', null]];
  for (const [line, meant] of user) assert.equal(windowSaid(line), meant, line);
  assert.equal(windowSaid('我左边那个窗口好亮', 'her'), 'right', 'her left is the screen\'s right'); assert.equal(windowSaid('你左边那个窗口', 'her'), 'left'); assert.equal(windowSaid(`嗯。${'x'.repeat(300)}那个窗口`), null); assert.equal(windowSaid(7), null);
});

test('which of them it is; when it is not clear, none', () => {
  const pick = (m: WindowMeant, r: WindowPlacesReading, was: number | null = null) => meantWindow(m, r, [SCREEN, SECOND], was);
  assert.deepEqual((['left', 'right', 'front', 'other', 'behind', 'up'] as const).map(m => pick(m, two())), [1, 2, 2, 1, 1, null]);
  assert.equal(pick('front', two('ours'), 1), 1, 'you type to her: the one you were in'); assert.equal(pick('front', { front: null, windows: [] }), null);
  assert.equal(pick('left', { front: 1, windows: [LEFT] }), 1); assert.equal(pick('left', { front: 2, windows: [RIGHT] }), null, 'the only one is on the right');
  assert.equal(pick('left', { front: 1, windows: [win(1, 40, 100, 700, 800), win(3, 90, 500, 700, 500)] }), null, 'two of them on the left');
  assert.equal(pick('other', { front: 1, windows: [LEFT, RIGHT, win(3, 800, 0, 300, 90)] }), null, 'three: which other one?');
  assert.equal(pick('right', { front: 1, windows: [LEFT, RIGHT, win(3, 2000, 50, 900, 600)] }), 3, 'on the second screen');
});

test('the spot she looks at is really to be seen: not under another window, not off the screens', () => {
  assert.deepEqual(seenSpot(1, two(), [SCREEN]), { x: 390, y: 500 });
  const half = seenSpot(1, { front: 9, windows: [win(9, 0, 0, 420, 1080), LEFT] }, [SCREEN])!; assert.ok(half.x > 420 && half.x < 740, JSON.stringify(half));
  assert.equal(seenSpot(1, { front: 9, windows: [win(9, 0, 0, 720, 1080), LEFT] }, [SCREEN]), null, 'all but a strip is covered'); assert.equal(seenSpot(1, { front: 1, windows: [win(1, -5000, 0, 600, 600)] }, [SCREEN]), null); assert.equal(seenSpot(8, two(), [SCREEN]), null);
  assert.equal(meantWindow('front', { front: 9, windows: [win(9, 0, 0, 1920, 1080), LEFT] }, [SCREEN]), 9); assert.equal(meantWindow('left', { front: 9, windows: [win(9, 0, 0, 1920, 1080), LEFT] }, [SCREEN]), null, 'the left one is under it');
  assert.ok(fillsScreen(win(9, 0, 0, 1920, 1080).rect, [SCREEN, SECOND])); assert.ok(!fillsScreen(win(9, 0, 0, 1920, 1040).rect, [SCREEN]), 'a full window leaves the taskbar');
});

test('you went over to another window: told once you stay, never for the first reading, for this app, or for passing by', () => {
  const s = new WindowSwitch(), run = (t: number, r: WindowPlacesReading | null) => s.frame(t, r, 1.2);
  assert.equal(run(0, two(2)), null); assert.equal(run(9, two(2)), null); assert.equal(run(10, two(1)), null); assert.equal(run(11, two(2)), null); assert.equal(run(12, two(1)), null); assert.equal(run(13.3, two(1)), 1); assert.equal(run(14, two(1)), null);
  assert.equal(run(15, two('ours')), null); assert.equal(run(30, two(1)), null); assert.equal(run(40, two(1)), null, 'back from her to where you were'); assert.equal(s.was, 1);
  assert.equal(run(41, null), null); assert.equal(s.was, null, 'nothing known: nothing kept'); assert.equal(run(42, two(2)), null); assert.equal(run(50, two(2)), null);
});

function hostRig(on = true) {
  const w = { now: 0, on, windows: null as WindowPlacesReading | null, asked: 0, her: { x: 900, y: 600, width: 300, height: 400 } };
  const host = new SightHost({ now: () => w.now, followsMouse: () => false, cursor: () => ({ x: 0, y: 0 }), ownWindows: () => [], display: () => SCREEN, screens: () => [SCREEN], otherWindows: () => { w.asked++; return w.windows; } }, () => w.on);
  return { w, host, read: () => host.read(w.her)!.sights, wait: (s: number) => { for (let k = 0; k < s * 10; k++) { w.now += 100; host.read(w.her); } } };
}

test('the host: the window you mean is followed while it moves, and dropped when it closes, is covered, or a few seconds are over', () => {
  const { w, host, read, wait } = hostRig(); w.windows = two(); read(); host.heard('你看左边那个窗口');
  const at = read(); assert.equal(at.length, 1); assert.equal(at[0]!.kind, 'said'); assert.ok(at[0]!.x < -3, JSON.stringify(at));
  w.windows = { front: 2, windows: [RIGHT, win(1, 240, 100, 700, 800)] }; assert.ok(read()[0]!.x > at[0]!.x, 'it moved');
  w.windows = { front: 2, windows: [RIGHT] }; assert.deepEqual(read(), [], 'closed'); w.windows = two(); assert.deepEqual(read(), [], 'and not looked for again');
  host.spoke('你右边那个窗口是新的？'); assert.ok(read()[0]!.x > 3); wait(REAL_LOOKING.said.keepS + 0.2); assert.deepEqual(read(), []);
  w.windows = two(1); wait(2); const went = read(); assert.equal(went[0]?.kind, 'switched'); assert.ok(went[0]!.x < -3); wait(6); assert.deepEqual(read(), [], 'news only for a moment');
  w.windows = { front: 9, windows: [win(9, 0, 0, 1920, 1080)] }; wait(2); assert.deepEqual(read(), [], 'a film over the whole screen');
});

test('the switch off or nothing known: no sight and nothing kept; a place you name works as before; her own feature off: the windows are not even asked for', () => {
  const { w, host, read } = hostRig(); host.heard('左边那个窗口'); assert.deepEqual(read(), []); w.windows = two(); assert.deepEqual(read(), [], 'said while it was off: never taken');
  host.heard('左边那个窗口'); assert.equal(read().length, 1); w.windows = null; assert.deepEqual(read(), []); w.windows = two(); assert.deepEqual(read(), [], 'forgotten with the reading');
  host.heard('你看左下角'); assert.equal(read()[0]!.kind, 'said'); host.heard('那边的窗帘'); host.forget(); assert.deepEqual(read(), []);
  const off = hostRig(false); off.w.windows = two(); off.host.heard('左边那个窗口'); off.host.spoke('左边那个窗口'); assert.equal(off.host.read(off.w.her), null); assert.equal(off.w.asked, 0);
});

/** An hour in which you go to another window every 40 s: how often she looks over, how long, how late. */
function hourOfSwitching(her?: Her, talk = false) {
  const look = new RealLook(seeded(5)), temper = lookTemper(null, lookMood(herView(her))), late: number[] = [], events: string[] = []; let looks = 0, seconds = 0, was: LookKind | null = null, asked = 0;
  for (let k = 0; k < 72_000; k++) {
    const t = k * 0.05, n = Math.floor(t / 40), since = t - n * 40; if (!since) asked = t;
    const { kind } = look.frame({ dt: 0.05, may: talk ? 'said' : 'all', seen: n && since < 4 ? [{ id: `switched:${n}`, kind: 'switched' as const, at: { x: -4, y: 0.3 } }] : [], pointer: null, youKnown: true, onHer: false, temper });
    if (kind === 'switched') { seconds += 0.05; if (was !== 'switched') { looks++; late.push(t - asked); } } was = kind; events.push(...look.takeEvents());
  }
  return { looks, each: seconds / Math.max(1, looks), late: late.reduce((a, b) => a + b, 0) / Math.max(1, late.length), events };
}

test('going back and forth: she looks over now and then, half a beat late, never each time; while you two talk, not at all', () => {
  const usual = hourOfSwitching(); assert.ok(usual.looks > 8 && usual.looks < 40, `${usual.looks} of 89`); assert.ok(usual.late > 0.5 && usual.late < 1.4, `${usual.late}`); assert.ok(usual.each > 0.9 && usual.each < 2.3);
  assert.equal(hourOfSwitching(undefined, true).looks, 0);
});

test('her mood: a curious one looks oftener, a tired or a hurt one less; what she saw of your windows is not told back (tests/window-places-review.test.ts says why)', () => {
  const usual = hourOfSwitching(), same = hourOfSwitching({ baseline: { D: 70, O: 30, C: 65 } }); assert.deepEqual(same, usual, 'at her own baseline, whoever she is: the usual looker');
  const keen = hourOfSwitching({ values: { D: 85, O: 50, E: 50, N: 50, C: 50 }, B: 80 }), tired = hourOfSwitching({ A: 0.8 }), low = hourOfSwitching({ values: { D: 20, O: 50, E: 50, N: 50, C: 85 } });
  assert.ok(keen.looks > usual.looks, `keen ${keen.looks} usual ${usual.looks}`); assert.ok(tired.looks < usual.looks, `tired ${tired.looks}`); assert.ok(low.looks < usual.looks || low.each < usual.each, `low ${low.looks} ${low.each}`);
  assert.ok(usual.looks > 0 && !usual.events.includes('noticed'), 'your windows leave no trace in her mood or its record');
});

for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}: "左边那个窗口": her look lands on that window, then comes back to you; nothing jumps at 30 or 60 frames a second`, async () => {
  const { w, host, read } = hostRig(); w.windows = two(); read(); host.heard('你看左边那个窗口'); const spot = read()[0]!;
  for (const fps of [30, 60]) {
    const r = await lookRun(model, fps, { seconds: 7, sights: t => ({ pointer: { x: 0.9, y: -0.8 }, sights: t >= 1 ? [{ id: 'said:1', kind: 'said', x: spot.x, y: spot.y }] : [] }) });
    const there = r.shots.filter(s => s.kind === 'said').at(-1)!, end = r.shots.at(-1)!, way = Math.atan2((spot.y - 0.7) * 560, spot.x * 400);
    assert.ok(there.eyes.yaw < 0 && there.head.yaw < -0.3 && apart(there.seen, way) < 12, `${fps}: ${JSON.stringify(there)}`); assert.equal(end.kind, null); assert.ok(Math.abs(end.body) < 0.011);
    assert.ok(r.jerk * (fps / 60) ** 2 < 0.2 && r.step * fps / 60 < 2.4, `${fps}: jerk ${r.jerk.toFixed(3)} step ${r.step.toFixed(2)}`);
  }
});

test('beside her other habits (shared/stage/who-first.ts): in an agreed quiet she goes only to the window you name, and while she looks at one no stolen look and no far look of her mood come in', () => {
  const looks = (kind: 'said' | 'switched', quiet: boolean) => {
    let n = 0;
    for (let s = 1; s <= 40; s++) {
      const look = new RealLook(seeded(s * 31)); let seen = false;
      for (let k = 0; k < 200; k++) if (look.frame({ dt: 0.05, may: realLookMay('all', quiet), seen: k > 40 ? [{ id: 'theirs:1', kind, at: { x: -3, y: 0 } }] : [], pointer: null, youKnown: true, onHer: false, temper: lookTemper(null, null) }).kind === kind) seen = true;
      if (seen) n++;
    }
    return n;
  };
  assert.equal(looks('said', true), 40); assert.equal(looks('switched', true), 0); assert.ok(looks('switched', false) > 5);
  assert.equal(stolenLookHeld(false, 'switched'), true); assert.equal(moodLooksAway(false, { lookingAt: 'switched' }), false);
});
