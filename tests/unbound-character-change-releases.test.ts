// C468-A finding 4: a full-screen scene naming another character that uses the same model file keeps the loaded figure
// (keyOfFigure is modelUrl + reviewed), so nothing reloaded her and nothing cleared what the one before left: a press's glass fog
// stayed on the screen and NearReturn went on walking the new her back to the old one's face station. The page's entry for a
// character change is refreshLoadedFigure (src/unbound/figure-scene.ts, called by src/unbound/main.ts applyScene). This drives it
// with the page's real PressFog and NearReturn. On the code before the fix the extra `held` port is ignored: the fog stays, she
// keeps walking back and the pull is never let go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNBOUND_BODY_DEFAULTS, type UnboundScene } from '../shared/unbound/scene';
import { PressFog } from '../src/stage/deform/press/press-fog';
import { NearReturn } from '../src/unbound/pull-near';
import { keyOfFigure, keyOfMotion, refreshLoadedFigure } from '../src/unbound/figure-scene';
import { placeholderWorld } from '../src/unbound/camera';

const scene = (characterId: string): UnboundScene => ({
  revision: 1, modelUrl: 'mmd-asset://test/same-model.pmx', reviewed: true, debug: false, breath: 0.5,
  motion: { pose: null, gesture: null, expression: null, legacy: false }, body: { ...UNBOUND_BODY_DEFAULTS },
  world: { ...placeholderWorld(1600, 900), placement: { xM: 0.2, depthM: 3 } }, physics: null, characterId,
});

/** The already loaded figure, as refreshLoadedFigure asks of it (nothing here is a model: only the callbacks are measured). */
const figure = { place() {}, setBreath() {}, setGait() {}, setStance() {}, faceToward() {} };

/** Fog on the glass, as a kiss pressed to the screen leaves it (PressFog's real numbers). */
function fogged(): PressFog {
  const fog = new PressFog(() => 0.5);
  fog.frame(0.1, { on: true, epoch: 1, spot: { x: 800, y: 400, rx: 40, ry: 30, share: 0.05 } });
  assert.equal(fog.showing, true, 'the fog formed');
  return fog;
}

function run(before: UnboundScene, after: UnboundScene, held: { pulls: { cancel(): void }; fog: PressFog; nearReturn: NearReturn }) {
  refreshLoadedFigure(figure as never, after, {
    placementHeld: true, figureKey: keyOfFigure(before), motionKey: keyOfMotion(before), characterId: before.characterId,
    held, loadModel: () => { throw new Error('the same model file must not reload the figure'); }, loadMotion: () => {},
    physics: { differs: () => false }, syncPhysics: () => {},
  } as never);
}

test('a scene naming another character on the same model ends the pull, wipes the press\'s fog and stops the walk back', () => {
  let stopped = 0;
  const fog = fogged();
  const nearReturn = new NearReturn();
  nearReturn.begin('face', { x: 0.1, z: -0.9 }, 0);
  assert.equal(nearReturn.busy, true, 'she is walking back to the face station');
  run(scene('card-a'), scene('card-b'), { pulls: { cancel: () => { stopped++; } }, fog, nearReturn });
  assert.equal(stopped, 1, 'the hand on the old character is let go');
  assert.equal(fog.showing, false, 'the old press\'s fog is not left on the glass for the new one');
  assert.equal(nearReturn.busy, false, 'the new one does not go on walking the old one\'s way back');
});

test('a settings-only scene of the same character keeps all three (the fix only fires on a real switch)', () => {
  let stopped = 0;
  const fog = fogged();
  const nearReturn = new NearReturn();
  nearReturn.begin('face', { x: 0.1, z: -0.9 }, 0);
  run(scene('card-a'), { ...scene('card-a'), revision: 2, breath: 0.7 }, { pulls: { cancel: () => { stopped++; } }, fog, nearReturn });
  assert.equal(stopped, 0, 'the same character: the pull goes on');
  assert.equal(fog.showing, true, 'the same character: the fog goes on clearing on its own');
  assert.equal(nearReturn.busy, true, 'the same character: she goes on walking back');
});
