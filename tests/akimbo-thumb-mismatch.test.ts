// Review test (task AKIMBO3, F14): the plan records "when the two hands' thumbs do not match point for point, the thumb
// does not take part" (body-contact.ts, the AKIMBO2 §7 note). The code removes only the thumb with MORE points and keeps
// the shorter one, fitted against rows averaged from both hands — exactly the averaged-place read the note was meant to
// avoid, and the shorter thumb can still be the one that goes into her. A model whose two thumb chains differ (2 vs 3
// joints) is simulated here by hiding the left thumb's second joint from the bone lookup. Expected to FAIL on the snapshot
// (the left, 2-point thumb is still fitted).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion } from 'three';
import { runReview } from './helpers/akimbo-review-harness';
import { ON_BODY } from '../src/initiative/hand-rig';
import { BodyContactLayer } from '../src/initiative/body-contact';
import { contactBody } from '../src/unbound/window-mode/window-clips';
import { figureBone } from '../src/unbound/model/figure-bones';
import { bodyContactFor } from '../shared/actions';

test('F14: with two different thumb chains, neither thumb takes part', async () => {
  const r = await runReview('gene', 30, { contact: false, afterS: 0 });
  const contact = bodyContactFor('hands-on-hips')!;
  // One joint less on the left thumb: the left chain has 2 points, the right 3.
  const layer = new BodyContactLayer(r.mesh, { body: () => contactBody(r.mesh),
    find: names => (names.includes('左親指２') ? null : figureBone(r.mesh, names)) });
  layer.prepare([contact]);
  const fitted = (layer as unknown as { fits: Map<unknown, { sides: { side: string; digits: { finger: string; points: unknown[] }[] }[] } | string> }).fits.get(contact);
  assert.ok(fitted && typeof fitted !== 'string', `measured (${String(fitted)})`);
  for (const side of fitted.sides) {
    const thumb = side.digits.find(digit => digit.finger === 'thumb');
    assert.equal(thumb, undefined, `the ${side.side} thumb is still fitted with ${thumb?.points.length} averaged points`);
  }
  // AKIMBO4 F17: left out of the fit, it is left out of the opening too. Written on a frame of the hold, each thumb root is in its
  // resting shape (ON_BODY), not opened up to 50° with no surface check (it was 50.0° before the fix).
  layer.frame({ contact, frame: 70, weight: 1 });
  for (const [k, rig] of r.rigs.entries()) {
    const root = rig.joints.find(joint => joint.finger === 'thumb' && joint.index === 0);
    assert.ok(root, `side ${k}: a thumb root`);
    const [c, s] = ON_BODY.thumb[0];
    const resting = new Quaternion().setFromAxisAngle(root.spread, s * Math.PI / 180).multiply(new Quaternion().setFromAxisAngle(root.curl, c * Math.PI / 180));
    const turned = root.bone.quaternion.angleTo(resting) * 180 / Math.PI;
    assert.ok(turned < 5, `side ${k}: a thumb that took no part in the fit was written ${turned.toFixed(1)}° from its resting shape`);
  }
  layer.dispose();
  r.close();
});
