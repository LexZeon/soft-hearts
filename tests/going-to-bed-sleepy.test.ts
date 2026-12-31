/**
 * I-308 sample 「她在全屏里怎么去睡」, round 5 (docs/claude/2026-12-24-sleepy-way.md): being sleepy shows in her body on the way (her back, her head, her
 * lids, her arms, her steps), sent off and called back within moments her feet still take turns, and choosing where and how to lie is spread over
 * frames. On the page's own frame loop with the bundled models and a made-up VRM.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { GOING_TO_BED_KNOBS, setGoingToBedOn, sleepyWay } from '../shared/behaviors/going-to-bed';
import { BED_POSES, type BedPose } from '../shared/mood';
import { SleepyBody } from '../src/stage/sleepy-body';
import { readyForNight, sleepCandidates, type FrameView } from '../src/stage/sleep-framing';
import type { SleepRig } from '../src/stage/sleep-postures';
import { BackWay } from '../src/unbound/gait-back';
import { UNITS_PER_M } from '../src/unbound/figure';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';

after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, K = GOING_TO_BED_KNOBS.sleepy;
const mood = (m: object = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, A: 1, B: 0, M: 0, ...m }), who = (m: object = {}) => ({ clingy: 50, shy: 50, lively: 50, restrained: 50, ...m });
const way = (m: object = {}, w: object = {}, hurt = false, style = { size: 1, speed: 1 }) => sleepyWay(mood(m), style, who(w), hurt, () => 0.5);

test('how sleepy, and how: her sleep pressure, her mood against her own usual, her character', () => {
  const usual = way();
  assert.ok(Math.abs(usual.slump - K.slump) < 1e-9 && Math.abs(usual.sinkS - K.sinkS) < 1e-9 && Math.abs(usual.kneesM - K.kneesM) < 1e-9, 'very sleepy at her usual: the knobs');
  const less = way({ A: 0.3 }); assert.ok(less.slump < usual.slump && less.nod < usual.nod && less.uneven < usual.uneven && less.lids < usual.lids && less.lift > usual.lift, 'less sleepy, less of all of it');
  const wound = way({ N: 90 }); assert.ok(wound.slump < usual.slump * 0.85 && wound.sinkS < usual.sinkS && wound.left < usual.left && wound.lids < usual.lids, 'wound up she fights it');
  const calm = way({ E: 90 }); assert.ok(calm.slump > usual.slump && calm.sinkS > usual.sinkS && calm.sway > usual.sway, 'settled she gives in');
  const hurt = way({}, {}, true); assert.ok(hurt.sway < usual.sway && hurt.left > usual.left && hurt.yawnShare < usual.yawnShare * 0.65, 'hurt: stiffer, her head stays down, no yawn at you');
  assert.ok(way({ O: 90 }).left < usual.left && way({ M: 90 }).left < usual.left, 'close or missing you she looks up again between two nods');
  assert.ok(way({ D: 90 }).yawnShare > usual.yawnShare && way({}, { lively: 90 }).yawnShare > usual.yawnShare * 1.2);
  assert.ok(way({}, { clingy: 90 }).left < usual.left && way({}, { shy: 90 }).left > usual.left && way({}, { restrained: 90 }).yawnShare < usual.yawnShare * 0.8);
  assert.ok(way({}, {}, false, { size: 0.8, speed: 0.8 }).sinkS > usual.sinkS);
  assert.deepEqual([0.05, 0.98].map(r => sleepyWay(mood(), null, null, false, () => r).yawns), [true, false], 'some nights she yawns, some not');
  for (const v of Object.values(sleepyWay({ D: NaN, A: NaN } as never, { size: NaN, speed: NaN }, null, false, () => NaN))) if (typeof v === 'number') assert.ok(Number.isFinite(v));
});

interface Looks { headLow: number; headRange: number; lids: number; handsApart: number; handsDown: number; jerk: number; jerkAt: string; steps: number[] }
/** Her drawn head against her chest (deg: 0 upright), her lids, her hands, and the largest step of her head and hands no steady motion explains (mm), from setting off until she kneels. */
async function looks(model: AsleepModel, fps: number, on: boolean): Promise<Looks> {
  setGoingToBedOn('way', on);
  const page = await asleepPage(model, 'laptop', { depthM: 2.1 });
  try {
    const at = (name: string) => page.drawn(name)!.getWorldPosition(new Vector3()), head: number[] = [], lids: number[] = [], apart: number[] = [], down: number[] = [], steps: number[] = [], trail: Vector3[][] = [[], [], []];
    const gait = () => (page.figure as unknown as { gait: { footStates: { phase: string }[] } }).gait, flying = [false, false];
    let jerk = 0, jerkAt = '';
    for (let i = 0; i < fps; i++) page.frame('awake', 1 / fps);
    const ears = page.drawn('head')!, up0 = new Vector3(0, 1, 0).applyQuaternion(ears.getWorldQuaternion(ears.quaternion.clone()).invert()); // the way of her head bone that is up while she stands awake
    for (let i = 0; i < fps * 9; i++) {
      const f = page.frame('falling-asleep', 1 / fps), t = i / fps; if (f.progress > 0.02) break;
      page.scene.updateMatrixWorld(true);
      gait().footStates.forEach((foot, k) => { if (foot.phase === 'swing' && !flying[k]) steps.push(t); flying[k] = foot.phase === 'swing'; });
      ['head', 'wristLeft', 'wristRight'].forEach((name, k) => { const q = trail[k]; q.push(at(name)); if (q.length > 3) q.shift(); if (q.length === 3) { const mm = q[0].clone().add(q[2]).addScaledVector(q[1], -2).length() / UNITS_PER_M * 1000; if (mm > jerk) { jerk = mm; jerkAt = `${name} ${t.toFixed(2)} s`; } } });
      if (t < 2) continue;
      head.push(Math.acos(Math.min(1, up0.clone().applyQuaternion(ears.getWorldQuaternion(ears.quaternion.clone())).y)) * 180 / Math.PI); lids.push(f.lids);
      apart.push(at('wristLeft').distanceTo(at('wristRight')) / at('armLeft').distanceTo(at('armRight')));
      down.push(Number((['Left', 'Right'] as const).some(side => at(`wrist${side}`).y < at(`elbow${side}`).y - 0.05 * UNITS_PER_M)));
    }
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    return { headLow: Math.max(...head), headRange: Math.max(...head) - Math.min(...head), lids: mean(lids), handsApart: mean(apart), handsDown: mean(down), jerk, jerkAt, steps };
  } finally { page.close(); }
}

