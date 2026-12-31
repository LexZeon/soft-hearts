// I-128 她在原地转一圈 (docs/claude/2026-12-22-i128-body-words.md): the real frame loop on the bundled models, measured from what is drawn. A
// planted foot never slides or twists, she ends exactly where she began (at her baseline mood), no frame jumps, and she does not start from a walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyStyleOf } from '../src/unbound/body-acts/character';
import { TurnInPlace, turnSpecFor } from '../src/unbound/body-acts/turn';
import type { FootState } from '../src/unbound/gait-types';
import { shoesApart } from './helpers/shoes-apart';
import { BODY_MOODS, bodyNumbers, bodyStage, type BodyFrame, type BodyModel } from './helpers/body-acts-stage';

const TAU = 2 * Math.PI, DEG = 180 / Math.PI;
/** The biggest step up or down of an ankle on the two frames after it lands (mm). */
const landing = (frames: readonly BodyFrame[]) => Math.max(...frames.flatMap((f, i) => i < 2 ? [] : [0, 1].filter(k => f.feet[k].planted && !(frames[i - 1].feet[k].planted && frames[i - 2].feet[k].planted)).map(k => Math.abs(f.feet[k].ankle.y - frames[i - 1].feet[k].ankle.y) * 1000)));

test('the turn itself: once round, back to the very pose it began with, every part of it continuous', () => {
  const start = { x: 0.4, z: -8, heading: 0.12, pelvis: { lateral: 0.01, vertical: -0.01, forward: 0 },
    feet: [{ phase: 'planted' as const, x: 0.48, z: -8.02, lift: 0, yaw: 0.2, pitch: 0 }, { phase: 'planted' as const, x: 0.33, z: -7.98, lift: 0, yaw: -0.1, pitch: 0 }] as const };
  const toes = [{ forward: 0.12, drop: 0.07 }, { forward: 0.12, drop: 0.07 }] as const;
  for (const dir of [1, -1] as const) for (const energy of [0, 0.5, 1]) {
    const turn = new TurnInPlace(turnSpecFor(energy, dir), start, toes);
    const dt = 1 / 1920; // fine enough that a smooth curve's speed hardly changes from one sample to the next; a step in it still shows
    let before = turn.step(0), speeds: number[] | null = null, end = before;
    const read = (p: typeof before) => [p.heading, p.headYaw, p.headRoll, p.chestYaw, p.arms[0], p.pelvis.lateral * 10, p.pelvis.vertical * 10, p.feet[0].x * 4, p.feet[0].z * 4, p.feet[0].yaw, p.feet[1].x * 4, p.feet[1].z * 4, p.feet[1].yaw];
    for (let i = 0; i < 1920 * 4 && !end.done; i++) {
      end = turn.step(dt);
      const now = read(end), was = read(before), speed = now.map((v, k) => (v - was[k]) / dt);
      if (speeds) speed.forEach((v, k) => assert.ok(Math.abs(v - speeds![k]) < 0.5, `part ${k} jerks at ${end.turned.toFixed(2)} rad: ${speeds![k].toFixed(2)} → ${v.toFixed(2)}`));
      speeds = speed; before = end;
    }
    assert.ok(end.done);
    assert.ok(Math.abs(end.turned - TAU) < 1e-9 && Math.abs(end.heading - start.heading - dir * TAU) < 1e-9);
    for (const k of [0, 1]) assert.ok(Math.hypot(end.feet[k].x - start.feet[k].x, end.feet[k].z - start.feet[k].z) < 1e-9 && Math.abs(end.feet[k].lift) < 1e-9 && end.feet[k].phase === 'planted');
    assert.ok(Math.abs(end.pelvis.vertical - start.pelvis.vertical) < 1e-9 && Math.abs(end.headYaw) < 1e-6 && end.arms[0] === 0);
  }
});

