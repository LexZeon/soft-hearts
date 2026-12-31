// I-128 她指屏幕上的一处: on the real frame loop and the real full-screen camera: the finger ends on the screen spot, her eyes go before her hand,
// the hand stays off her body, comes down again, and a stop brings it down early.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { screenPoint } from '../src/unbound/body-acts/point';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { BODY_MOODS, bodyNumbers, bodyStage, type BodyFrame, type BodyModel } from './helpers/body-acts-stage';

const DEG = 180 / Math.PI;
const SPOTS: [string, number, number, 'left' | 'right'][] = [['upper left', 12, 15, 'right'], ['lower right', 92, 85, 'left']];

test('a screen spot as a point in her world lands on the same spot when looked at', async () => {
  const stage = await bodyStage('gene');
  try {
    for (const [across, down] of [[0, 0], [0.12, 0.15], [0.5, 0.5], [0.92, 0.85], [1, 1]]) {
      const p = screenPoint(stage.camera, across, down, -7.7 / MMD_UNIT_M)!;
      const seen = new Vector3(p.x, p.y, p.z).project(stage.camera);
      assert.ok(Math.abs((seen.x + 1) / 2 - across) < 1e-6 && Math.abs((1 - seen.y) / 2 - down) < 1e-6);
      assert.ok(Math.abs(p.z * MMD_UNIT_M + 7.7) < 1e-9, 'on the plane asked for');
    }
    assert.equal(screenPoint(stage.camera, NaN, 0.5, -10), null);
    assert.equal(screenPoint(stage.camera, 0.5, 0.5, stage.camera.position.z + 5), null, 'behind your eye: none');
  } finally { stage.dispose(); }
});

/** How far off the line shoulder → spot her hand is (deg). */
const off = (f: BodyFrame, side: 'left' | 'right', at: { x: number; y: number; z: number }) =>
  f.tip[side].clone().sub(f.shoulder[side]).angleTo(new Vector3(at.x, at.y, at.z).multiplyScalar(MMD_UNIT_M).sub(f.shoulder[side])) * DEG;

for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) test(`${model}: the hand on the spot's side points at it, after her eyes, off her body, and comes down`, async () => {
  const stage = await bodyStage(model);
  try {
    stage.port.mood(BODY_MOODS.base());
    for (const [label, across, down, side] of SPOTS) {
      const fps = 60, before = (await stage.run(fps, 2)).at(-1)!;
      const at = screenPoint(stage.camera, across / 100, down / 100, (stage.figure.rootM.z + 0.3) / MMD_UNIT_M)!;
      const eyes: number[] = [], rest = stage.figure.eyeInHead().map(e => e.yaw);
      assert.equal(stage.port.point(across, down), true);
      const frames: BodyFrame[] = [];
      for (let i = 0; i < 5.5 * fps; i++) { frames.push(...await stage.run(fps, 1 / fps)); eyes.push(Math.max(...stage.figure.eyeInHead().map((e, k) => Math.abs(e.yaw - rest[k])))); }
      const eyesAt = eyes.findIndex(v => v > 1), handAt = frames.findIndex(f => f.wrist[side].distanceTo(before.wrist[side]) > 0.02);
      assert.ok(eyesAt >= 0 && eyesAt < handAt - 0.1 * fps, `${label}: eyes at ${eyesAt}, hand at ${handAt}`);
      const aim = Math.min(...frames.slice(0, 3 * fps).map(f => off(f, side, at)));
      assert.ok(aim < 5, `${label}: off by ${aim.toFixed(1)}°`);
      const held = frames.slice(Math.round(1.7 * fps), Math.round(2 * fps));
      assert.ok(held.every(f => off(f, side, at) < 6), `${label}: held on it while she looks back at you`);
      const other = side === 'left' ? 'right' : 'left';
      const rose = Math.max(...frames.map(f => f.wrist[other].y - before.wrist[other].y)), went = Math.max(...frames.map(f => f.wrist[other].distanceTo(before.wrist[other])));
      assert.ok(rose < 0.04 && went < 0.16, `${label}: the other hand stays down (rose ${rose.toFixed(3)} m, went ${went.toFixed(3)} m with her chest)`);
      const left = frames.at(-1)!.wrist[side].distanceTo(before.wrist[side]);
      assert.ok(left < 0.035, // the stand itself sways about this much
         `${label}: her hand is down again (${left.toFixed(3)} m off)`);
      assert.ok(Math.min(...frames.map(f => Math.hypot(f.wrist[side].x - f.hips.x, f.wrist[side].z - f.hips.z))) > 0.09, `${label}: her hand stays outside her body`);
      const n = bodyNumbers([before, ...frames]);
      assert.ok(n.jolt < 4 && n.toe < 2, `${label}: ${JSON.stringify(n)}`);
      assert.deepEqual(stage.reports.splice(0), [{ bodyAct: 'point', done: true }]);
    }
  } finally { stage.dispose(); }
});

