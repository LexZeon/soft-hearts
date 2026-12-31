// 2026-12-25, trial FQ-1 ("三人同框时总有两位叠在一起", 9 rounds of 9): the one asked out last stood straight in front of one already there. The real stage
// (buildUnboundStage, the real hosts) with fake windows; what is measured is the picture (tests/helpers/stage-seen.ts), from the places the pages are sent.
// docs/claude/2026-12-25-stand-side-by-side.md; shared/unbound/company/side-by-side.ts, tidy.ts, electron/unbound/company/standing.ts, ready-answer.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flush, ONE_DISPLAY, stageWorld } from './helpers/stage-world';
import { boxOf, covered, report, type Box, type Person, type World } from './helpers/stage-seen';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import type { DisplayFacts } from '../shared/unbound/world';
import { until } from './helpers/until';
import { takeReady } from '../electron/unbound/ready-answer';
import { reportReady } from '../src/unbound/her-spot';
import type { HerPlace } from '../electron/unbound/her-place';

const WIDE: DisplayFacts = { id: 1, ...ONE_DISPLAY };
const MONITOR: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 2560, height: 1392 }, scaleFactor: 1, internal: false };
const UPRIGHT: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 720, height: 1281 }, workArea: { x: 0, y: 0, width: 720, height: 1233 }, scaleFactor: 3, internal: false };
/** The three in the box, about: height and half her outline (m). */
const SIZES = [[1.58, 0.18], [1.55, 0.215], [1.66, 0.2]] as const;
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const;
const IDS = ['vrm-a', 'pmx-b'] as const;

/** Everybody out: the first one (moved to `mainAt` first, if given), then two more, asked out together or one after the other. */
async function three(display: DisplayFacts, order: readonly number[], together: boolean, mainAt?: { xM: number; depthM: number }): Promise<{ w: World; people: Person[] }> {
  const w = stageWorld({ displays: [display], cursor: () => 1 }), size = (i: number) => SIZES[order[i]!]!;
  const person = (win: Person['win'], i: number): Person => ({ win, heightM: size(i)[0], halfM: size(i)[1] });
  w.host.enter();
  const people = [person(await w.ready(...size(0)), 0)];
  if (mainAt) { w.host.arrived(mainAt); await flush(); }
  if (together) {
    await Promise.all(IDS.map(id => w.host.company.set(id, true))); await flush();
    const wins = w.windows.slice(1);
    assert.equal(wins.length, 2, 'both are coming out at once');
    for (const [i, win] of wins.entries()) {
      const said = { ok: true, modelHeightM: size(i + 1)[0], outlineM: size(i + 1)[1] };
      if (await w.call(UNBOUND_REQUESTS.ready, win, said)) await w.call(UNBOUND_REQUESTS.ready, win, said);
      await flush(); people.push(person(win, i + 1));
    }
  } else for (const [i, id] of IDS.entries()) { people.push(person(await w.bringOut(id, ...size(i + 1)), i + 1)); await report(w, people[0]!); await report(w, people.at(-1)!); }
  assert.equal(w.stage.present, 3);
  return { w, people };
}
async function pairs(w: World, people: readonly Person[]) {
  const boxes: Box[] = []; for (const p of people) boxes.push(await boxOf(w, p));
  return { boxes, list: [[0, 1], [0, 2], [1, 2]].map(([a, b]) => covered(boxes[a!]!, boxes[b!]!)) };
}

const cases: [string, boolean, { xM: number; depthM: number }?][] = [['asked out together', true], ['one after the other', false], ['together, the first one a step back', true, { xM: 0.42, depthM: 3.2 }], ['one after the other, the first one a step back', false, { xM: 0.42, depthM: 3.2 }], ['one after the other, the first one in the middle', false, { xM: 0, depthM: 1.9 }]];
for (const [name, display] of [['a laptop', WIDE], ['a monitor', MONITOR]] as const) for (const [how, together, at] of cases) {
  test(`three on ${name}, ${how}: side by side with air between, every order`, async () => {
    for (const order of ORDERS) {
      const { w, people } = await three(display, order, together, at && (display === MONITOR ? { xM: at.xM * 1.4, depthM: at.depthM } : at));
      const { boxes, list } = await pairs(w, people);
      for (const pair of list) assert.ok(pair.air >= 0.01 * display.bounds.width, `${order.join('')}: ${JSON.stringify(list)} ${JSON.stringify(boxes.map(b => [Math.round(b.left), Math.round(b.right), b.depthM]))}`);
      w.host.exit(); w.host.quit();
    }
  });
}
test('three on an upright screen: no room side by side, but every face shows and all of everybody is on the screen', async () => {
  for (const together of [true, false]) for (const order of ORDERS) {
    const { w, people } = await three(UPRIGHT, order, together), { boxes, list } = await pairs(w, people);
    for (const pair of list) assert.ok(pair.face < 0.03, `${together} ${order.join('')}: ${JSON.stringify(list)}`);
    for (const box of boxes) assert.ok(box.left > -8 && box.right < 728, JSON.stringify(boxes));
    w.host.exit(); w.host.quit();
  }
});