for (const [model, rates] of [['gene', [60, 30]], ['mumi', [30]], ['one', [30]]] as [BodyModel, number[]][]) for (const fps of rates) {
  test(`${model} at ${fps} fps: planted feet stay, she ends where she began, nothing jumps`, async () => {
    const stage = await bodyStage(model);
    try {
      stage.port.mood(BODY_MOODS.base());
      const before = (await stage.run(fps, 2)).at(-1)!;
      assert.equal(stage.port.spin(), true);
      assert.equal(stage.port.spin(), false, 'one at a time');
      const frames = await stage.run(fps, 4), last = frames.at(-1)!, turned = Math.max(...frames.map(f => Math.abs(f.heading - before.heading)));
      assert.ok(turned > TAU, `she went all the way round (${(turned * DEG).toFixed(0)}°)`);
      const lifted = [0, 1].map(k => frames.filter((f, i) => f.feet[k].planted === false && (i === 0 || frames[i - 1].feet[k].planted)).length);
      assert.deepEqual(lifted, [4, 4], 'on her own eight steps');
      assert.ok(Math.abs(Math.sin(last.heading - before.heading)) < 1e-6, 'faces as before');
      for (const k of [0, 1]) assert.ok(last.feet[k].ankle.distanceTo(before.feet[k].ankle) < 0.001, `foot ${k} back on its place`);
      const n = bodyNumbers([before, ...frames]), at60 = 60 / fps;
      const landed = landing(frames);
      assert.ok(landed < 2.5 * at60, `a landing foot jumped ${landed.toFixed(1)} mm up or down in one frame`);
      assert.ok(n.toe < 2, `a planted toe slid ${n.toe.toFixed(2)} mm`);
      assert.ok(n.head < 9 * at60, `head step ${n.head.toFixed(1)} mm`);
      assert.ok(n.foot < 45 * at60, `foot step ${n.foot.toFixed(1)} mm`);
      assert.ok(n.jolt < 6 * at60, `a bone's step changed by ${n.jolt.toFixed(1)}° from one frame to the next (${n.joltAt})`);
      assert.deepEqual(stage.reports.map(r => [r.bodyAct, r.done]), [['spin', true]], 'the host hears it once, when it is done');
    } finally { stage.dispose(); }
  });
}

test('glad, half a step too far: the foot that takes it back lands as softly', async () => {
  for (const model of ['gene', 'mumi'] as const) {
    const stage = await bodyStage(model);
    try {
      stage.port.mood(BODY_MOODS.happy()); await stage.run(60, 1);
      assert.ok(stage.port.spin());
      const landed = landing(await stage.run(60, 4));
      assert.ok(landed < 2, `${model}: a landing foot jumped ${landed.toFixed(1)} mm in one frame`);
    } finally { stage.dispose(); }
  }
});

test('her shoes never pass through each other, whichever way she turns and however she feels', () => {
  const feet = (r: number) => [r, -r].map(x => ({ phase: 'planted' as const, x, z: 0, lift: 0, yaw: Math.sign(x) * 0.08, pitch: 0 })) as [FootState, FootState];
  for (const r of [0.045, 0.06, 0.08]) for (const dir of [1, -1] as const) for (const mood of ['base', 'happy', 'sleepy'] as const) {
    const toe = { forward: 0.11, drop: 0.07 }, style = bodyStyleOf(BODY_MOODS[mood]());
    const turn = new TurnInPlace(turnSpecFor(style.energy, dir, style), { x: 0, z: 0, heading: 0, pelvis: { lateral: 0, vertical: 0, forward: 0 }, feet: feet(r) }, [toe, toe]);
    let least = Infinity;
    for (let p = turn.step(0); !p.done; p = turn.step(1 / 120)) least = Math.min(least, shoesApart(p.feet, toe.forward));
    assert.ok(least > 0.055, `${mood}, feet ${r} m out, dir ${dir}: the shoes' middles come within ${(least * 100).toFixed(1)} cm`);
  }
});

test('walking she does not start one, and says she could not', async () => {
  const stage = await bodyStage('gene', { xM: 0 });
  try {
    await stage.run(30, 1);
    stage.figure.place({ xM: 1.6, depthM: 8 });
    await stage.run(30, 1);
    assert.ok(stage.figure.walking);
    assert.equal(stage.port.spin(), false);
    assert.equal(stage.port.point(20, 20), false);
    assert.deepEqual(stage.reports, [{ bodyAct: 'spin', done: false }, { bodyAct: 'point', done: false }]);
  } finally { stage.dispose(); }
});