test('a stop brings her hand down early, and that is not told as done', async () => {
  const stage = await bodyStage('gene');
  try {
    const before = (await stage.run(60, 2)).at(-1)!;
    stage.port.point(12, 15);
    await stage.run(60, 1);
    stage.port.lower();
    const frames = await stage.run(60, 2);
    assert.ok(frames.at(-1)!.wrist.right.distanceTo(before.wrist.right) < 0.035);
    assert.deepEqual(stage.reports, []);
  } finally { stage.dispose(); }
});

test('asked while she turns, she points right after it', async () => {
  const stage = await bodyStage('gene');
  try {
    await stage.run(30, 1);
    assert.ok(stage.port.spin() && stage.port.point(12, 15));
    await stage.run(30, 7);
    assert.deepEqual(stage.reports.map(r => r.bodyAct), ['spin', 'point']);
  } finally { stage.dispose(); }
});

// I-307: a spot that falls on herself on your screen (seen in the real app: her arm went up across her own face). The arm that goes up leans
// out to its own side: no part of it passes in front of her face, whichever way the spot lies by a little.
for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) test(`${model}: asked to point at a spot just above her own head, her arm never crosses her face`, async () => {
  const stage = await bodyStage(model, { depthM: 1.6, xM: 0 });
  try {
    stage.port.mood(BODY_MOODS.base());
    await stage.run(60, 2);
    const bone = (name: string) => stage.mesh.skeleton.bones.find(b => b.name === name)!;
    const world = (name: string) => bone(name).getWorldPosition(new Vector3());
    const seen = (p: Vector3) => p.clone().project(stage.camera);
    const head = seen(world('頭')), aspect = stage.camera.aspect;
    for (const nudge of [-0.02, 0.02]) {
      const across = (head.x + 1) / 2 * 100 + nudge * 100, down = Math.max(0, (1 - head.y) / 2 * 100 - 12);
      assert.equal(stage.port.point(across, down), true);
      let nearest = Infinity;
      for (let i = 0; i < 5 * 60; i++) {
        await stage.run(60, 1 / 60);
        const chin = world('頭'), crown = chin.clone().add(new Vector3(0, 0.18 / MMD_UNIT_M, 0));
        const face = seen(chin.clone().lerp(crown, 0.4)), tall = Math.abs(seen(crown).y - seen(chin).y) / 2;
        for (const s of ['左', '右']) {
          const elbow = world(`${s}ひじ`), wrist = world(`${s}手首`);
          for (let k = 0; k <= 10; k++) {
            const p = seen(elbow.clone().lerp(wrist, k / 10));
            nearest = Math.min(nearest, Math.hypot((p.x - face.x) * aspect, p.y - face.y) / tall);
          }
        }
      }
      assert.ok(nearest > 0.6, `spot ${across.toFixed(0)}%, ${down.toFixed(0)}%: her forearm came ${nearest.toFixed(2)} face-halves from the middle of her face`);
    }
  } finally { stage.dispose(); }
});
