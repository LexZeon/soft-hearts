import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationClip, SkinnedMesh } from 'three';
import { windowHerLifeLoader } from '../src/unbound/window-mode/window-her-life';

function setup(when: 'known' | 'first' | 'pass' | 'swap') {
  const mesh = new SkinnedMesh(), clip = new AnimationClip('thinking', 10);
  let token = 'one', hidden = when === 'known', count = 0;
  const loader = windowHerLifeLoader({
    mesh: () => mesh, token: () => token,
    resolve: async () => ({ motionId: 'thinking', sha256: 'sha', url: 'local', durationMs: 10000 }),
    unfit: sha => { assert.equal(sha, 'sha'); return hidden; },
    load: async () => {
      count++;
      if (when === 'swap') token = 'two';
      if (when === 'first') hidden = true;
      return clip;
    },
  });
  return { loader, clip, count: () => count };
}
test('first parse can mark a held pose hidden, do not hand that clip to the performer', async () => {
  const t = setup('first');
  assert.equal((await t.loader('thinking')) === null, true);
  assert.equal(await t.loader('thinking'), null);
  assert.equal(t.count(), 1);
});
test('already hidden stays unloaded', async () => {
  const t = setup('known');
  assert.equal(await t.loader('thinking'), null);
  assert.equal(t.count(), 0);
});
test('valid clip retained and an owner change during load still drops it', async () => {
  const t = setup('pass');
  assert.equal(await t.loader('thinking'), t.clip);
  assert.equal(await setup('swap').loader('thinking'), null);
});
