/**
 * Her calm face with the clearer moods on top, on a bundled model's real body through the small window's own frame loop
 * (scripts/dev/calm-face/together.ts; docs/claude/2026-12-24-calm-face-b.md): her moods come and go and another card takes the same body.
 * Against the old middle only her face is another one (and the tiny nod of her head that belongs to it), and nothing moves by a jump.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { apart, boneStep, held, MOOD_SHAPES, shapeStep, together } from '../scripts/dev/calm-face/together';

const BROW = '困る', SMILE = 'にっこり'; // ui-zh-ok: MMD morph names inside the model file
test('Mumi with her own card: a cleaner calm, the same sadness, one eased move each way; the rest of her body is the very same', async () => {
  const before = await together('mumi', 'fixed', true, 30), now = await together('mumi', 'between', true, 30), fine = await together('mumi', 'between', true, 60);
  for (const n of [0, 2, 4, 6]) assert.ok(held(now, n, BROW) < held(before, n, BROW) * 0.6, `calm ${n}: ${held(before, n, BROW)} -> ${held(now, n, BROW)}`);
  assert.ok(held(now, 1, BROW) > held(before, 1, BROW) - 0.01 && held(now, 1, BROW) > 0.8, `sad ${held(now, 1, BROW)}`);
  assert.ok(held(now, 3, SMILE) > held(before, 3, SMILE) - 0.01 && held(now, 3, SMILE) > 0.7, `happy ${held(now, 3, SMILE)}`);
  const d = apart(before, now);
  assert.deepEqual(Object.keys(d.bones), ['頭'], 'only her head, by the little nod of her face'); // ui-zh-ok: an MMD bone name
  assert.ok(d.bones['頭'] < 0.7, `${d.bones['頭']}°`); // ui-zh-ok: an MMD bone name
  const step = (run: typeof now) => shapeStep(run, name => MOOD_SHAPES.test(name)).step;
  assert.ok(step(now) < 0.09 && step(now) < step(before) + 0.003, `30 a second: ${step(before)} -> ${step(now)}`);
  assert.ok(step(fine) < step(now) * 0.6, `twice the frames, half the step: ${step(now)} ${step(fine)}`);
  assert.ok(Math.abs(boneStep(now).deg - boneStep(before).deg) < 0.01, 'her body steps as before');
});
