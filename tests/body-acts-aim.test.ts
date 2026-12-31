// c622-7: the direction you SEE goes to the spot she names: on your screen, from her shoulder to her fingertip against from her shoulder to the
// spot, on screens from 13 to 40 inches and an ultrawide, with her at the side and in the middle, near and far, for three models of different height.
// Held at her shoulder's limits the arm was seen up to 10 degrees off on a wide screen, and her eyes let go of the spot (more than 80 degrees round).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector2, Vector3 } from 'three';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { pointInReach } from '../src/unbound/body-acts/point-goal';
import { BODY_MOODS, BODY_SCREENS, bodyNumbers, bodyStageOn, type BodyModel } from './helpers/body-acts-stage';

const DEG = 180 / Math.PI;
type Place = [screen: keyof typeof BODY_SCREENS, across: number, depthM: number, spots: [number, number][], seenDeg: number];
const PLACES: Place[] = [
  ['13 inch', 0.78, 8, [[12, 15], [92, 85]], 4], // the laptop keeps what it had
  ['27 inch', 0.78, 4, [[92, 85], [12, 15]], 4], // was up to 5.3
  ['40 inch', 0.78, 8, [[92, 12], [3, 50]], 4], // was up to 10.3
  ['40 inch', 0.22, 4, [[8, 85], [97, 50]], 4],
  ['ultrawide', 0.22, 8, [[12, 15], [50, 50]], 4], // was up to 8.5
];

for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) test(`${model}: on every screen the arm is seen going to the spot, and her eyes stay on it`, async () => {
  for (const [name, across, depth, spots, most] of PLACES) for (const fps of name === '40 inch' ? [30, 60] : [30]) {
    const stage = await bodyStageOn(model, name, across, depth), [w, h] = BODY_SCREENS[name];
    try {
      stage.port.mood(BODY_MOODS.base());
      let before = (await stage.run(fps, 2)).at(-1)!;
      const onGlass = (m: Vector3) => { const p = m.clone().divideScalar(MMD_UNIT_M).project(stage.camera); return { x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }; };
      for (const [a, d] of spots) {
        assert.equal(stage.port.point(a, d), true);
        const side = stage.port.pointing!, frames = [before]; let seen = 0, n = 0, letGo = false;
        for (let i = 1; i <= 5 * fps; i++) {
          const f = (await stage.run(fps, 1 / fps))[0], t = i / fps; frames.push(f);
          if (t > 0.5 && t < 1.5) letGo ||= stage.figure.gazeReleased;
          if (t < 1.9 || t > 3) continue;
          const from = onGlass(f.shoulder[side]), to = onGlass(f.tip[side]), u = { x: to.x - from.x, y: to.y - from.y }, v = { x: a / 100 * w - from.x, y: d / 100 * h - from.y };
          seen += Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * DEG; n++;
        }
        before = frames.at(-1)!;
        const label = `${name}, she at ${across} and ${depth} m, spot ${a} ${d}, ${fps} fps`;
        assert.ok(seen / n < most, `${label}: seen ${(seen / n).toFixed(1)} degrees off`);
        assert.equal(letGo, false, `${label}: her eyes let go of the spot`);
        const { jolt, joltAt } = bodyNumbers(frames);
        assert.ok(jolt < 2, `${label}: ${jolt.toFixed(1)} degrees at ${joltAt}`);
      }
    } finally { stage.dispose(); }
  }
});

test('asked while she turns on a wide screen, it is aimed from where she stands and faces when she begins it', async () => {
  const stage = await bodyStageOn('gene', '40 inch', 0.78, 8), [w, h] = BODY_SCREENS['40 inch'];
  try {
    stage.port.mood(BODY_MOODS.base()); await stage.run(30, 1.5);
    assert.ok(stage.port.spin()); await stage.run(30, 1.2); // about half round: her back to you
    assert.ok(stage.port.point(92, 12));
    const side = stage.port.pointing!;
    for (let i = 0; !stage.reports.length && i < 300; i++) await stage.run(30, 1 / 30);
    await stage.run(30, 1.9);
    const onGlass = (m: Vector3) => { const p = m.clone().divideScalar(MMD_UNIT_M).project(stage.camera); return new Vector2((p.x + 1) / 2 * w, (1 - p.y) / 2 * h); };
    const f = (await stage.run(30, 1 / 30))[0], from = onGlass(f.shoulder[side]), arm = onGlass(f.tip[side]).sub(from), spot = new Vector2(0.92 * w, 0.12 * h).sub(from);
    assert.ok(Math.abs(Math.atan2(arm.cross(spot), arm.dot(spot))) * DEG < 5, `seen ${(Math.abs(Math.atan2(arm.cross(spot), arm.dot(spot))) * DEG).toFixed(1)} degrees off`);
  } finally { stage.dispose(); }
});

test('the point moves only along your line of sight, and not at all when her shoulder can do it as it is', () => {
  const eye = { x: 0, y: 20, z: 7 }, shoulder = { x: 11, y: 17, z: -100 }, near = { x: -20, y: 25, z: -60 }, behind = { x: 60, y: 30, z: -103 };
  assert.equal(pointInReach(near, eye, shoulder, 0, -1), near, 'in front of her: as it is');
  const moved = pointInReach(behind, eye, shoulder, 0, 1), line = (p: typeof eye) => new Vector3(p.x - eye.x, p.y - eye.y, p.z - eye.z);
  assert.ok(line(moved).angleTo(line(behind)) < 1e-6, 'still seen at the same spot');
  assert.ok(moved.z > behind.z + 1, 'nearer to you, in front of her');
  assert.equal(pointInReach(shoulder, eye, shoulder, 0, 1), shoulder, 'the spot on her own shoulder: left alone');
  assert.equal(pointInReach(behind, eye, shoulder, Math.PI, 1), behind, 'her back to you: as near as her shoulder comes to it');
});
