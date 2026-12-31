/**
 * I-308 sample 「面朝着你退去睡」 (docs/claude/2026-12-24-sleepy-way.md): sleepy in full screen with nowhere to lie where she stands, she used to turn
 * her back and walk off. Measured on the page's own frame loop with the bundled models and a made-up VRM, and on the gait alone for other bodies.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { toBed, type ToBed } from './helpers/to-bed-walk';
import { Gait, type GaitBody } from '../src/unbound/gait';
import { BackWay } from '../src/unbound/gait-back';
import { asleepPage } from './helpers/unbound-asleep-page';
import { bedWay, GOING_TO_BED_KNOBS, setGoingToBedOn } from '../shared/behaviors/going-to-bed';

after(() => setGoingToBedOn('way', null));
const HER = GOING_TO_BED_KNOBS.way, BACK = { backM: HER.backM, lastM: HER.lastM, speedMps: HER.speedMps, stepM: HER.stepM };
const seconds = { timeout: 600_000 };

/** What must hold on every way: alternate feet, a whole floor, no jerk beyond what her plain walk has (off, measured beside it). */
function clean(name: string, r: ToBed, fps: number, turning = false): void {
  assert.deepEqual(r.twice, [], `${name}: no foot steps twice (${r.order})`);
  assert.ok(r.sink < (turning ? 8 : 7.5), `${name}: a standing shoe stays on the floor (${r.sink.toFixed(1)} mm)`);
  assert.ok(r.press < 10, `${name}: no leg out of reach (${r.press.toFixed(1)} mm)`);
  // Turning round she leans and sways: a smooth curve is off its straight line four times as far at half the frames.
  const most = fps === 60 ? 3 : turning ? 12 : 6;
  assert.ok(r.headStep < most && r.hipStep < most, `${name}: no jerk (head ${r.headStep.toFixed(1)}, hips ${r.hipStep.toFixed(1)} mm)`);
  assert.ok(r.hardest < 0.95, `${name}: her speed is carried on (${r.hardest.toFixed(2)} m/s2)`);
}

test('on a slow machine too she goes where tonight\'s pose fits, and does not sit down half off the screen first', seconds, async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  try { // From 2.6 m nothing fits where she stands; from 3.4 m the desk does and her side does not; from 3.1 m the desk does, with half of her off the screen.
    for (const [fps, pose, depthM] of [[30, 'side', 2.6], [8, 'side', 3.4], [30, 'desk', 3.1]] as const) {
    const page = await asleepPage('Mumi', 'laptop', { depthM, xM: 0.55, bed: [pose, pose === 'side' ? 'desk' : 'side'] });
    for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
    let f = page.frame('falling-asleep', 1 / fps); let early = 0; for (let i = 0; i < fps * 22; i++) { f = page.frame('falling-asleep', 1 / fps); if (f.depth < (pose === 'side' ? 3.8 : 3.3)) early = Math.max(early, f.progress); }
    const seen = (page.her.sleep.sleep as unknown as { getState(): { bodySeen: number } }).getState().bodySeen; assert.ok(f.choice.endsWith(`:${pose}`) && f.depth > (pose === 'side' ? 3.8 : 3.3) && seen > 0.75, `${pose}, ${fps} fps: ${f.choice} at ${f.depth.toFixed(2)} m, ${(seen * 100).toFixed(0)}% of her seen`);
    assert.ok(early < 0.02, `${pose}, ${fps} fps: she began to sit where she stood (${early.toFixed(2)})`); page.close();
  } } finally { setGoingToBedOn('night', null); }
});

test('switch off: a short way is walked with her back to you (what the sample changes)', seconds, async () => {
  setGoingToBedOn('way', false);
  const r = await toBed('Gene', 'laptop', 2.1, 30);
  assert.ok(r.farthest > 170 && r.backS > 3.5, `${r.farthest.toFixed(0)} deg, ${r.backS.toFixed(1)} s`);
});

test('a short way: she backs off facing you all along, on every bundled model, 60 and 30 fps', seconds, async () => {
  setGoingToBedOn('way', true);
  for (const [model, fps] of [['Gene', 60], ['Gene', 30], ['Mumi', 60], ['One', 30], ['VRM', 60]] as const) {
    const r = await toBed(model, 'laptop', 2.1, fps), name = `${model} ${fps} fps`;
    assert.ok(r.farthest < 32 && r.atStop < 6 && r.backS === 0, `${name}: turned a little aside as she steps, never away from you, and square to you as she stops (${r.farthest.toFixed(1)}, ${r.atStop.toFixed(1)} deg)`);
    assert.ok(r.slip < 16, `${name}: a standing foot does not slide (${r.slip.toFixed(1)} mm)`);
    assert.ok(r.topSpeed < 0.5 && r.depth > 3.2, `${name}: slowly, and she gets there (${r.topSpeed.toFixed(2)} m/s, ${r.depth.toFixed(2)} m)`);
    clean(name, r, fps);
  }
});