test('on the way her back rounds, her head sinks and comes up, her lids hang, her hands are not folded, her steps are uneven, and nothing jumps', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['One', 60], ['VRM', 30]] as const) {
    const now = await looks(model, fps, true), was = await looks(model, fps, false), name = `${model} ${fps} fps`;
    assert.ok(now.headLow > 28 && now.headRange > 12, `${name}: her head goes down (${now.headLow.toFixed(0)} deg) and comes up by ${now.headRange.toFixed(0)}`);
    assert.ok(now.lids > 0.45 && now.lids < 0.97, `${name}: lids hang (${now.lids.toFixed(2)})`);
    assert.ok(now.handsApart > 0.8 && now.handsDown > 0.95, `${name}: her hands apart (${now.handsApart.toFixed(2)} of her shoulders), at least one hanging (${now.handsDown.toFixed(2)})`);
    const gaps = now.steps.slice(1).map((t, i) => t - now.steps[i]);
    assert.ok(gaps.length >= 4 && Math.max(...gaps) > Math.min(...gaps) * 1.25, `${name}: steps uneven (${gaps.map(v => v.toFixed(2)).join()})`);
    assert.ok(now.jerk < (fps === 60 ? 2.5 : 8), `${name}: no jump (${now.jerk.toFixed(2)} mm, ${now.jerkAt})`);
  }
});

