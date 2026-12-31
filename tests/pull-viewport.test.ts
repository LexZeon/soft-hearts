import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, PerspectiveCamera, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { StagePull } from '../src/stage/pull/stage-pull';
import { UnboundPull, type UnboundPullFigure } from '../src/unbound/pull-input';
import { parsePullAnswer } from '../shared/unbound/pull';

async function simulate(change: boolean, earlyMove = false, wheel = false) {
  const camera = new PerspectiveCamera(45, 1.6, .01, 100);
  camera.position.z = 2; camera.updateMatrixWorld();
  const view = { camera, width: 1600, height: 1000 };
  const stage = new StagePull(undefined, { legs: false }), mesh = new SkinnedMesh();
  const bones = ['上半身', '左腕', '左ひじ', '左手首'].map((name, i) => {
    const bone = new Bone(); bone.name = name; bone.position.x = i ? .12 : -.36; return bone;
  });
  bones.forEach((b, i) => (i ? bones[i - 1] : mesh).add(b));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones)); stage.bind(mesh);
  const hit = { group: 'arm', side: 'left', part: 'hand', heightPx: 900, point: new Vector3(), bone: 3 } as const;
  const answer = parsePullAnswer({ accepted: true, stance: { willing: .6, compliance: 1, pace: 1, hesitateMs: 0, resist: 0 }, sleepy: 0 });
  let clock = 0, aims = 0, ends = 0;
  const figure: UnboundPullFigure = {
    pullHit: () => hit, pullStart: () => stage.start(hit, view), pullEnd() { stage.end(); ends++; },
    pullTo(v, x, y) { aims++; stage.to(v, x, y); }, holdStance() {}, setPullStance() {},
    pullShownM: () => stage.shownPull(new Vector3()), rootM: { x: 0, z: -2 }, heightM: 1.5,
    followTo() {}, report: { steps: 0 },
  };
  const pulls = new UnboundPull({
    figure: () => figure, view: () => view, eligible: () => true, clock: () => clock,
    send: async m => m.phase === 'start' ? answer : undefined, clampX: x => x, clampDepth: d => d,
  });
  if (wheel) pulls.wheel(800, 500, 100);
  else { assert.ok(pulls.down(800, 500)); clock = 100; pulls.move(850, 500); }
  for (let n = 0; n < 8; n++) await Promise.resolve();
  const rows = [];
  for (let i = 0; i < 90; i++) {
    clock += 1000 / 60;
    if (change && i === 8) { view.width = 960; view.height = 600; if (earlyMove) pulls.move(510, 300); }
    if (i === 22) pulls.up();
    pulls.frame();
    for (const b of bones) b.quaternion.identity();
    mesh.updateMatrixWorld(true);
    stage.apply({ remember() {} }, 1 / 60, 1.5);
    const state = stage.getState(), shown = stage.shownPull(new Vector3());
    rows.push({ i, aims, ends, grabbed: stage.grabbed, strength: state?.strength, arm: state?.armDeg, shown: shown.toArray() });
  }
  return rows;
}

test('a stationary pointer cannot be reprojected from an obsolete CSS viewport', async () => {
  const rows = await simulate(true);
  assert.ok(rows[7].grabbed);
  assert.equal(rows[8].aims, rows[7].aims);
  assert.equal(rows[8].grabbed, false);
  assert.equal(rows[89].ends, 1);
});
test('an intervening move cannot rescue the old grab', async () => {
  assert.equal((await simulate(true, true))[8].grabbed, false);
});
test('stable CSS coordinates and wheel-only pulls survive', async () => {
  const rows = await simulate(false);
  assert.ok(rows[21].grabbed);
  assert.equal(rows[22].grabbed, false);
  assert.equal(rows[89].aims, rows[21].aims);
  assert.ok((await simulate(true, false, true))[8].grabbed);
});

