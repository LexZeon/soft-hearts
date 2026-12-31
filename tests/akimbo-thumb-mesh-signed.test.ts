// AKIMBO7 F40 (test hardness, AKIMBO8): the thumb's own mesh was never checked *signed*. tests/helpers/hand-gap.ts gave each part's nearest
// vertex's unsigned distance (0.002 on Gene's right thumb, "touching"), and akimbo-hand-under allows up to 0.1 palm under her clothes, so
// Gene's right thumb (骨 右親指２) could put 2 of its 399 vertices 0.0178 palm lengths inside her coat at f90 with every shipped test green.
//
// After the round-8 thumb-wrap fix (AKIMBO8 F38) the measured worst is much smaller: Gene -0.0028 (30 fps, f92R), -0.0020 (10 fps,
// f90R), Mumi +0.127, One +0.035 (30 fps). The bound is -0.01 palm lengths: past the measured worst (with room for the coat's own variation), not an old boundary being
// relaxed (there was no signed bound before); it catches a regression deeper than the coat-hem tuck the bundled Gene shows. The hold is
// measured at 10 and 30 fps, every rendered frame (10) or every third (30), so the whole hold is covered.
//
// This test needs the F38 thumb-wrap fix before it: on the snapshot Gene's signed worst is -0.0128 (f61R at 30 fps), which is deeper
// than the -0.01 bound; with F38 it is -0.0028. (The F38 fix is in thumb-wrap.ts.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';
import { bodyContactFor } from '../shared/actions';
import { figureMesh, handGaps } from './helpers/hand-gap';

const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];
/** Palm lengths; the measured worst is Gene's -0.0028 at 30 fps (f92R, AKIMBO8). */
const THUMB_MESH = -0.01;

for (const fps of [30, 10]) for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model} at ${fps} fps: the thumb's own mesh stays out of her through the hold (signed)`, async () => {
    const every = Math.max(1, Math.round(fps / 10));
    const seen: { at: number; side: 0 | 1; signed: number; count: number }[] = [];
    const r = await runReview(model, fps, {
      contact: true,
      surfaceAt: f => f.source >= HOLD_FROM && f.source <= HOLD_TO && f.i % every === 0 && f.contactWeight > 0.999,
      probe: (f, bone) => {
        if (!f.surface) return;
        const gaps = handGaps(figureMesh(bone('上半身')), { outward: f.out, signed: ['thumb'] });
        for (const side of [0, 1] as const) seen.push({ at: f.source, side, signed: gaps[side].thumb.signed, count: gaps[side].thumb.count });
      },
    });
    const palm = r.palm;
    r.close();
    assert.ok(seen.length >= 8, `measured ${seen.length} thumb meshes of the hold`);
    for (const { at, side, signed, count } of seen) {
      assert.ok(count > 20, `f${at.toFixed(0)} ${side ? 'right' : 'left'}: the thumb's mesh found (${count} vertices)`);
      assert.ok(Number.isFinite(signed), `f${at.toFixed(0)} ${side ? 'right' : 'left'}: signed distance measured`);
      assert.ok(signed / palm >= THUMB_MESH,
        `f${at.toFixed(0)} ${side ? 'right' : 'left'}: the thumb's own mesh is ${(-signed / palm).toFixed(4)} palm lengths inside her (allowed ${-THUMB_MESH})`);
    }
  });
}