test('a long way on a distant night: she walks, and turns round to you over the last steps, not on the spot', seconds, async () => {
  setGoingToBedOn('way', true);
  for (const [model, fps] of [['Gene', 60], ['Gene', 30], ['Mumi', 30], ['One', 60], ['VRM', 30]] as const) {
    const r = await toBed(model, 'laptop', 0.6, fps, 24, { D: 50, O: 12, E: 50, N: 50, C: 50 }), name = `${model} ${fps} fps`;
    assert.ok(r.farthest > 150 && r.topSpeed > 0.35, `${name}: she walks first, sleepily (${r.farthest.toFixed(0)} deg, ${r.topSpeed.toFixed(2)} m/s)`);
    assert.ok(r.atStop < 15, `${name}: facing you as she stops (${r.atStop.toFixed(0)} deg)`);
    clean(name, r, fps, true);
  }
});

test('called awake halfway: she comes back to you without turning round, her feet taking turns', seconds, async () => {
  setGoingToBedOn('way', true);
  const page = await asleepPage('Gene', 'laptop', { depthM: 2.1 });
  try {
    let far = 0, deepest = 0, order = '';
    const flying = [false, false], steps = () => (page.figure as unknown as { gait: Gait }).gait.footStates.forEach((foot, k) => { if (foot.phase === 'swing' && !flying[k]) order += 'LR'[k]; flying[k] = foot.phase === 'swing'; });
    for (let i = 0; i < 30; i++) page.frame('awake', 1 / 60);
    for (let i = 0; i < 60 * 3; i++) { deepest = Math.max(deepest, page.frame('falling-asleep', 1 / 60).depth); steps(); }
    for (let i = 0; i < 60 * 8; i++) { const f = page.frame('awake', 1 / 60); steps(); far = Math.max(far, Math.abs(page.figure.heading) * 180 / Math.PI); if (i === 60 * 8 - 1) assert.ok(Math.abs(f.depth - 2.1) < 0.05, `home again (${f.depth.toFixed(2)} m)`); }
    assert.ok(order.length > 3 && !/LL|RR/.test(order), `one foot, then the other (${order})`); // called in her first second or so, the same foot may lead back, as on any walk turned round
    assert.ok(deepest > 2.6 && far < 32, `she was on her way (${deepest.toFixed(2)} m) and kept her face to you (${far.toFixed(0)} deg)`);
  } finally { page.close(); }
});

const body = (k: number, wide = 1): GaitBody => ({ home: [{ x: 0.07 * k * wide, z: 0 }, { x: -0.07 * k * wide, z: 0 }], ankleHeight: 0.1 * k, legLength: 0.75 * k, hipHeight: 0.85 * k,
  foot: { heel: 0.04 * k, toe: 0.12 * k, halfWidth: 0.035 * k }, toe: { forward: 0.12 * k, drop: 0.1 * k } });
/** One way straight back on the gait alone: feet in order, planted feet where they were put, facing at the end. */
function goBack(k: number, way: number, fps: number, wide = 1, xM = 0) {
  const g = new Gait(body(k, wide), { x: xM, z: 0, heading: 0 }); g.setFacingPoint({ x: xM, z: 3 }); g.setBackWalk(BACK);
  for (let i = 0; i < fps; i++) g.step(1 / fps);
  g.setGoal(xM, -way);
  let order = '', far = 0, slid = 0; const air = [false, false], was: ({ x: number; z: number } | null)[] = [null, null];
  for (let i = 0; i < fps * 20; i++) {
    g.step(1 / fps);
    far = Math.max(far, Math.abs(g.rootState.heading));
    g.footStates.forEach((f, n) => { if (f.phase === 'swing' && !air[n]) order += 'LR'[n]; air[n] = f.phase === 'swing'; const flat = f.phase === 'planted' && f.pitch < 1e-6; if (flat && was[n]) slid = Math.max(slid, Math.hypot(f.x - was[n]!.x, f.z - was[n]!.z)); was[n] = flat ? { x: f.x, z: f.z } : null; });
  }
  const r = g.rootState; return { order, far, slid, left: Math.hypot(r.x - xM, r.z + way), turned: Math.abs(Math.atan2(Math.sin(r.heading), Math.cos(r.heading))) };
}

