// I-286 general calibration: the Chinese label check (labels moved through another voice must agree with the direct ones).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain .mjs next to the scripts, no types
import { keepAgreed } from '../scripts/voice/lipsync-eval/zh-consistency.mjs';

test('zh consistency keeps a label only where enough chained transfers agree, never invents one', () => {
  const ids = [2, 2, 6, 6, 5, 0];
  const chains = [[2, 2, 6, 7, 5, 0], [2, 4, 6, 7, 2, 0], [2, 2, 8, 6, 5, 0]];
  assert.deepEqual(keepAgreed(ids, chains, 2), [2, 2, 6, 5, 5, 0]);
  assert.deepEqual(keepAgreed(ids, chains, 3), [2, 5, 5, 5, 5, 0]);
  assert.deepEqual(keepAgreed([2, 2], [[2]], 1), [2, 5]); // a frame outside a chain disagrees
});
