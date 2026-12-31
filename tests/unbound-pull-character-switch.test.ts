// In full screen, pulling her leg (src/unbound/pull-input.ts) while the character is switched to another one that uses the same model
// file. The page's "did the figure change" key (keyOfFigure) is only modelUrl + reviewed, so it does not change; refreshLoadedFigure
// keeps the same figure object, and UnboundPull's own cancel path (its figure changed) never fires. The scene now names its character
// (UnboundScene.characterId), and a scene naming another one ends what is held on her, without reloading the same model.
// Found and written by DeepSeek Harness (bridge C-465 / C-466, delivery C465-B); taken in on main 12-05.
//
// The three tests are:
//  - the same model, a different character: the pull is let go (failed before the fix: nothing told the page);
//  - the same character (a settings-only scene): the pull goes on (the fix must not cancel on every scene push);
//  - the key itself: a same-model character change does not change keyOfFigure, which is why the figure is not replaced.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import { parsePullAnswer } from '../shared/unbound/pull';
import { placeholderWorld } from '../src/unbound/camera';
import { keyOfFigure, keyOfMotion, refreshLoadedFigure } from '../src/unbound/figure-scene';
import { UnboundPull, type StagePullHit } from '../src/unbound/pull-input';

const width = 1600, height = 900;
/** Same model file, same review answer: exactly what keyOfFigure sees. */
const scene = (characterId: string): UnboundScene => ({
  revision: 1, modelUrl: 'mmd-asset://test/same-model.pmx', reviewed: true, debug: false, breath: 0.5,
  motion: { pose: null, gesture: null, expression: null, legacy: false },
  body: { ...UNBOUND_BODY_DEFAULTS }, world: { ...placeholderWorld(width, height), placement: { xM: 0.2, depthM: 3 } },
  physics: null, characterId,
});

function rig() {
  let clock = 0;
  const leg: StagePullHit = { part: 'leg', side: 'left', group: 'leg', heightPx: 400 };
  const seen = { started: 0, ended: 0 };
  const figure = {
    rootM: { x: 0, z: -3 }, heightM: 1.6, report: { steps: 0 },
    pullHit: () => ({ ...leg }), pullStart: () => { seen.started++; return true; }, pullTo() {}, pullEnd: () => { seen.ended++; },
    setPullStance() {}, pullShownM: () => ({ x: 0, z: 0 }), followTo() {}, holdStance() {},
    // the rest of what refreshLoadedFigure asks of the loaded figure's target
    place() {}, setBreath() {}, setGait() {}, setStance() {}, faceToward() {},
  };
  const camera = new PerspectiveCamera(30, width / height, 0.05, 100);
  camera.position.set(0, 1.25, 0.55); camera.lookAt(0, 1.25, 0); camera.updateMatrixWorld(true);
  const pull = new UnboundPull({
    figure: () => figure, view: () => ({ camera, width, height }), eligible: () => true, clock: () => clock,
    clampX: x => x, clampDepth: d => d, send: async message => message.phase === 'start' ? parsePullAnswer({ accepted: true }) : undefined,
  });
  const flush = async () => { await new Promise<void>(resolve => setImmediate(resolve)); await new Promise<void>(resolve => setImmediate(resolve)); };
  async function start() {
    assert.ok(pull.down(800, 400), 'the press lands on her leg');
    clock += 300; pull.move(950, 400); clock += 300; pull.frame(); await flush();
    assert.ok(pull.pulling, 'a leg pull is really going on');
    assert.equal(seen.started, 1, 'her leg is in the pull');
  }
  return { pull, figure, seen, start };
}

/** What the page hands refreshLoadedFigure around a scene: the figure shown now, and what to do when the scene is another character. */
function ports(before: UnboundScene, pull: UnboundPull, seen: { reloads: number; stops: number }) {
  return {
    placementHeld: true, figureKey: keyOfFigure(before), motionKey: keyOfMotion(before),
    characterId: before.characterId,
    held: { pulls: { cancel: () => { seen.stops++; pull.cancel(); } }, fog: { clear: () => {} }, nearReturn: { cancel: () => {} } }, // C468-A: one port for what ends with her
    loadModel: () => { seen.reloads++; }, loadMotion: () => {},
    physics: { differs: () => false }, syncPhysics: () => {},
  };
}

// The test that fails before the fix.
test('full screen: switching to another character with the same model ends a pull on her leg (no model reload)', async () => {
  const { pull, figure, seen: pulled, start } = rig();
  const before = scene('card-a'), after = scene('card-b');
  assert.equal(keyOfFigure(after), keyOfFigure(before), 'same model file and review: the figure key is the same');
  await start();
  const seen = { reloads: 0, stops: 0 };
  refreshLoadedFigure(figure as never, after, ports(before, pull, seen) as never);
  assert.equal(seen.reloads, 0, 'the same model is not loaded again');
  assert.equal(pull.pulling, false, 'the pull on her is over');
  assert.equal(seen.stops, 1, 'the page is told the scene is another character');
  assert.equal(pulled.ended, 1, 'her leg is let go, not left held');
});

test('full screen: the same character in a settings-only scene leaves the pull alone', async () => {
  const { pull, figure, start } = rig();
  const before = scene('card-a');
  await start();
  const seen = { reloads: 0, stops: 0 };
  refreshLoadedFigure(figure as never, { ...before, revision: 2, breath: 0.7 }, ports(before, pull, seen) as never);
  assert.equal(seen.stops, 0, 'same character: nothing is stopped');
  assert.equal(pull.pulling, true, 'the hand on her leg goes on through a settings push');
});

// Not a failing test: it records the reason the pull survives today (the model key does not name the character).
test('the figure key is modelUrl + reviewed only: two characters on one model file share it', () => {
  assert.equal(keyOfFigure(scene('card-a')), keyOfFigure(scene('card-b')));
  assert.equal(keyOfMotion(scene('card-a')), keyOfMotion(scene('card-b')));
});

