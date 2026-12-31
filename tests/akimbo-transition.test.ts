// Task AKIMBO review F1: while the contact comes in, the hand must not pass through her hip. On One the shipped envelope (f8–f50) blends
// from the clip's hand (still against her hip at f27) toward the waist, and a bone-space blend cuts through the hip: the palm goes
// 0.87 palm lengths inside her at f27, deeper than the clip itself (0.55). With the contact easing in from f30 (where the clip's hand is
// clear) it never goes deeper than the clip. This test fails on the snapshot and passes with the patch.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewFrame, type ReviewModel, type ReviewRun } from './helpers/akimbo-review-harness';

/** How far the palm's centre is outside her surface along her side (negative: inside), in palm lengths. */
const gap = (r: ReviewRun, f: ReviewFrame, k: 0 | 1) =>
  r.surfaceDistance(f.palms[k], f.out[k]) / r.palm;

for (const model of ['one', 'gene', 'mumi'] as ReviewModel[]) {
  test(`叉腰 on ${model}: on the way in, the contacting hand never goes deeper into her than the clip's own hand`, async () => {
    const contact = await runReview(model, 60, { contact: true });
    const plain = await runReview(model, 60, { contact: false });
    let worst = { gap: Infinity, source: 0, k: -1 }, deeper = { by: -Infinity, source: 0, k: -1, contact: 0, plain: 0 };
    for (const f of contact.frames) {
      if (!(f.contactWeight > 0.2) || f.source < 15 || f.source > 54) continue;
      const base = plain.frames[f.i];
      assert.ok(base && Math.abs(base.source - f.source) < 1e-6, `the plain run is recorded on the same frames (f${f.source})`);
      for (const k of [0, 1] as const) {
        const after = gap(contact, f, k), before = gap(plain, base, k);
        if (after < worst.gap) worst = { gap: after, source: f.source, k };
        // Only meaningful while the clip's own hand is in her: then the contact must not push it deeper. (Where the clip's hand is outside,
        // the contact is meant to bring it toward her waist, so getting closer is the point.)
        if (before < 0 && before - after > deeper.by) deeper = { by: before - after, source: f.source, k, contact: after, plain: before };
      }
    }
    assert.ok(Number.isFinite(worst.gap), 'the contact has frames coming in');
    // Wanted: no deeper than 0.12 palm (a hand's thickness is ~0.9 palm, so this is well outside the body), and never deeper than the
    // clip's own hand by more than 0.03 palm.
    assert.ok(worst.gap > -0.12, `${model}: the contacting palm is ${worst.gap.toFixed(3)} palm lengths inside her at f${worst.source.toFixed(1)} (side ${worst.k})`);
    assert.ok(deeper.by <= 0.03, `${model}: the contact puts the palm ${deeper.by.toFixed(3)} palm lengths deeper than the clip at f${deeper.source.toFixed(1)} (${deeper.contact.toFixed(3)} vs ${deeper.plain.toFixed(3)})`);
    await contact.close(); await plain.close();
  });
}
