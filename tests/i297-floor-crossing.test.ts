// I-297, 2026-12-21 (the user's report: she vanishes when dragged to the second screen), the page's half and both halves together: her real body on
// the two real screens, frame by frame. The rule: whenever any of her shows she is whole, on one screen; what cannot finish leaves her there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookOfPlacement } from '../shared/unbound/screen-terms';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { CROSSING, FloorCrossing, type CrossingPorts } from '../src/unbound/floor-crossing';
import type { PoseTargets } from '../src/unbound/motion/generator';
import { LifePlayer } from '../src/unbound/life/player';
import { inWindow, runArrival } from './helpers/unbound-arrival';
import { geneFigure } from './helpers/unbound-gene';
import { NOTEBOOK, PORTRAIT, flush, twoScreens } from './helpers/two-screens';
import { crossingPage, type SeenFrame } from './helpers/two-screens-page';

const DEG = 180 / Math.PI;
/** Every frame in which any of her shows: all of her inside, on one of the two screens. */
function assertWhole(frames: SeenFrame[], label: string): void {
  for (const f of frames) if (f.presence > 0) {
    assert.ok(f.screenX === NOTEBOOK.workArea.x || f.screenX === PORTRAIT.workArea.x);
    assert.ok(f.insideX > 0, `${label}: cut by ${(-f.insideX).toFixed(0)} px at ${f.t.toFixed(0)} ms (presence ${f.presence.toFixed(2)})`);
    assert.ok(f.insideTop > 0 && f.feetFromBottom > 0, `${label}: her head or feet are outside`);
  }
}

for (const fps of [60, 30]) test(`pushed over the left edge at ${fps} fps and back: whole whenever she shows, never walking in from outside, the same pose across`, async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  w.host.arrived({ xM: -0.9, depthM: 9 });
  const { figure, fixture } = await geneFigure({ xM: -0.9, depthM: 9 }); t.after(() => { figure.dispose(); fixture.close(); });
  // The end of a pull is said in a microtask after the hand lets go, in the metres she stood in then: here at the very last moment, after the host moved her.
  const letGo = () => { const at = figure.rootM; void Promise.resolve().then(async () => {
    await w.call(UNBOUND_REQUESTS.pull, win, { phase: 'start' });
    await w.call(UNBOUND_REQUESTS.pull, win, { phase: 'report', report: { part: 'torso', side: 0, strength: 0.4, ms: 900, steps: 3, ended: 'released' }, place: { xM: at.x, depthM: -at.z }, stick: true });
  }); };
  const page = crossingPage(w, win, figure, fps, { letGo });
  await page.run(1);
  const shown = page.frames.length;
  void page.crossing.push(-1);
  await page.run(2);
  assert.deepEqual(win.at, PORTRAIT.workArea);
  const after = page.frames.slice(shown);
  assertWhole(after, 'over');
  const unseen = after.filter(f => f.presence === 0).length / fps * 1000, first = after.findIndex(f => f.presence > 0 && f.screenX === PORTRAIT.workArea.x), arrived = after[first]!;
  assert.ok(unseen < 200, `unseen for ${unseen.toFixed(0)} ms`);
  assert.ok(Math.hypot(after.at(-1)!.root.x - arrived.root.x, after.at(-1)!.root.z - arrived.root.z) < 0.02, 'she stands there: no walk in');
  let turn = 0; const moved = page.frames.findIndex(f => f.screenX === PORTRAIT.workArea.x);
  assert.equal(page.frames[moved - 1]!.presence, 0, 'the window moves only once nothing of her shows');
  page.frames[moved]!.turns.forEach((q, b) => { turn = Math.max(turn, 2 * Math.acos(Math.min(1, Math.abs(q.dot(page.frames[moved - 1]!.turns[b]!)))) * DEG); });
  assert.ok(turn < 1, `the same pose on the other screen (then she turns to you with an ordinary step): ${turn.toFixed(2)} degrees`);
  const look = lookOfPlacement(page.world, figure.heightM, figure.placement)!;
  assert.ok(look.across > 0.5, 'in at the side she came from');
  t.diagnostic(`${fps} fps: unseen ${unseen.toFixed(0)} ms, least room ${Math.min(...after.filter(f => f.presence > 0).map(f => f.insideX)).toFixed(0)} px, largest joint turn at the change ${turn.toFixed(2)} degrees`);
  // And back.
  const back = page.frames.length, real = Date.now, later = Date.now() + 5_000; Date.now = () => later;
  try { void page.crossing.push(1); await page.run(1.5); } finally { Date.now = real; }
  assert.deepEqual(win.at, NOTEBOOK.workArea);
  assertWhole(page.frames.slice(back), 'back');
});

