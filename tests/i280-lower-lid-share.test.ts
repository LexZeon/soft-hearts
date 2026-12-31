/**
 * I-280, found by DeepSeek (C468-B review, 2026-12-05): a blink that closes only the lower lid gets no share at all.
 * `lidShapeShare` bails out unless the blink lowers some vertex (`drop < 0`), and even without that guard the upper mean divides
 * 0 by 0. So on a model whose blink only raises the lower lid (a real MMD/VRM authoring style, and the task's "只有下眼皮动"), every
 * lid shape measures 0 against it: `lidsUnderCeiling` never caps the blink, and a blink on top of the smile / half lid pushes the lower
 * lid past the model's own shut. The share must be read from the lid that does move.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { lidShapeShare, lidsUnderCeiling } from '../shared/behaviors/part-mix/lids-head';
import { PART_MIX_KNOBS } from '../shared/behaviors/part-mix/knobs';

test('I-280: a blink that closes only the lower lid still gets a share, and the lid shape is capped against it', () => {
  // 6 vertices: 0..2 the upper lid (this model's blink leaves it alone), 3..5 the lower lid (the blink raises them).
  const blink = [0, 0, 0, 2, 1.5, 1];
  const smile = [0, 0, 0, 1, 0.75, 0.5]; // the same lower-lid vertices, half the blink's rise
  const share = lidShapeShare(blink.length, v => blink[v], v => smile[v]);
  assert.ok(Math.abs(share - 0.5) < 1e-12, `the shape is half a shut eye for this blink (${share})`);

  // So the ceiling holds on such a model too: blink + share · smile ≤ 1, a full closure asked leaves a full blink's half.
  const out = lidsUnderCeiling(1, 1, 0, PART_MIX_KNOBS, undefined, { smileEyes: share, jitome: 0 });
  assert.deepEqual(out, { blink: 0.5, smileEyes: 1, jitome: 0 });
  assert.ok(out.blink + share * out.smileEyes <= PART_MIX_KNOBS.lidCeiling + 1e-12, 'the combined closure never passes the ceiling');

  // The parts of the old rule that must not change: a blink that moves nothing shares nothing, and a shape on the other lid does not
  // count against the blink (the old "no overlap": capping there would only open a gap).
  assert.equal(lidShapeShare(3, () => 0, () => -1), 0, 'a blink that moves nothing: no share');
  assert.equal(lidShapeShare(3, v => [-2, -2, -2][v], v => [0, 0, 2][v]), 0, 'a shape on the lower lid only, the blink on the upper: no overlap');
});
