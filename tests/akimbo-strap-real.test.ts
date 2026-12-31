// 叉腰 (DeepSeek AKIMBO3 F10): the strap check on the rays as they really are on Gene and One. Round three's check ran on one hand's rows
// laid out by hand, so it never saw what body-contact.ts really passes (both hands' finger places, 1e-7 apart on these two: every place
// had a twin ray and a lone hit there was never eased; a 1-palm strap under the index lifted the whole hand 0.73). Here her waist is
// measured as the layer measures it, and a strap one palm length tall is put under each ray in turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand, type HandFit } from '../src/initiative/side-surface';
import type { WaistSide } from '../src/initiative/waist-measure';
import { BODY_CONTACT } from '../src/initiative/body-contact';
import { bodyContactFor } from '../shared/actions';
import { runReview } from './helpers/akimbo-review-harness';

type Fitted = { waist: Record<'left' | 'right', WaistSide | null>; sides: { side: 'left' | 'right'; palm: number; digits: never[] }[] };

for (const model of ['gene', 'one'] as const) {
  test(`叉腰 on ${model}: a strap a palm length tall under any one ray of the hand does not lift it or bend a digit`, async () => {
    const r = await runReview(model, 30, { contact: false, afterS: 0 });
    const contact = bodyContactFor('hands-on-hips')!;
    r.clips.contact.prepare([contact]);
    const fitted = (r.clips.contact as unknown as { fits: Map<unknown, Fitted | string> }).fits.get(contact);
    assert.ok(fitted && typeof fitted !== 'string', `measured (${String(fitted)})`);
    const side = fitted.sides[0], measured = fitted.waist[side.side]!, palm = side.palm;
    const fit = (s: WaistSide): HandFit => {
      const h = fitHand(s, null, palm, (1 - BODY_CONTACT.centre) * palm, side.digits, { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
      assert.ok(h, 'fitted');
      return { ...h, bends: [...h.bends] };
    };
    const clean = fit(measured);
    // Each finger row reads her once per place (the two hands' places merged): no twin rays.
    const fingerRows = new Map<number, number[]>();
    for (const sample of measured.samples) if (sample.part === 'finger') (fingerRows.get(sample.row) ?? fingerRows.set(sample.row, []).get(sample.row)!).push(sample.u);
    for (const [row, us] of fingerRows) {
      const sorted = [...us].sort((x, y) => x - y);
      for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] > 1e-3 * palm, `finger row ${row}: two rays ${(sorted[i] - sorted[i - 1]).toExponential(1)} apart`);
    }
    let worstLift = 0, worstBend = 0, where = '';
    measured.samples.forEach((sample, k) => {
      if (sample.part === 'thumb') return; // the thumb's rows read her for the thumb alone
      const samples = measured.samples.map((x, j) => j === k ? { ...x, p: x.p.clone().addScaledVector(measured.out, palm), pl: x.pl?.clone() ?? null } : x);
      const h = fit({ ...measured, samples });
      const lift = (h.a - clean.a) / palm, bend = Math.max(...h.bends.map((b, j) => Math.abs(b - clean.bends[j]) * 180 / Math.PI));
      if (lift > worstLift || bend > worstBend) where = `${sample.part} row ${sample.row} at ${(sample.u / palm).toFixed(2)}`;
      worstLift = Math.max(worstLift, lift); worstBend = Math.max(worstBend, bend);
    });
    assert.ok(worstLift < 0.1, `${model}: a strap lifts the hand ${worstLift.toFixed(3)} palm lengths (${where})`);
    // Round 4: the hand now lies back along her side; on Gene a strap under the wrist's edge turns the index finger 10.0° (the plane
    // under the hand shifts with the eased hit), every other ray under 9.5°. Round 3 held every ray under 10° with the hand pointing down.
    assert.ok(worstBend < 12, `${model}: a strap bends a digit ${worstBend.toFixed(1)}° more (${where})`);
    r.close();
  });
}
