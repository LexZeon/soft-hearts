import { LocalModelPhysics } from '../src/stage/model-physics';
import assert from 'node:assert/strict';
import test from 'node:test';
import { measureMode2 } from './helpers/mode2';

const file = new URL('../assets/bundled/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', import.meta.url);

test('PMX mode 2 follows the solved parent with the current animated local offset, not a stale world target', async () => {
  // The Three loader normally converts this direct dynamic child to mode 1.
  // Exercise the supported but otherwise untested path by retaining the PMX mode in memory.
  const result = await measureMode2(file, true, LocalModelPhysics);
  assert.ok(result.links.some(link => link.dynamic), 'needs an output child under a solved parent');
  assert.ok(result.steps > 0 && result.maxAngle > .01, 'real solver never moved');
  assert.ok(result.maxError < 1e-6, 'mode 2 left the solved parent + current local target');
  assert.ok(result.maxShift > .01, 'observations never separated from the pinned counterexample');
  assert.equal(result.maxRestore, 0);
  assert.equal(result.liveObjects, 0);
});
