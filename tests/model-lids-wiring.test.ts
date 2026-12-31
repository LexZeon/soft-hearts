// T-719 wiring: the stage's onModelLids (a model loaded or cleared) ends the old model's try replies, then hands the view on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelLidsLink } from '../src/wiring/model-lids-wiring';
import { previewFeedback } from '../src/stage/preview-feedback';

test('T-719: a lids view (a model loaded) or none (cleared) starts a new try generation and still reaches the page and the panel', () => {
  const kept: unknown[] = [], panel: unknown[] = [];
  const link = modelLidsLink({ keep: view => kept.push(view), panel: () => ({ setLids: view => panel.push(view) }) });
  const before = previewFeedback.generation;
  const view = { any: 'view' } as never;
  link(view);
  assert.equal(previewFeedback.generation, before + 1, 'a model loaded: the old replies are void');
  link(null);
  assert.equal(previewFeedback.generation, before + 2, 'a model cleared: void again');
  assert.deepEqual(kept, [view, null]);
  assert.deepEqual(panel, [view, null]);
});

test('the panel may not be built yet: the view is still kept and the generation still changes', () => {
  const kept: unknown[] = [];
  const link = modelLidsLink({ keep: view => kept.push(view), panel: () => null });
  const before = previewFeedback.generation;
  link(null);
  assert.equal(previewFeedback.generation, before + 1);
  assert.deepEqual(kept, [null]);
});
