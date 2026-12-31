import test from 'node:test';
import assert from 'node:assert/strict';
import { ModelRelinkRefused, ModelTrials } from '../electron/stage/model-trial';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AssetRef } from '../shared/foundation/settings';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('move refused at commit: no success and both settings and active card stay with A', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('moved-commit.ts', 'MOVED-COMMIT');
  assert.deepEqual(report, { setup: true, race: true, refused: true, sameCard: true, sameModel: true, repaint: true });
});

const asset = (url: string): AssetRef => ({ url, name: url, path: url });
const a = asset('a'), b = asset('b'), c = asset('c');
const before = { model: a, motion: asset('old'), motionLayers: undefined };
test('a later motion or model wins against a refused move', () => {
  const picked = { ...structuredClone(DEFAULT_SETTINGS), model: b, motion: null, motionLayers: undefined };
  assert.deepEqual(ModelTrials.rollback(picked, before, b), { ...picked, ...before });
  const newer = { ...picked, motion: asset('new') };
  assert.deepEqual(ModelTrials.rollback(newer, before, b), { ...newer, model: a });
  const other = { ...picked, model: c };
  assert.equal(ModelTrials.rollback(other, before, b), other);
});

for (const change of ['same-url-repick', 'other-url', 'unrelated-error'] as const)
  test('do not roll back another choice or ordinary errors: ' + change, async () => {
    let model = b, backs = 0;
    const trials: ModelTrials = new ModelTrials({ now: () => model, queue: task => task(), changed() {},
      keep: async () => {
        if (change === 'unrelated-error') throw new Error('other failure');
        if (change === 'other-url') model = c;
        else { trials.heard({ asked: c.url, on: c.url }); trials.start(b, before); }
        throw new ModelRelinkRefused('refused');
      },
      back: async () => { backs++; } });
    trials.start(b, before);
    const result = trials.outcome(b.url);
    trials.heard({ asked: b.url, on: b.url });
    if (change === 'unrelated-error') await assert.rejects(result, /other failure/);
    else {
      await assert.doesNotReject(result, 'a superseded relink must yield to the newer selection');
      assert.deepEqual(await result, { state: 'replaced' });
    }
    assert.equal(backs, 0);
  });
