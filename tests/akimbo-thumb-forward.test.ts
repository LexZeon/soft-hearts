// 叉腰 round four (docs/claude/2026-12-08-akimbo-plan.md, "手形"): with the fingers lying back round her waist, the thumb is opened
// forward in the palm's plane (src/initiative/digit-shape.ts THUMB_OPEN), so a front or three-quarter view reads "hands on hips". Round
// three left it hanging down beside the fingers and back with them (One: 16–25° from down and a little back), which read as a dark stub
// under the hem. Measured: unopened the thumb points 0.29–0.64 back and lies 15–32° from the fingers (cosine 0.85–0.97); opened it points
// 0.0–0.27 forward, round the front of her hip, cosine 0.17–0.42.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';

for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model}: through the hold the thumb is spread from the fingers and points down and round her front, not back with them`, async () => {
    const r = await runReview(model, 60, { contact: true });
    const held = r.frames.filter(f => f.source >= 60 && f.source <= 88 && f.contactWeight > 0.999);
    assert.ok(held.length > 50, `measured ${held.length} held frames`);
    for (const f of held) for (const k of [0, 1] as const) {
      const d = f.thumbs[k];
      assert.ok(Number.isFinite(d.z), `${model} f${f.source.toFixed(0)} side ${k}: measured`);
      const dir = JSON.stringify(d.toArray().map(x => +x.toFixed(2)));
      assert.ok(d.z > -0.1, `${model} f${f.source.toFixed(0)} side ${k}: the thumb points ${(-d.z).toFixed(2)} back (${dir})`);
      assert.ok(d.dot(f.hands[k]) < 0.6, `${model} f${f.source.toFixed(0)} side ${k}: the thumb lies along the fingers (cosine ${d.dot(f.hands[k]).toFixed(2)}, ${dir})`);
      assert.ok(d.y < 0, `${model} f${f.source.toFixed(0)} side ${k}: the thumb points down`);
      // AKIMBO4 F23: "not back" alone let a thumb hanging straight down pass (Gene's right z is 0.00). It lies across the front of her
      // hip toward her middle: well off straight down (0.51–0.82 measured, round 5) and most of that inward (0.48–0.82).
      // AKIMBO5 F27: inward is against her side's own out in her upper body's frame, not by which side of the world's x her palm is on.
      const flat = Math.hypot(d.x, d.z), inward = -d.dot(f.outLocal[k]);
      assert.ok(flat > 0.4, `${model} f${f.source.toFixed(0)} side ${k}: the thumb hangs nearly straight down (${flat.toFixed(2)} off it, ${dir})`);
      assert.ok(inward > 0.3, `${model} f${f.source.toFixed(0)} side ${k}: the thumb does not lie in across her front (${inward.toFixed(2)}, ${dir})`);
    }
    r.close();
  });
}
