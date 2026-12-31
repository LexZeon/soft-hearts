// AKIMBO7 F43(a) (test hardness): "the thumb is a C, not a straight stick" was not pinned. Forcing thumbWrap to always return
// THUMB_WRAP.least (30°) passed every model test. This reads the curl the fit really used (HandFit.distal for the thumb) through the hold
// on the three bundled models: every frame/side is at least 0.015 rad past the least bound (the measured minima are Gene left 0.5437 on
// the snapshot, Gene right 0.5410 with the strict round-8 thumb-wrap fix; `least` is 0.5236), so the mutation (0.5236 everywhere) fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { bodyContactFor } from '../shared/actions';
import { fitHand, type HandFit } from '../src/initiative/side-surface';
import { THUMB_WRAP } from '../src/initiative/thumb-wrap';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';

const [HOLD_FROM, HOLD_TO] = bodyContactFor('hands-on-hips')!.touches[0];
const PAST_LEAST = 0.015;
const scratch = new Vector3(), fit: HandFit = { a: 0, b: 0, c: 0, bends: [], distal: [] };

type Fitted = { anchor: { matrixWorld: Matrix4; updateWorldMatrix(a: boolean, b: boolean): void }; lower: { matrixWorld: Matrix4; updateWorldMatrix(a: boolean, b: boolean): void } | null;
  waist: Record<string, any>; sides: any[] };

for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model}: the thumb's own curl really curls past the least bound through the hold`, async () => {
    const curls: { at: number; side: string; curl: number }[] = [];
    const r = await runReview(model, 10, {
      contact: true, afterS: 0,
      probe: (f, _bone, _surface, clips) => {
        if (!(f.source >= HOLD_FROM && f.source <= HOLD_TO) || f.contactWeight < 0.999) return;
        const contact = bodyContactFor('hands-on-hips')!;
        const fitted = (clips.contact as unknown as { fits: Map<unknown, Fitted | string> }).fits.get(contact);
        if (!fitted || typeof fitted === 'string') return;
        fitted.anchor.updateWorldMatrix(true, false); fitted.lower?.updateWorldMatrix(true, false);
        const rel = fitted.lower ? new Matrix4().copy(fitted.anchor.matrixWorld).invert().multiply(fitted.lower.matrixWorld) : null;
        for (const side of fitted.sides) {
          const measured = fitted.waist[side.side];
          if (!measured) continue;
          const plane = fitHand(measured, rel, side.palm, (1 - 0.5) * side.palm, side.digits, fit, scratch);
          if (!plane) continue;
          const thumb = side.digits.find((d: any) => d.finger === 'thumb');
          if (!thumb) continue;
          const curl = plane.distal?.[side.digits.indexOf(thumb)];
          if (curl !== undefined) curls.push({ at: f.source, side: side.side, curl });
        }
      },
    });
    r.close();
    assert.ok(curls.length >= 8, `measured ${curls.length} thumb curls through the hold`);
    const least = curls.reduce((worst, x) => x.curl < worst.curl ? x : worst, curls[0]!);
    for (const { at, side, curl } of curls) {
      assert.ok(Number.isFinite(curl), `f${at.toFixed(0)} ${side}: the thumb's curl is measured`);
      assert.ok(curl >= THUMB_WRAP.least + PAST_LEAST,
        `f${at.toFixed(0)} ${side}: the thumb's curl is ${curl.toFixed(4)} rad, only ${(curl - THUMB_WRAP.least).toFixed(4)} past the least bound (a straight stick)`);
      assert.ok(curl <= THUMB_WRAP.most, `f${at.toFixed(0)} ${side}: ${curl.toFixed(4)} rad is past the most bound`);
    }
    assert.ok(least.curl >= THUMB_WRAP.least + PAST_LEAST, `the least curl of the hold is ${least.curl.toFixed(4)} rad`);
  });
}
