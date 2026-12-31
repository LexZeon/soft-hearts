/**
 * I-308: tonight's own ways in her small window (docs/claude/2026-12-28-sleepy-way-round13.md「真应用里走一遍」): what she sleeps at is in the window
 * with her. In the real app at 400 x 560 the desk's corner was cut off at the left edge.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { SLEEP_BODY_KNOBS } from '../shared/behaviors/sleep-body/knobs';
import type { BedPose } from '../shared/mood';
import { framingCamera, framingTopBand } from '../src/stage';
import { StageModelProfile } from '../src/stage/model-profile';
import { SleepBody, sleepBodyInput } from '../src/stage/sleep-body';
import { sleepCandidates, thingsOut } from '../src/stage/sleep-framing';
import type { PlacedPose } from '../src/stage/sleep-postures';
import { geneFigure } from './helpers/unbound-gene';

for (const model of ['gene', 'mumi'] as const) test(`${model}: her desk and her pillow are whole in the small window, and so is she`, { timeout: 120_000 }, async () => {
  const { fixture, figure } = await geneFigure(model === 'mumi' ? { modelPath: 'assets/bundled/mumi/model.pmx' } : {});
  try {
    const slept = new SleepBody(() => 0.5) as unknown as { choice: { placed: PlacedPose } | null; choose(rig: unknown, input: unknown, h: object, dt: number, bodyOk: boolean): void };
    const mesh = fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true }), lift = figure.floorUnits;
    for (const [width, height] of [[400, 560], [360, 560], [420, 640], [820, 560], [200, 200], [400, 560]] as const) for (const pose of ['side', 'desk'] as BedPose[]) {
      const c = framingCamera('full', { height: figure.heightUnits, width: 8, baseY: -lift, centerX: 0 }, { aspect: width / height, fov: 32, topBand: framingTopBand(height, 0) }), camera = new PerspectiveCamera(c.fov, width / height, 0.1, 3000);
      camera.position.set(0, c.targetY, c.distance); camera.lookAt(0, c.targetY, 0); camera.updateMatrixWorld(true);
      const input = sleepBodyInput({ mesh, rigCache: undefined, profile, baseY: 0, view: { expressions: true, fatigue: { phase: 'awake', A: 0.9, F: 0.9, W: 0 }, snapshot: { intensity: { posture: 1 }, values: {} }, parameters: { baseline: {} } } as never,
        sleepPose: true, camera, width, height, scene: new Scene(), yielding: false, bubble: null } as never);
      // The window made another size since she last slept: the place she had there is not kept.
      if (pose === 'desk') { for (let i = 0; i < 60; i++) slept.choose(input.rig!, { ...input, night: ['desk'] }, { D: 50, O: 50, E: 50, N: 50, C: 50 }, 0.3, true); assert.ok(slept.choice && thingsOut(slept.choice.placed, input.view!) <= 0, `${width}x${height}: kept the place of the last window`); }
      const best = sleepCandidates({ rig: input.rig!, view: input.view!, prefer: { ...SLEEP_BODY_KNOBS.prefer, lie: 1, desk: 1 } as never, night: [pose] })[0]!;
      const body = Math.max(...best.placed.body.map(p => Math.abs(p.clone().project(camera).x))), out = thingsOut(best.placed, input.view!);
      assert.equal(best.style, pose);
      assert.ok(out <= 0, `${width}x${height} ${pose}: out by ${out.toFixed(3)}`); assert.ok(body < 1.05, `${width}x${height} ${pose}: ${body.toFixed(3)}`);
    }
  } finally { fixture.close(); }
});

// Asleep at her desk or on her pillow, the window is dragged to another size: she stays until it rests, then she and all of it go together, evenly, and are whole again.
for (const pose of ['desk', 'side'] as BedPose[]) for (const fps of [60, 30]) test(`asleep (${pose}), the window sized under her: together, no jump, inside at the end (${fps} fps)`, { timeout: 120_000 }, async () => {
  const { fixture, figure } = await geneFigure({ modelPath: 'assets/bundled/mumi/model.pmx' });
  try {
    const mesh = fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true }), lift = figure.floorUnits, scene = new Scene(), H = { D: 50, O: 50, E: 50, N: 50, C: 50 };
    const body = new SleepBody(() => 0.5), own = body as unknown as { plan: { candidate: { placed: PlacedPose }; finalOffset: Vector3; down: { keys: { offset: Vector3 }[]; desk?: { arms: { put: Vector3 }[] } | null } | null } | null; counts: { switches: number } }, port = { remember: () => {} };
    const at = (width: number, height: number) => {
      const c = framingCamera('full', { height: figure.heightUnits, width: 8, baseY: -lift, centerX: 0 }, { aspect: width / height, fov: 32, topBand: framingTopBand(height, 0) }), camera = new PerspectiveCamera(c.fov, width / height, 0.1, 3000);
      camera.position.set(0, c.targetY, c.distance); camera.lookAt(0, c.targetY, 0); camera.updateMatrixWorld(true);
      return sleepBodyInput({ mesh, rigCache: undefined, profile, baseY: 0, view: { expressions: true, fatigue: { phase: 'asleep', A: 0.1, F: 0.9, W: 0 }, snapshot: { intensity: { posture: 1 }, values: H }, parameters: { baseline: {} } } as never, sleepPose: true, camera, width, height, scene, yielding: false, bubble: null } as never);
    };
    const rig = at(400, 560).rig, height = rig!.height, dt = 1 / fps;
    const things = () => { const g = scene.getObjectByName(pose === 'desk' ? 'sleep-desk' : 'sleep-pillow')!; return g.position.clone(); };
    const step = (width: number, h: number) => { const input = { ...at(width, h), rig, night: [pose] }; body.frame(dt, input, port as never); return input; };
    for (let i = 0; i < 12 * fps; i++) step(820, 560);
    const start = things(), rest = own.plan!.candidate.placed.centerOffset.clone().sub(start); let before = start, most = 0, speed = new Vector3(), jerk = 0;
    const go = (width: number, h: number) => {
      const input = step(width, h), now = things(), v = now.clone().sub(before), put = own.plan!.candidate.placed.centerOffset;
      most = Math.max(most, v.length()); jerk = Math.max(jerk, v.clone().sub(speed).length()); speed = v; before = now;
      assert.ok(put.clone().sub(now).distanceTo(rest) < 1e-4, 'she and what she lies on, as one');
      assert.ok(own.plan!.finalOffset.distanceTo(put) < 1e-4 && own.plan!.down!.keys.at(-1)!.offset.distanceTo(put) < 1e-4, 'and the way she would get up from there');
      return input;
    };
    for (let i = 0; i < fps; i++) go(820 - 420 * i / fps, 560); // dragged for two seconds
    for (let i = 0; i < fps; i++) go(400 - 40 * i / fps, 560);
    assert.ok(before.distanceTo(start) < 1e-9, 'while it is dragged she is let be');
    let input = go(360, 560); for (let i = 0; i < 1.4 * fps; i++) go(360, 560);
    const gone = before.distanceTo(start); if (pose === 'desk') assert.ok(gone > height * 0.01, 'then she goes'); else assert.equal(gone, 0, 'whole in every size where she lies: she is let sleep');
    for (let i = 0; i < 6 * fps; i++) input = go(200, 200); // another size before she is there
    assert.ok(thingsOut(own.plan!.candidate.placed, input.view!) <= 0, 'all inside'); assert.equal(own.counts.switches, 0);
    if (process.env.SLEEP_NUMBERS) console.log(`${pose} ${fps} fps: ${(gone / height).toFixed(3)} of her height, longest step ${(most / height).toFixed(5)}, sharpest change ${(jerk / height).toFixed(6)}`);
    assert.ok(most < height * 0.2 * dt, `the longest step ${(most / height).toFixed(4)} of her height`); assert.ok(jerk < height * 0.6 * dt * dt, `the sharpest change of it ${(jerk / height).toFixed(5)}`);
  } finally { fixture.close(); }
});