test('there is no screen beyond, or the window will not go: she shows where she stood, and nothing of her moved', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  w.host.arrived({ xM: -0.6, depthM: 9 });
  const { figure, fixture } = await geneFigure({ xM: -0.6, depthM: 9 }); t.after(() => { figure.dispose(); fixture.close(); });
  const page = crossingPage(w, win, figure, 60);
  await page.run(0.5);
  void page.crossing.push(1); await page.run(0.5);
  assert.ok(page.frames.every(f => f.presence === 1), 'no screen on the right: not a flicker');
  win.stuck = true;
  const from = figure.rootM;
  void page.crossing.push(-1); await page.run(1);
  assertWhole(page.frames, 'stuck');
  assert.equal(page.frames.at(-1)!.presence, 1);
  assert.equal(page.frames.at(-1)!.screenX, NOTEBOOK.workArea.x);
  assert.ok(Math.hypot(figure.rootM.x - from.x, figure.rootM.z - from.z) < 0.01);
});

test('the screen goes away while she walks on it: her walk goes on to the same spot as you see it, whole all the way', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, -1); await w.call(UNBOUND_REQUESTS.floor, win, 1);
  w.host.arrived({ xM: 0.5, depthM: 8 });
  const start = w.scene(win).world.placement;
  const { figure, fixture } = await geneFigure(start); t.after(() => { figure.dispose(); fixture.close(); });
  const reports: unknown[] = [], life = new LifePlayer(['place'], report => { reports.push(report); });
  let world: ReturnType<typeof crossingPage>['world'];
  const page = crossingPage(w, win, figure, 60, { parts: [life], busy: () => life.walking, beforeFrame: dt => life.frame(dt, { lens: { camera: { x: 0, y: 1.4, z: 0.55 } } } as never,
    { get sense() { return figure.sense; }, setPoseTargets: (targets: PoseTargets) => figure.setPoseTargets(targets) } as never, { walking: figure.walking, moving: figure.moving, heightM: figure.heightM, placement: figure.placement }, false) });
  await page.run(0.5);
  world = page.world;
  const goal = { xM: -0.6, depthM: start.depthM };
  life.command({ type: 'start', id: 'w1', trial: false, plan: { action: 'place', level: 'place', keys: [{ t: 0 }], walk: { ...goal, speedMps: 0.5 }, amplitude: 1, easeS: 1, waitQuickS: 0 } });
  assert.equal(life.walking, true, 'the walk was taken');
  await page.run(0.7);
  const goalLook = lookOfPlacement(world, figure.heightM, goal)!, seenAt = lookOfPlacement(world, figure.heightM, figure.placement)!;
  w.setDisplays([NOTEBOOK]); w.host.displayChanged();
  await page.run(0.1);
  assert.equal(life.walking, true, 'she is still walking');
  const there = lookOfPlacement(page.world, figure.heightM, figure.placement)!;
  assert.ok(Math.abs(there.across - seenAt.across) < 0.04 && Math.abs(there.size - seenAt.size) < 0.02, `where she was as you see it: ${JSON.stringify([seenAt, there])}`);
  await page.run(8);
  assertWhole(page.frames, 'walking');
  const end = lookOfPlacement(page.world, figure.heightM, figure.placement)!;
  assert.ok(Math.abs(end.across - goalLook.across) < 0.03 && Math.abs(end.size - goalLook.size) < 0.02, `${JSON.stringify([goalLook, end])}`);
});

