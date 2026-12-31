import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { NearReturn, NEAR_WAIT_MS } from '../src/unbound/pull-near';
import { UnboundPull, type UnboundPullFigure } from '../src/unbound/pull-input';
import { parsePullAnswer } from '../shared/unbound/pull';

async function drive(accept: boolean, reissue = true) {
  let now = NEAR_WAIT_MS - 80;
  const near = new NearReturn(), goals: number[] = [];
  near.begin('eyes', { x: 0, z: -2 }, 0);
  const figure: UnboundPullFigure = {
    pullHit: () => ({ group: 'torso', side: null, part: 'torso', heightPx: 400 }),
    pullStart: () => true, pullEnd() {}, pullTo() {}, holdStance() {}, setPullStance() {},
    pullShownM: () => ({ x: 0, z: 0 }), rootM: { x: 0, z: -.75 }, heightM: 1.5,
    followTo: p => { goals.push(p.z); }, report: { steps: 0 },
  };
  const answer = parsePullAnswer({ accepted: true, stance: { willing: .6, compliance: 1, pace: 1, hesitateMs: 0, resist: 0 }, sleepy: 0 });
  const pulls = new UnboundPull({
    figure: () => figure, view: () => ({ camera: new PerspectiveCamera(), width: 1600, height: 1000 }), eligible: () => true,
    send: async m => m.phase === 'start' && accept ? answer : undefined,
    clampX: x => x, clampDepth: d => d, clock: () => now, viewerDistanceM: () => .55,
    wheelTaken: () => near.cancel(),
  });
  pulls.wheel(100, 100, 100);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  for (let i = 0; i < 8; i++, now += 16) {
    if (reissue && i === 3) pulls.wheel(100, 100, 100);
    pulls.frame();
    near.frame(now, figure.rootM, false, false, point => figure.followTo(point));
  }
  return { goals, busy: near.busy };
}

test('the second accepted wheel goal survives a pending near fallback', async () => {
  const r = await drive(true);
  assert.ok(r.goals[1] < r.goals[0] && r.goals[0] < -.75);
  assert.equal(r.goals.length, 2, JSON.stringify(r));
  assert.equal(r.busy, false);
});
test('a refused wheel leaves the fallback intact', async () => {
  assert.deepEqual((await drive(false, false)).goals, [-2]);
});
