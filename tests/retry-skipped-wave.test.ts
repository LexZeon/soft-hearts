// A try skipped because she was busy on its first frame (Codex T-1741, T-1744; docs/claude/2026-12-20-missing-hand-receipt-and-wave-wording.md): only the owner's
// next press, once she is free, starts a fresh one. Nothing replays by itself, a press while she is busy is refused, a double press plays once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseRig } from './helpers/hand-release-run';
import { WindowCapabilityPreviews } from '../src/unbound/window-mode/window-capability';
import { WindowReactions } from '../src/unbound/window-mode/window-reactions';
import { WindowStageEnv } from '../src/unbound/window-mode/window-stage-env';
import { deriveModelCapabilities } from '../shared/stage/model-capability';

function trial() {
  const mesh = releaseRig(), capability = new WindowCapabilityPreviews(), reactions = new WindowReactions();
  const card = deriveModelCapabilities({ morphs: { a: { index: 0 } }, bones: { map: {
    armLeft: {}, elbowLeft: {}, wristLeft: {}, armRight: {}, elbowRight: {}, wristRight: {},
  } } });
  let busy = false, characterId = 'A';
  const context = () => ({ ready: true, characterId, card, free: !busy && !reactions.reacting, mouth: true });
  const start = (key = 'gesture') => capability.start(key, mesh, context() as never);
  const body = { figure: { mesh } };
  const stage = { reactions, tools: { capability, overlay: () => null }, motionEnv: () => ({}),
    view: { bounds: { height: 18, baseY: 0 } }, motions: { lifeGates: () =>
      ({ expressive: true, engaged: false, asleep: false, bodyOwned: busy, posture: 1 }) } };
  function step(occupied: boolean) {
    busy = occupied;
    const frame = capability.frame(1 / 30, mesh, characterId);
    const input = (WindowStageEnv.prototype as any).reactionFrame.call(stage, 1 / 30, body);
    input.activity(null, () => null);
    return frame.wave?.id;
  }
  return { step, start, status: () => reactions.getState().pose, change: () => { characterId = 'B'; } };
}

test('only a manual click after a skipped wave can re-offer it while the preview is still there', () => {
  const t = trial();
  assert(t.start());
  const old = t.step(true);
  assert(old);
  assert.equal(t.status()?.skipped, 1);
  assert.equal(t.step(false), old);
  assert.equal(t.status()?.played, 0);
  assert(t.start());
  assert(t.start());
  const fresh = t.step(false);
  assert(fresh && fresh !== old);
  assert(t.start());
  assert.equal(t.step(false), fresh);
  assert.equal(t.status()?.played, 1);
  assert.equal(t.status()?.skipped, 1);
});

test('still busy refuses the retry and never schedules a replacement', () => {
  const t = trial();
  assert(t.start());
  const old = t.step(true);
  assert.equal(t.start(), false);
  assert.equal(t.step(false), old);
  for (let i = 0; i < 20; ++i) t.step(false);
  assert.equal(t.status()?.played, 0);
});

test('a first click on a new character is still checked, and a skipped try never comes back with it', () => {
  const t = trial();
  assert(t.start());
  t.step(true);
  t.change();
  assert.equal(t.start(), false);
  assert.equal(t.step(false), undefined);
  assert(t.start());
  t.step(false);
  assert.equal(t.status()?.played, 1);
});

test('a double press after a skip plays once, and a press during a played wave is not a second one', () => {
  const t = trial();
  assert(t.start());
  t.step(true);
  t.step(false);
  assert(t.start());
  assert(t.start());
  const fresh = t.step(false);
  assert(fresh);
  assert(t.start());
  for (let i = 0; i < 6; ++i) t.step(false);
  assert.equal(t.status()?.played, 1);
});