const spotOf = (w: World, key: string) => w.stage.hostOf(key)!;
test('their own walks to the same spot, one after another: they end beside each other, and one who already stands beside it stays', async () => {
  for (const spot of [{ across: 0.76, size: 1.2 }, { across: 0.5, size: 0.9 }, { across: 0.8, size: 1.41 }]) {
    const { w, people } = await three(WIDE, ORDERS[0], true), keys = ['__main', ...IDS];
    for (const [i, key] of [...keys, ...keys].entries()) {
      const at = spotOf(w, key).her.standAt(spot), was = spotOf(w, key).her.placement!;
      if (at) { spotOf(w, key).arrived(at); await flush(); }
      await report(w, people[i % 3]!);
      if (i >= 3) assert.ok(!at || Math.hypot(at.xM - was.xM, at.depthM - was.depthM) < 0.05, `round two: ${key} stands there or beside whoever does, and stays: ${JSON.stringify([was, at])}`);
    }
    const { list } = await pairs(w, people);
    for (const pair of list) assert.ok(pair.face < 0.02 && pair.width < 0.05, `${JSON.stringify(spot)}: ${JSON.stringify(list)}`);
    w.host.exit(); w.host.quit();
  }
});

/** Time passes: everybody reports where she stands every half second; whoever is asked to walk is there two seconds later. */
async function live(w: World, people: readonly Person[], clock: { now: number }, seconds: number): Promise<string[]> {
  const keys = ['__main', ...IDS], walked: string[] = [];
  for (let t = 0; t < seconds * 2; t++) {
    clock.now += 500;
    for (const p of people) await report(w, p);
    for (const [i, key] of keys.entries()) {
      const ask = w.stage.standings.askOf(key);
      if (!ask) continue;
      clock.now += 2_000; walked.push(key);
      spotOf(w, key).arrived(ask); await flush(); await report(w, people[i]!, { arrived: true });
    }
  }
  return walked;
}
const withClock = async (run: (clock: { now: number }) => Promise<void>) => { const real = Date.now, clock = { now: real() }; Date.now = () => clock.now; try { await run(clock); } finally { Date.now = real; } };

test('one ended up right in front of another: she walks aside once, and ten minutes later nobody has moved again', () => withClock(async clock => {
  for (const [display, room] of [[WIDE, true], [MONITOR, true], [UPRIGHT, false]] as const) for (const order of ORDERS) {
    const { w, people } = await three(display, order, false);
    const main = (await w.call(UNBOUND_REQUESTS.getScene, people[0]!.win) as { world: { placement: { xM: number; depthM: number } } }).world.placement;
    spotOf(w, 'vrm-a').arrived({ xM: main.xM * 0.8, depthM: main.depthM * 0.72 }); await flush(); // a walk of hers ended before the first one
    assert.ok((await pairs(w, people)).list[0]!.width > 0.5, 'she hides her');
    const walked = await live(w, people, clock, 40), rest = await live(w, people, clock, 600), { list } = await pairs(w, people);
    assert.ok(walked.length >= 1 && walked.length <= 2, `${order.join('')}: ${walked.join()}`);
    assert.deepEqual(rest, [], `${order.join('')}: nobody shuffles on`);
    assert.ok(!room || !walked.includes('__main'), 'the first one stands her ground');
    for (const pair of list) assert.ok(pair.face < 0.03 && (!room || pair.width < 0.05), `${order.join('')}: ${JSON.stringify(list)}`);
    w.host.exit(); w.host.quit();
  }
}));
test('you pull one in front of another: that is where you want her, nobody is moved; one who is busy is waited for', () => withClock(async clock => {
  const { w, people } = await three(WIDE, ORDERS[0], false);
  const main = (await w.call(UNBOUND_REQUESTS.getScene, people[0]!.win) as { world: { placement: { xM: number; depthM: number } } }).world.placement, before = { xM: main.xM * 0.8, depthM: main.depthM * 0.72 };
  await w.call(UNBOUND_REQUESTS.pull, people[1]!.win, { phase: 'start' });
  await w.call(UNBOUND_REQUESTS.pull, people[1]!.win, { phase: 'report', report: { part: 'torso', side: 0, strength: 0.4, ms: 900, steps: 3, ended: 'released' }, place: before }); await flush();
  assert.deepEqual(await live(w, people, clock, 60), [], 'your arrangement stays');
  assert.deepEqual((await w.call(UNBOUND_REQUESTS.getScene, people[1]!.win) as { world: { placement: unknown } }).world.placement, before);
  // The same place by a walk of her own: she would go aside, but not while she is busy.
  spotOf(w, 'vrm-a').arrived(before); await flush();
  for (let i = 0; i < 40; i++) { clock.now += 500; for (const p of people) await report(w, p, { free: false }); }
  assert.ok(['__main', ...IDS].every(key => !w.stage.standings.askOf(key)));
  assert.deepEqual(await live(w, people, clock, 60), ['vrm-a'], 'free again: she walks aside');
  // She reads on in front of her: after a while the other one is the one who walks.
  spotOf(w, 'vrm-a').arrived(before); await flush();
  for (let i = 0; i < 80 && !w.stage.standings.askOf('__main'); i++) { clock.now += 500; for (const [k, p] of people.entries()) await report(w, p, { free: k !== 1 }); }
  assert.ok(w.stage.standings.askOf('__main') && !w.stage.standings.askOf('vrm-a'));
  w.host.exit(); w.host.quit();
}));