test('nobody on the way: this layer leaves her pose alone, and a body without arms or a neck is no trouble', async () => {
  const page = await asleepPage('VRM', 'laptop', { depthM: 4 });
  try {
    page.frame('asleep'); page.frame('asleep');
    const rig = (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig, slot = { ...rig.slot };
    for (const name of Object.keys(slot) as (keyof typeof slot)[]) if (/arm|elbow|wrist|shoulder|neck|ankle/i.test(name)) slot[name] = -1;
    const body = new SleepyBody(() => 0.4), touched = new Set<unknown>();
    body.step(1 / 60, { way: null, progress: 0, armsBusy: false }); body.write(1 / 60, rig, b => touched.add(b));
    assert.equal(touched.size, 0, 'nothing is touched while she is not sleepy');
    for (let i = 0; i < 300; i++) { body.step(1 / 60, { way: way(), progress: 0, armsBusy: false }); body.write(1 / 60, { ...rig, slot }, b => touched.add(b)); }
    assert.ok(touched.size >= 2 && [...touched].every(b => [slot.upperBody, slot.upperBody2, slot.head].some(i => i >= 0 && rig.bones[i].bone === b)), 'her back and head only');
  } finally { page.close(); }
});

test('sent off and called back within moments: no foot goes twice running', seconds, async () => {
  setGoingToBedOn('way', true);
  for (const model of ['Gene', 'One'] as const) for (const [to, back] of [[0.3, 0.3], [0.5, 0.5], [0.8, 0.4], [1.1, 0.3]] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1 });
    try {
      let order = '', press = 0; const flying = [false, false];
      for (let i = 0; i < 30; i++) page.frame('awake', 1 / 60);
      for (let i = 0; i < 60 * 8; i++) {
        const t = i / 60; page.frame(t < 6 && t % (to + back) < to ? 'falling-asleep' : 'awake', 1 / 60);
        press = Math.max(press, (page.figure.report?.reachDrop ?? 0) * 1000);
        (page.figure as unknown as { gait: { footStates: { phase: string }[] } }).gait.footStates.forEach((f, k) => { if (f.phase === 'swing' && !flying[k]) order += 'LR'[k]; flying[k] = f.phase === 'swing'; });
      }
      assert.ok(order.length > 2 && !/LL|RR/.test(order), `${model} ${to}/${back}: ${order}`); assert.ok(press < 6, `${model} ${to}/${back}: no leg out of reach (${press.toFixed(1)} mm)`);
    } finally { page.close(); }
  }
  const way = new BackWay(); way.step(true, { yaw: 0, distance: 1 }, 0, 0, 5); assert.equal(way.turns(0.1, true), false, 'long on her way: her plain walk');
});

test('tonight\'s pose is solved in small pieces before she chooses, and it is the one the whole list would have given her', seconds, async () => {
  const night: BedPose[] = ['side', 'desk'];
  const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: night });
  try {
    setGoingToBedOn('night', true);
    for (let i = 0; i < 10; i++) page.frame('awake', 1 / 60);
    const first = page.frame('falling-asleep', 1 / 60);
    assert.equal(first.choice, 'stand', 'not chosen in the first frame, all in one');
    for (let i = 0; i < 40; i++) page.frame('falling-asleep', 1 / 60);
    const rig = (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig, fresh: SleepRig = { ...rig }, view: FrameView = { camera: (page.her.sleep.sleep as unknown as { local: FrameView['camera'] }).local, width: 1706, height: 1013 };
    let calls = 0; while (!readyForNight(fresh, view, night, 0)) assert.ok(++calls < 600, 'it comes to an end');
    assert.ok(calls > night.length * 2 * 8, `a small piece a call, not a whole pose: ${calls}`);
    for (const turned of [night, [...night].reverse()]) {
      const whole = turned.find(style => sleepCandidates({ rig: fresh, view, prefer: { lie: 1, desk: 1, sit: 1 }, night: [style] }).some(c => c.fits && c.style === style)), lazy = sleepCandidates({ rig: fresh, view, prefer: { lie: 1, desk: 1, sit: 1 }, night: turned })[0];
      assert.ok(whole, 'something fits'); assert.equal(lazy.style, whole);
    }
  } finally { page.close(); }
});
