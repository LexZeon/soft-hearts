// Review test (task AKIMBO2): the shipped fingers test checks a finger's base (joint 1) and its tip, but not the two middle
// joints. side-surface's finger model is a straight segment from the knuckle with the resting curl counted in `clear`; a middle
// joint can still end up inside on a side that curves. This measures every joint on every held frame.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';

for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model}: every finger joint (base, middle 2, middle 3, tip) stays outside her`, async () => {
    const r = await runReview(model, 60, { contact: true, surfaceAt: f => f.source >= 60 && f.source <= 88 && f.contactWeight > 0.999 });
    const held = r.frames.filter(f => f.surface);
    assert.ok(held.length >= 8, `measured ${held.length} held frames`);
    let worst = { d: Infinity, label: '' };
    for (const f of held) for (const k of [0, 1] as const) for (let j = 0; j < 4; j++) {
      const points: [string, number][] = [
        ['base', f.surface!.bases[k][j]!],
        ['mid2', f.surface!.mids[k][j]![0]!],
        ['mid3', f.surface!.mids[k][j]![1]!],
        ['tip', f.surface!.tips[k][j]!],
      ];
      for (const [name, d] of points) {
        if (d < worst.d) worst = { d, label: `${model} f${f.source.toFixed(0)} side ${k} finger ${j} ${name}` };
        assert.ok(Number.isFinite(d), `${model} f${f.source.toFixed(0)} side ${k} finger ${j} ${name}: measured`);
        if (name === 'base') continue; // the joint centre sits under the skin; the shipped 0.05 floor is for it
        assert.ok(d >= 0, `${model} f${f.source.toFixed(0)} side ${k} finger ${j} ${name}: ${d.toFixed(3)} palm lengths inside her`);
      }
    }
    console.log(`${model}: closest non-base finger point ${worst.d.toFixed(3)} (${worst.label})`);
    r.close();
  });
}
