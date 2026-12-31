// 叉腰 round five (src/initiative/finger-group.ts): on the bundled models as the layer really measures them, the four fingers lie
// together at the knuckle. Before round five each rested on its own and the hand opened into a fan (One: index −12°, little finger 35°,
// a 47° spread, a claw in three-quarter view); now none curls more than about 26° past the least curled (closer left One's
// little fingertip in the air, akimbo-fingers.test.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand } from '../src/initiative/side-surface';
import type { WaistSide } from '../src/initiative/waist-measure';
import type { DigitShape } from '../src/initiative/digit-shape';
import { BODY_CONTACT } from '../src/initiative/body-contact';
import { bodyContactFor } from '../shared/actions';
import { runReview, type ReviewModel } from './helpers/akimbo-review-harness';

type Fitted = { waist: Record<'left' | 'right', WaistSide | null>; sides: { side: 'left' | 'right'; palm: number; digits: (DigitShape | number)[] }[] };
const DEG = Math.PI / 180;

for (const model of ['gene', 'mumi', 'one'] as ReviewModel[]) {
  test(`叉腰 on ${model}: the four fingers lie together at the knuckle (none curls far past the least curled)`, async () => {
    const r = await runReview(model, 30, { contact: false, afterS: 0 });
    const contact = bodyContactFor('hands-on-hips')!;
    r.clips.contact.prepare([contact]);
    const fitted = (r.clips.contact as unknown as { fits: Map<unknown, Fitted | string> }).fits.get(contact);
    assert.ok(fitted && typeof fitted !== 'string', `measured (${String(fitted)})`);
    for (const side of fitted.sides) {
      const measured = fitted.waist[side.side];
      assert.ok(measured, `${side.side} measured`);
      const h = fitHand(measured, null, side.palm, (1 - BODY_CONTACT.centre) * side.palm, side.digits as never[], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
      assert.ok(h, 'fitted');
      const turns = side.digits.map((d, j) => ({ d, t: h.bends[j] })).filter(x => typeof x.d !== 'number' && x.d.finger !== 'thumb').map(x => x.t);
      assert.equal(turns.length, 4, `${model} ${side.side}: four fingers`);
      const spread = Math.max(...turns) - Math.min(...turns);
      assert.ok(spread < 28 * DEG, `${model} ${side.side}: the fingers ${(spread / DEG).toFixed(1)}° apart at the knuckle (${turns.map(t => (t / DEG).toFixed(0)).join(', ')})`);
    }
    r.close();
  });
}