test('any body, short or tall, narrow or wide: feet take turns, stay where they are put, and she ends facing you', () => {
  for (const k of [0.45, 0.8, 1, 1.4]) for (const wide of [0.6, 1.5]) for (const way of [0.7, 1.2, 1.9, 2.6, 4]) for (const fps of [30, 60]) {
    const r = goBack(k, way, fps, wide), name = `size ${k}, stance ${wide}, ${way} m, ${fps} fps`;
    assert.ok(!/LL|RR/.test(r.order), `${name}: ${r.order}`);
    assert.ok(r.slid < 1e-6 && r.left < 0.03 && r.turned < 0.05, `${name}: slid ${r.slid}, left ${r.left.toFixed(3)}, turned ${r.turned.toFixed(2)}`);
    assert.equal(r.far < 0.2, way <= BACK.backM, `${name}: ${(r.far * 57.3).toFixed(0)} deg`);
  }
});

test('nobody asks, or the way is not behind her: the gait is as it was', () => {
  const walk = (ask: boolean, goal: { x: number; z: number }) => { const g = new Gait(body(1), { x: 0, z: 0, heading: 0 }); g.setFacingPoint({ x: 0, z: 9 }); if (ask) g.setBackWalk({ ...BACK, stepM: 0.3 }); g.setGoal(goal.x, goal.z);
    return [...Array(300)].map(() => { g.step(1 / 60); return [g.rootState, g.footStates.map(f => ({ ...f })), g.pelvis]; }); };
  assert.deepEqual(walk(true, { x: 0, z: 3 }), walk(false, { x: 0, z: 3 }), 'toward you');
  const back = new BackWay(); back.set({ backM: NaN, lastM: 1, speedMps: 1, stepM: 1 }); back.step(true, { yaw: Math.PI, distance: 1 }, 0, 0);
  assert.ok(!back.faces && back.speed(0.7) === 0.7 && back.stride(0.3) === 0.3, 'a broken ask is no ask');
});

test('turning round to you on the move her steps are quicker, so her feet come round with her', () => {
  const back = new BackWay(); back.set(BACK); back.step(true, { yaw: Math.PI, distance: 1 }, 0, 0);
  assert.ok(back.faces && back.hurry(1.5) < back.hurry(0) * 0.8, `${back.hurry(1.5)} of ${back.hurry(0)}`);
});

test('sleepy, no step is timed as the last one; wide awake they are even', () => {
  const spread = (uneven: number) => {
    const g = new Gait(body(1), { x: 0, z: 0, heading: 0 }), air = [false, false], at: number[] = []; let s = 7;
    g.setFacingPoint({ x: 0, z: 3 }); g.setBackWalk({ backM: 5, lastM: 1.3, speedMps: 0.32, stepM: 0.2, tired: { uneven, lift: 0.6, kneesM: 0, random: () => (s = (s * 16807) % 2147483647) / 2147483647 } });
    for (let i = 0; i < 60; i++) g.step(1 / 60);
    g.setGoal(0, -3.5);
    for (let i = 0; i < 1500; i++) { g.step(1 / 60); g.footStates.forEach((f, n) => { const up = f.phase === 'swing'; if (up && !air[n]) at.push(i / 60); air[n] = up; }); }
    const gaps = at.slice(2, -2).flatMap((t, i, a) => i ? [t - a[i - 1]] : []), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length) / mean;
  };
  const even = spread(0), sleepy = spread(1); assert.ok(even < 0.04 && sleepy > 0.08, `${even.toFixed(3)}, ${sleepy.toFixed(3)} of a step`);
});

test('by her mood and her character: close or missing you a longer way facing you; hurt she turns away and comes round only at the end', () => {
  const at = (m: object) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.7, B: 0, M: 0, ...m }), usual = bedWay(at({}), null, false);
  assert.deepEqual([usual.backM, usual.lastM, usual.stepM].map(v => +v.toFixed(3)), [HER.backM, HER.lastM, HER.stepM], 'at her usual: the knobs');
  assert.ok(Math.abs(usual.speedMps - HER.speedMps) < 1e-9);
  assert.ok(bedWay(at({ O: 90 }), null, false).backM > usual.backM * 1.2 && bedWay(at({ M: 90 }), null, false).backM > usual.backM * 1.15);
  assert.ok(bedWay(at({ O: 10 }), null, false).backM < usual.backM * 0.8);
  const hurt = bedWay(at({}), null, true); assert.ok(hurt.backM < 0.6 && hurt.lastM < usual.lastM);
  assert.ok(bedWay(at({ N: 90 }), null, false).speedMps > usual.speedMps && bedWay(at({ E: 90 }), null, false).speedMps < usual.speedMps);
  assert.ok(bedWay(at({}), { size: 1.2, speed: 1.2 }, false).stepM > usual.stepM && bedWay(at({}), { size: 0.8, speed: 0.8 }, false).speedMps < usual.speedMps);
  for (const v of Object.values(bedWay(at({ O: NaN, M: NaN, A: NaN }), { size: NaN, speed: NaN }, false))) assert.ok(Number.isFinite(v) && v > 0);
});
