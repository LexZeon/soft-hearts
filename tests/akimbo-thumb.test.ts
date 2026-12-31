// Review test (task AKIMBO2), expected to FAIL on the snapshot: the thumb is a finger too. side-surface.ts bends only the
// four fingers it is given (index..little); the thumb keeps the fixed ON_BODY shape. On Mumi and One its tip lies inside her
// surface through the whole hold. Measured with the shipped as-drawn surface rule (harness copy adds the thumb tip; the shipped
// harness records only index..little, which is why akimbo-fingers.test.ts cannot see this).
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';
import { bodyContactFor } from '../shared/actions';

// The hold as the contact's data has it (AKIMBO5 F29), at three frame rates.
const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];

for (const fps of [60, 30, 10]) for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model} at ${fps} fps: the thumb tip also stays on her side, not inside her and not held off her`, async () => {
    const r = await runReview(model, fps, { contact: true, surfaceAt: f => f.source >= HOLD_FROM && f.source <= HOLD_TO && f.contactWeight > 0.999 });
    const held = r.frames.filter(f => f.surface);
    assert.ok(held.length >= 4, `measured ${held.length} held frames`);
    assert.ok(held.some(f => f.source > HOLD_TO - 4), `the end of the hold is measured (to f${HOLD_TO})`);
    for (const f of held) for (const k of [0, 1] as const) {
      const d = f.surface!.thumbs[k];
      assert.ok(Number.isFinite(d), `${model} f${f.source.toFixed(0)} side ${k}: measured`);
      assert.ok(d >= 0, `${model} f${f.source.toFixed(0)} side ${k}: the thumb tip is ${(-d).toFixed(3)} palm lengths inside her`);
      // Round 4: and on her, not held off her (unturned onto her, Mumi's thumb tip hovers 0.45 palm lengths off, One's 0.28; turned 0.03–0.18).
      assert.ok(d < 0.25, `${model} f${f.source.toFixed(0)} side ${k}: the thumb tip hovers ${d.toFixed(3)} palm lengths off her`);
    }
    r.close();
  });
}