test('an ask to walk aside that was still waiting when you went back to the small window is not for the next visit', () => withClock(async clock => {
  const { w, people } = await three(WIDE, ORDERS[0], false);
  const main = (await w.call(UNBOUND_REQUESTS.getScene, people[0]!.win) as { world: { placement: { xM: number; depthM: number } } }).world.placement;
  const theirs = w.stage.hostOf('vrm-a')!.her; theirs.byUser = true; theirs.stood = 0; // the other one stays: the first one is the one asked
  spotOf(w, 'vrm-a').arrived({ xM: main.xM * 0.8, depthM: main.depthM * 0.72 }); await flush(); theirs.byUser = true; theirs.stood = 0;
  const asked = () => ['__main', ...IDS].filter(key => w.stage.standings.askOf(key));
  for (let i = 0; i < 80 && !asked().length; i++) { clock.now += 500; for (const p of people) await report(w, p); }
  assert.deepEqual(asked(), ['__main'], 'the first one is asked aside');
  w.host.exit(); await flush();
  assert.deepEqual(asked(), [], 'nothing is left over for the next one out');
  w.host.quit();
}));

test('her real measures move her: her page is told where she stands before she is shown, and the host waits for it (a page that never answers holds nothing up)', async () => {
  const report = (halfM: number) => ({ ok: true, modelHeightM: 1.6, outlineM: halfM }) as const;
  const her = (moved: { xM: number; depthM: number } | null) => ({ placement: { xM: 1, depthM: 2 }, moved, measured() {}, ready: () => !!moved, changed() {} }) as unknown as HerPlace;
  const placed: unknown[] = [], links = { forget() {}, placed: (at: unknown) => { placed.push(at); } };
  let done = 0; const wait = { resolve: () => { done++; } };
  assert.deepEqual(takeReady(report(0.3), wait, her({ xM: 1, depthM: 2 }), links, 20), { xM: 1, depthM: 2 });
  assert.equal(done, 0, 'not shown yet'); assert.equal(placed.length, 1);
  await until(() => done === 1, 'shown all the same after a while');
  assert.equal(takeReady(report(0.3), wait, her(null), links), undefined); assert.equal(done, 2);
  // And in the page: she stands there, drawn, and says so again.
  const said: unknown[] = [], stood: unknown[] = [];
  await reportReady({ ready: async value => { said.push(value); return said.length === 1 ? { xM: 1, depthM: 2 } : undefined; } }, { changeFloor: (at: unknown) => { stood.push(at); }, frame() {} } as never, { modelHeightM: 1.6, halfWidthM: 0.3 });
  assert.equal(said.length, 2); assert.deepEqual(stood, [{ xM: 1, depthM: 2 }]);
});

test('she is told to come near (or go to a side) with others out: she goes to that row, never back away, and there she stays; a walk of her own never takes her off behind everybody', () => withClock(async clock => {
  for (const [display, order] of [[WIDE, ORDERS[0]], [UPRIGHT, ORDERS[0]], [UPRIGHT, ORDERS[3]]] as const) {
    const { w, people } = await three(display, order, true);
    for (const [i, key] of ['__main', ...IDS].entries()) {
      const her = spotOf(w, key).her, here = her.here()!, near = her.nearSize()!;
      for (const spot of [{ across: here.across, size: near }, { across: 0.5, size: near }, { across: 0.2, size: here.size }, { across: here.across, size: here.size * 0.7 }]) {
        const wish = her.toWorld(spot)!, told = her.standAt(spot, true);
        if (told) assert.ok(Math.abs(told.depthM - wish.depthM) < 0.01, `${display.bounds.width} ${key} told ${JSON.stringify(spot)}: ${JSON.stringify([her.placement, wish, told])}`);
        const own = her.standAt(spot);
        if (own) assert.ok(own.depthM <= Math.max(wish.depthM, her.placement!.depthM) * 1.15 + 0.05, `${display.bounds.width} ${key} of her own ${JSON.stringify(spot)}: ${JSON.stringify([her.placement, wish, own])}`);
      }
      if (i !== 1) continue;
      const come = her.standAt({ across: 0.5, size: near }, true)!;
      assert.ok(come, 'she comes');
      spotOf(w, key).arrived(come); await flush(); await report(w, people[i]!);
    }
    assert.deepEqual((await live(w, people, clock, 60)).filter(key => key === 'vrm-a'), [], 'she came because you asked: she is not sent off again');
    w.host.exit(); w.host.quit();
  }
}));
