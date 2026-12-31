// Codex T-756 / DeepSeek c530: One (a VRM; her standard skeleton has no head surface) raises her hand for a game in BOTH the companion
// window and the full screen. The arm reach reads the measured head from the model registered under the figure's mesh (UnboundFigure),
// so neither load path passes it by hand; a figure built with only a mesh and a place (the full-screen call) must still get it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { UnboundFigure } from '../src/unbound/figure';
import { loadWindowModel } from '../src/unbound/window-mode/window-model';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import type { HandTarget } from '../src/unbound/arm-reach';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { inertTextures } from './helpers/unbound-vrm';

const aim = { upper: { x: 0.2, y: -0.7, z: 0.7 }, fore: { x: 0, y: 0.7, z: 0.7 }, hand: { x: 0, y: 1, z: 0 }, palm: { x: 0, y: 0, z: 1 } };
const row = [[0, 0], [0, 0], [0, 0]] as const;
const target = (extra: object): HandTarget => ({ pose: 'aim', weight: 1, wave: 0, aim, ...extra } as HandTarget);
const rps = target({ rps: true, fingers: { thumb: row, fingers: [row, row, row, row] } });
const offer = target({ offer: true });
const bytes = async () => new Uint8Array(await readFile('assets/bundled/one/one.vrm'));

function handsUp(figure: UnboundFigure, hand: HandTarget | null): number {
  figure.setPoseTargets({ ...REST_TARGETS, hands: { left: null, right: hand } });
  for (let i = 0; i < 90; i++) figure.frame(1 / 60);
  return figure.handsUp;
}

test('full screen: a figure built from the standard body with two arguments still gets her head measured', { timeout: 120_000 }, async () => {
  const standard = StandardBody.of(await parseVrmModel(await bytes(), { textureLoader: inertTextures, relaxArms: false }));
  const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 }); // as src/unbound/main.ts builds it
  assert.equal(figure.armsCan, false, 'still no general arms: hugs and face goals stay as they were');
  assert.ok(handsUp(figure, rps) > 0.9, 'the rock-paper-scissors hand rises');
  assert.ok(handsUp(figure, null) < 0.1);
  assert.ok(handsUp(figure, offer) > 0.9, 'the offered hand rises');
});

test('window: loadWindowModel gives the same figure the same head', { timeout: 120_000 }, async () => {
  const parsed = await parseVrmModel(await bytes(), { textureLoader: inertTextures, relaxArms: false });
  const host = { getRestStand: async () => null, saveModelProfile: async () => true };
  const loaded = (await loadWindowModel('asset://her/model.vrm', { host: host as never, current: () => true, idle: shippedIdle(), random: () => 0.5, breath: 0.5,
    loadVrm: async () => parsed, log: () => {} } as never))!;
  assert.ok(handsUp(loaded.figure, rps) > 0.9);
  assert.ok(handsUp(loaded.figure, offer) > 0.9);
});

test('an untagged aim never borrows the measured head', { timeout: 120_000 }, async () => {
  const standard = StandardBody.of(await parseVrmModel(await bytes(), { textureLoader: inertTextures, relaxArms: false }));
  const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 });
  assert.ok(handsUp(figure, null) < 0.1);
  assert.ok(handsUp(figure, target({})) < 0.1);
});
