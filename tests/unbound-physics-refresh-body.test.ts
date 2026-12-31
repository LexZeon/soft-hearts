import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { LIFE_ACTION_IDS } from '../shared/unbound/life/registry';
import { PERF_TIERS } from '../shared/unbound/perf-tiers';
import { clampFollowDepth, parsePullAnswer } from '../shared/unbound/pull';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import { placeholderWorld } from '../src/unbound/camera';
import { UNITS_PER_M } from '../src/unbound/figure';
import { FigurePhysicsSync } from '../src/unbound/figure-physics';
import { keyOfFigure, keyOfMotion, refreshLoadedFigure } from '../src/unbound/figure-scene';
import { LifePlayer } from '../src/unbound/life/player';
import { UnboundPull } from '../src/unbound/pull-input';
import { geneFigure } from './helpers/unbound-gene';
import { laptopLens } from './helpers/unbound-peek';

const dt = 1 / 60, width = 1600, height = 1000;

async function stage(t: TestContext) {
  const placement = { xM: 0.4, depthM: 8 };
  const { figure, fixture } = await geneFigure(placement);
  t.after(() => { figure.dispose(); fixture.close(); });
  const deform = defaultDeformSettings();
  const first: UnboundScene = {
    revision: 1, modelUrl: 'mmd-asset://test/gene.pmx', reviewed: true, debug: false, breath: 0.5,
    motion: { pose: null, gesture: null, expression: null, legacy: false },
    body: { ...UNBOUND_BODY_DEFAULTS }, world: { ...placeholderWorld(width, height), placement },
    physics: normalizeModelPhysicsSettings({ deform }),
  };
  const next: UnboundScene = {
    ...first, revision: first.revision + 1,
    physics: normalizeModelPhysicsSettings({ deform: { ...deform, tools: { ...deform.tools, press: { ...deform.tools.press, enabled: true } } } }),
  };
  const physics = new FigurePhysicsSync();
  const ports: Parameters<typeof refreshLoadedFigure>[2] = {
    placementHeld: false, figureKey: keyOfFigure(first), motionKey: keyOfMotion(first), physics,
    loadModel: () => assert.fail('a physics-only change reloaded the model'),
    loadMotion: () => assert.fail('a physics-only change reloaded the motion'),
    syncPhysics: (target, scene) => physics.sync(target, scene, () => PERF_TIERS[0], () => figure === target),
  };
  refreshLoadedFigure(figure, first, ports);
  figure.frame(0);
  return { figure, fixture, refresh(placementHeld: boolean) {
    assert.ok(physics.differs(next), 'the change must reach the physics branch');
    refreshLoadedFigure(figure, next, { ...ports, placementHeld });
    assert.equal(physics.differs(next), false, 'the new physics was applied');
  } };
}

test('a physics-only scene preserves the support foot while the opposite leg is being pulled', async t => {
  const { figure, fixture, refresh } = await stage(t);
  const camera = new PerspectiveCamera(30, width / height, 0.05 * UNITS_PER_M, 100 * UNITS_PER_M);
  camera.position.set(0, 1.25 * UNITS_PER_M, 0.55 * UNITS_PER_M);
  camera.updateMatrixWorld(true);
  let clock = 0;
  const pull = new UnboundPull({
    figure: () => figure, view: () => ({ camera, width, height }), eligible: () => true, clock: () => clock,
    send: async message => message.phase === 'start' ? parsePullAnswer({ accepted: true }) : undefined,
    clampX: x => x, clampDepth: clampFollowDepth,
  });
  const screenOf = (name: string) => {
    const bone = fixture.mesh.skeleton.getBoneByName(name);
    assert.ok(bone);
    const p = bone.getWorldPosition(new Vector3()).project(camera);
    return { x: (1 + p.x) * width / 2, y: (1 - p.y) * height / 2 };
  };
  for (let i = 0; i < 120; i++) figure.frame(dt);
  const knee = screenOf('左ひざ'), ankle = screenOf('左足首');
  const x = (knee.x + ankle.x) / 2, y = (knee.y + ankle.y) / 2;
  const drag = 0.33 * Math.abs(screenOf('頭').y - ankle.y);
  assert.ok(pull.down(x, y));
  async function hold(frames: number) {
    for (let i = 0; i < frames; i++) {
      clock += dt * 1000;
      pull.move(x + drag * Math.min(1, clock / 600), y);
      pull.frame();
      await Promise.resolve();
      await Promise.resolve();
      figure.frame(dt);
    }
  }
  const planted = () => figure.report!.feet.map(foot => foot.planted);
  await hold(120);
  assert.ok(pull.pulling);
  const before = planted();
  assert.deepEqual(before, [false, true], 'the right foot alone carries her before the refresh');
  refresh(pull.active);
  await hold(60);
  assert.ok(pull.pulling, 'the same pull is still active');
  assert.deepEqual(planted(), before, 'the held leg must stay off the ground after the refresh');
});

