// I-297, the user's report of 2026-12-21: "she vanishes when dragged to the second screen". The host's half, on exactly the two real screens
// (tests/helpers/two-screens.ts): the page's half is tests/i297-floor-crossing.test.ts. Record: docs/claude/2026-12-21-i297-real-two-screens.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { carryPoint, halfAcross, lookOfPlacement, wholeAcross } from '../shared/unbound/screen-terms';
import { NOTEBOOK, PORTRAIT, flush, twoScreens, type ScreenWindow } from './helpers/two-screens';
import { WINDOW_CHECKS_MS } from '../electron/unbound/her-floor';

const lookOf = (s: UnboundScene, heightM = 1.6) => lookOfPlacement(s.world, heightM, s.world.placement)!;
/** All of her (0.3 m to each side of 1.6 m) is inside the work area. */
const whole = (s: UnboundScene, share = 0.3 / 1.6) => {
  const look = lookOf(s), half = halfAcross(s.world, look.size, share)!;
  return look.across - half >= 0 && look.across + half <= 1;
};
const pullEnd = (xM: number, depthM: number) => ({ phase: 'report', report: { part: 'torso', side: 0, strength: 0.4, ms: 900, steps: 4, ended: 'released' }, place: { xM, depthM }, stick: true });
const stand = (w: ReturnType<typeof twoScreens>, win: ScreenWindow) => w.call(UNBOUND_REQUESTS.floor, win, w.scene(win).world.floor);

test('the end of the pull that pushed her over arrives after the hand-over, in the old screen\'s metres: she stays whole on the new screen', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  const old = lookOf(w.scene(win));
  const edge = { xM: -1.2, depthM: w.scene(win).world.placement.depthM }; // where she stood on the notebook, leaning on its left edge
  await w.call(UNBOUND_REQUESTS.edge, win, -1);
  await w.call(UNBOUND_REQUESTS.pull, win, { phase: 'start' }); // (a pull the host took)
  await w.call(UNBOUND_REQUESTS.pull, win, pullEnd(edge.xM, edge.depthM)); await flush();
  const s = w.scene(win);
  assert.deepEqual(win.at, PORTRAIT.workArea);
  assert.ok(whole(s), `whole on the portrait screen: ${JSON.stringify(lookOf(s))}`);
  assert.ok(Math.abs(lookOf(s).size - old.size) < 0.02);
  // Once the page stands there, its places count again.
  await stand(w, win);
  const walk = { xM: s.world.placement.xM - 0.05, depthM: s.world.placement.depthM };
  await w.call(UNBOUND_REQUESTS.pull, win, { phase: 'start' });
  await w.call(UNBOUND_REQUESTS.pull, win, pullEnd(walk.xM, walk.depthM)); await flush();
  assert.ok(Math.abs(w.scene(win).world.placement.xM - walk.xM) < 1e-6);
});

test('over and back, at sizes from far to close: whole on the screen she is on each time, the same share of its height', async t => {
  for (const depth of [12, 6, 3.5]) {
    const w = twoScreens(); t.after(() => w.host.quit());
    const win = await w.enter();
    w.host.arrived({ xM: -0.3, depthM: depth });
    const start = lookOf(w.scene(win));
    let clock = Date.now(); const real = Date.now; Date.now = () => clock;
    try {
      for (const [side, screen] of [[-1, PORTRAIT], [1, NOTEBOOK], [-1, PORTRAIT]] as const) {
        clock += 2_000;
        assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, side, true), true);
        assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, side), true);
        const s = w.scene(win), look = lookOf(s), half = halfAcross(s.world, look.size, 0.3 / 1.6)!;
        assert.deepEqual(win.at, screen.workArea);
        assert.ok(half >= 0.48 ? Math.abs(look.across - 0.5) < 0.02 : whole(s), `depth ${depth}, side ${side}: ${JSON.stringify(look)} ±${half}`);
        assert.ok(Math.abs(look.size - start.size) < 0.02, `${start.size} -> ${look.size}`);
        await stand(w, win);
      }
    } finally { Date.now = real; }
  }
});

test('asking whether there is a screen beyond changes nothing', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter(), before = w.scene(win);
  assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, -1, true), true);
  assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, 1, true), false, 'nothing to the right');
  assert.deepEqual(w.scene(win), before);
  assert.deepEqual(win.at, NOTEBOOK.workArea);
  assert.equal(before.world.floor, undefined, 'on one screen the scene says nothing new');
});

