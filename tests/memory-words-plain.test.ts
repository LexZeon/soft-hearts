/** The walk of 2026-12-30: a memory's hover said 「20.0」 with nothing to measure it by, and the English interface listed 「are / you」 as tags. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keptHiddenTags, uiMemoryTag, uiMemoryTags } from '../src/foundation/host-line';
import { deriveMemoryMetadata } from '../shared/memory/memory';

test('the filler words an English message left among the tags are not shown; names and the program\'s own tags are', () => {
  const stored = deriveMemoryMetadata('Are you there? You Were Kyoto-bound').tags;
  assert.ok(stored.some(tag => /^(are|you)$/i.test(tag)), 'the store still has them: nothing stored or recalled changes');
  assert.deepEqual(uiMemoryTags(stored).filter(tag => /^(are|you|were|there)$/i.test(tag)), []);
  assert.deepEqual(uiMemoryTags(['are', 'You', 'Kyoto', 'May', 'Will', '我家猫', '日常']), ['Kyoto', 'May', 'Will', '我家猫', '日常']);
  assert.equal(uiMemoryTag('日常'), '日常');
});

test('saving the title or the tags keeps the tags that were not shown', () => {
  const stored = ['are', 'Kyoto', 'you'];
  assert.deepEqual(keptHiddenTags(stored, ['Kyoto']), stored, 'untouched: exactly what was stored, in its order');
  assert.deepEqual(keptHiddenTags(stored, ['Nara']), ['Nara', 'are', 'you']);
  assert.deepEqual(keptHiddenTags(['are', 'a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h', 'i']), ['e', 'f', 'g', 'h', 'i'], 'never more than five');
});
