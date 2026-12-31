// 叉腰 round six (src/initiative/hand-thickness.ts): the hand's own mesh stays out of her clothes while it rests, not only its bones.
// Before: every bone point cleared her, yet on the held frame One's glove and shirt cuff had 102 vertices a hand under her coat, up to
// 0.21 palm lengths deep (the jagged edge the reviewer saw in three-quarter view), Mumi's 48 (0.21), Gene's 119 (0.14). Now the fit
// keeps the bones off her by what the hand's mesh reaches there: about 20 a hand or none, at most 0.05 deep.
// Round 7 (DeepSeek AKIMBO6 F35): measured through the whole hold as the contact's data has it, not on one frame; that the hand is not
// in the air either is tests/akimbo-fingers.test.ts (each part's own mesh, tests/helpers/hand-gap.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';
import { handsUnder, type HandUnder } from './helpers/hand-under';
import { figureMesh } from './helpers/hand-gap';
import { bodyContactFor } from '../shared/actions';

const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];

for (const fps of [30, 10]) for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model} at ${fps} fps: the hand's own mesh rests on her clothes, not under them`, async () => {
    const seen: { at: number; hands: [HandUnder, HandUnder] }[] = [];
    let next = HOLD_FROM;
    const r = await runReview(model, fps, { contact: true, afterS: 0, probe: (frame, bone) => {
      // Every 8 source frames through the hold (and the last few, whatever the frame rate steps by).
      if (frame.source < HOLD_FROM || frame.source > HOLD_TO || frame.contactWeight < 0.999) return;
      if (frame.source < next && frame.source < HOLD_TO - 3) return;
      next = frame.source + 8;
      // ui-zh-ok: MMD bone names inside the model file, not interface text
      seen.push({ at: frame.source, hands: handsUnder(figureMesh(bone('上半身')), bone('上半身').getWorldPosition(new Vector3())) });
    } });
    const palm = r.palm;
    r.close();
    assert.ok(seen.length >= 5 && seen.at(-1)!.at >= HOLD_TO - 3, `the hold measured to its end (${seen.map(x => x.at.toFixed(0)).join(', ')})`);
    for (const { at, hands } of seen) for (const [k, hand] of hands.entries()) {
      const where = `${model} ${fps} fps f${at.toFixed(0)} ${k ? 'right' : 'left'}`;
      assert.ok(hand.count > 100, `${where}: the hand's vertices found (${hand.count})`);
      assert.ok(hand.under <= 70, `${where}: ${hand.under} of the hand's ${hand.count} vertices under her clothes`);
      assert.ok(hand.deepest < 0.1 * palm, `${where}: the deepest ${(hand.deepest / palm).toFixed(3)} palm lengths under her clothes`);
    }
  });
}