test('the window will not go there: she stays exactly where she was, on the screen she was on', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter(), before = w.scene(win), smallAt = { ...w.small.bounds };
  win.stuck = true;
  assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, -1), false);
  assert.deepEqual(w.scene(win), before);
  assert.equal(w.host.displayOn, NOTEBOOK.id);
  assert.deepEqual(w.small.bounds, smallAt);
  win.stuck = false;
  w.host.arrived({ xM: 0.1, depthM: 6 }); // and her walks on this screen count as before
  assert.equal(w.scene(win).world.placement.xM, 0.1);
});

test('the second screen is unplugged while she is there, then plugged in again: whole on the notebook, and she stays there', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, -1); await stand(w, win);
  w.setDisplays([NOTEBOOK]); w.host.displayChanged();
  const s = w.scene(win);
  assert.deepEqual(win.at, NOTEBOOK.workArea); assert.ok(whole(s));
  await w.call(UNBOUND_REQUESTS.pull, win, { phase: 'start' });
  await w.call(UNBOUND_REQUESTS.pull, win, pullEnd(-4, 5)); // still in the gone screen's metres
  assert.deepEqual(w.scene(win).world.placement, s.world.placement);
  w.setDisplays([NOTEBOOK, PORTRAIT]); w.host.displayChanged();
  assert.deepEqual(win.at, NOTEBOOK.workArea); assert.ok(whole(w.scene(win)));
});

test('asleep, her screen reads as nothing for a moment: her world is kept, and she is whole when it is back', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, -1); await stand(w, win);
  const before = w.scene(win), nothing = { x: 0, y: 0, width: 0, height: 0 };
  w.setDisplays([NOTEBOOK, { ...PORTRAIT, bounds: nothing, workArea: nothing }]); w.host.displayChanged();
  assert.deepEqual(w.scene(win), before);
  w.setDisplays([NOTEBOOK, PORTRAIT]); w.host.displayChanged();
  assert.deepEqual(w.scene(win).world.placement, before.world.placement);
  assert.deepEqual(win.at, PORTRAIT.workArea);
});

test('Windows moves her window by itself after a change: it is put back where she is', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = twoScreens(); t.after(() => { w.host.quit(); });
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, -1);
  win.at = { x: 200, y: 100, width: 600, height: 700 };
  t.mock.timers.tick(WINDOW_CHECKS_MS[0]!);
  assert.deepEqual(win.at, PORTRAIT.workArea);
});

test('a screen-term place is kept inside, and a wide body on a narrow screen stands in its middle', () => {
  const frame = { screen: { widthM: 0.19, heightM: 0.34 }, display: PORTRAIT.bounds, workArea: PORTRAIT.workArea, viewerDistanceM: 0.55 } as never;
  assert.ok(Math.abs(wholeAcross(frame, { across: 0.92, size: 0.5 }, 0.2) + halfAcross(frame, 0.5, 0.2)! - 0.98) < 1e-9);
  assert.equal(wholeAcross(frame, { across: 0.92, size: 2 }, 0.2), 0.5);
  assert.equal(wholeAcross(frame, { across: 0.4, size: 0.3 }, 0.2), 0.4, 'inside already: not moved');
  const other = { screen: { widthM: 0.3, heightM: 0.19 }, display: NOTEBOOK.bounds, workArea: NOTEBOOK.workArea, viewerDistanceM: 0.55 } as never;
  const at = { x: -0.7, z: -6 }, there = carryPoint(other, frame, at)!, a = lookOfPlacement(other, 1.6, { xM: at.x, depthM: -at.z })!, b = lookOfPlacement(frame, 1.6, { xM: there.x, depthM: -there.z })!;
  assert.ok(Math.abs(a.across - b.across) < 1e-9 && Math.abs(a.size - b.size) < 1e-9, 'the same look on the other screen');
});

test('a hand-over the window could not take does not hold back the next push (2026-12-22)', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  win.stuck = true;
  assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, -1), false);
  win.stuck = false;
  assert.equal(await w.call(UNBOUND_REQUESTS.edge, win, -1), true);
  assert.deepEqual(win.at, PORTRAIT.workArea);
});