for (const [phase, afterS] of [['walk', 0.3], ['lean', 0.4], ['hold', 0.5]] as const) test(`her screen goes away in a kiss (${phase}): the kiss goes on, and her face is in the other screen's window`, async t => {
  const reports: { phase?: string; cancelled?: string }[] = [];
  let changedAt = -1, last = 0;
  const run = await runArrival('Gene', 60, 'kiss', { measureNear: false, reports, crossing: { phase, afterS, to: PORTRAIT }, home: { xM: 0.4, depthM: 4 },
    inspect: frame => { const width = frame.view.right - frame.view.left; if (last && Math.abs(width - last) > 0.05 && changedAt < 0) changedAt = frame.t; last = width; } });
  assert.ok(changedAt > 0, 'her screen changed in it');
  assert.deepEqual(reports.filter(r => r.cancelled), [], 'never cut short');
  const hold = run.frames.filter(f => f.phase === 'hold' && f.t > changedAt + 0.8);
  assert.ok(hold.length > 10, `she holds the kiss on the other screen: ${hold.length} frames`);
  for (const f of hold) for (const p of [f.eyes.left!, f.eyes.right!, f.mouth!]) { const at = inWindow(f.view, p); assert.ok(at.depth > 0 && Math.abs(at.u) <= 1.02 && Math.abs(at.v) <= 1.02, `${f.t.toFixed(2)} s: ${JSON.stringify(at)}`); }
  const end = run.frames.at(-1)!;
  assert.ok(inWindow(end.view, { ...end.root, y: 1 }).u < 1, 'and she goes back to her place on this screen');
  t.diagnostic(`${phase}: ${hold.length} held frames after the change, ${run.frames.length} frames in all`);
});

function plain(over: Partial<CrossingPorts> = {}) {
  const log: string[] = [], timers: (() => void)[] = [];
  let clock = 0, unseen = false;
  const crossing = new FloorCrossing({ edge: async (side, ask) => { log.push(`${ask ? 'ask' : 'go'} ${side}`); return true; }, stands: floor => { log.push(`stands ${floor}`); },
    fade: to => { log.push(`fade ${to}`); unseen = to === 0; }, cut: () => { log.push('cut'); }, unseen: () => unseen, loading: () => false, size: () => ({ width: 720, height: 1233 }),
    figure: () => ({ rootM: { x: 0, z: -6 }, changeFloor: () => { log.push('her'); } }), busy: () => false, letGo: () => { log.push('let go'); }, parts: [{ changeFloor: () => { log.push('part'); } }],
    clock: () => clock, later: run => { timers.push(run); }, ...over });
  return { crossing, log, tick: (ms: number) => { clock += ms; }, timers: () => { for (const run of timers.splice(0)) run(); } };
}

test('the order: asked, unseen, only then moved; the hand lets go in the old metres; the host is told last', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter(), first = w.scene(win).world;
  const p = plain();
  void p.crossing.push(-1); await flush();
  assert.deepEqual(p.log, ['ask -1', 'fade 0', 'go -1']);
  await w.call(UNBOUND_REQUESTS.edge, win, -1);
  assert.equal(p.crossing.arrive(first, w.scene(win)), true);
  assert.deepEqual(p.log.slice(3), ['let go', 'cut', 'part', 'her'], 'not told yet');
  p.timers();
  assert.equal(p.log.at(-1), 'stands 1');
  assert.equal(p.crossing.arrive(w.scene(win).world, w.scene(win)), false, 'the same floor again is nothing new');
});

test('the host said she goes but no scene comes: she shows again', async () => {
  const p = plain();
  void p.crossing.push(-1); await flush();
  p.timers();
  assert.equal(p.log.at(-1), 'fade 1');
  assert.equal(p.crossing.active, false);
});

test('the window keeps the wrong size: she waits for it, but not for ever', async t => {
  const w = twoScreens(); t.after(() => w.host.quit());
  const win = await w.enter(), first = w.scene(win).world;
  await w.call(UNBOUND_REQUESTS.edge, win, -1);
  const p = plain({ size: () => ({ width: 1536, height: 912 }) });
  p.crossing.arrive(first, w.scene(win));
  assert.equal(p.crossing.hold(10), true);
  assert.equal(p.crossing.hold(CROSSING.sizeMs + 1), false);
  assert.equal(p.log.at(-1), 'fade 1');
});