test('a physics-only scene preserves the temporary speed of a walk already in progress', async t => {
  const { figure, refresh } = await stage(t);
  const player = new LifePlayer(LIFE_ACTION_IDS, () => {}, () => false);
  const lens = laptopLens();
  player.command({ type: 'start', id: 'walk', trial: false,
    plan: { action: 'place', level: 'place', keys: [{ t: 0 }], amplitude: 1, easeS: 1, waitQuickS: 0,
      walk: { xM: 0.4, depthM: 3, speedMps: 0.5 } } });
  function walk(frames: number) {
    for (let i = 0; i < frames; i++) {
      player.frame(dt, { lens }, figure,
        { walking: figure.walking, moving: figure.moving, placement: figure.placement, heightM: figure.heightM }, false);
      figure.frame(dt);
    }
  }
  const speed = () => Math.hypot(figure.velocityM.x, figure.velocityM.z);
  walk(120);
  assert.ok(player.walking && figure.walking);
  const before = speed();
  assert.ok(Math.abs(before - 0.5) < 0.01, `the requested walk reached cruising speed: ${before}`);
  refresh(player.walking);
  walk(90);
  assert.ok(player.walking && figure.walking, 'still far from the goal, with the same walk active');
  const after = speed();
  assert.ok(Math.abs(after - before) < 0.01, `the refresh changed cruising speed from ${before.toFixed(3)} to ${after.toFixed(3)} m/s`);
});

// What the two above rest on (12-04): the scene's stance and pace are the ones she returns to; a pull's held leg and a walk's own pace sit
// above them while they last, and what the scene asks meanwhile is kept, not lost.
test('the scene\'s stance, asked while a pull holds a leg, waits and is hers once the pull lets go', async t => {
  const { figure } = await stage(t);
  const planted = () => figure.report!.feet.map(foot => foot.planted);
  const run = (frames: number) => { for (let i = 0; i < frames; i++) figure.frame(dt); };
  run(120);
  figure.holdStance('right');
  figure.setStance('left');
  run(180);
  assert.deepEqual(planted(), [false, true], 'the held leg stays up, her weight on the right foot');
  figure.holdStance(null);
  run(300);
  assert.deepEqual(planted(), [true, false], 'let go: the scene\'s own stance, on the left foot');
  figure.setStance('both');
  run(300);
  assert.deepEqual(planted(), [true, true], 'and the scene\'s stance is written straight through when nothing holds a leg');
});

test('the scene\'s pace, asked during a walk at a pace of its own, is the pace she has after it', async t => {
  const { figure } = await stage(t);
  const player = new LifePlayer(LIFE_ACTION_IDS, () => {}, () => false);
  const lens = laptopLens();
  player.command({ type: 'start', id: 'walk', trial: false,
    plan: { action: 'place', level: 'place', keys: [{ t: 0 }], amplitude: 1, easeS: 1, waitQuickS: 0,
      walk: { xM: 0.4, depthM: 3, speedMps: 0.5 } } });
  const speed = () => Math.hypot(figure.velocityM.x, figure.velocityM.z);
  for (let i = 0; i < 120; i++) {
    player.frame(dt, { lens }, figure, { walking: figure.walking, moving: figure.moving, placement: figure.placement, heightM: figure.heightM }, false);
    figure.frame(dt);
    if (i === 60) figure.setGait({ speedMps: 0.6 });
  }
  assert.ok(Math.abs(speed() - 0.5) < 0.01, `her walk keeps its own pace: ${speed()}`);
  figure.clearPoseTargets(); // the walk's own pace ends; she is still on her way to the same place
  for (let i = 0; i < 120; i++) figure.frame(dt);
  assert.ok(figure.walking, 'still walking there');
  assert.ok(Math.abs(speed() - 0.6) < 0.02, `then the scene's pace: ${speed()}`);
});
