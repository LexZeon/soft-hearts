// 叉腰 (DeepSeek AKIMBO4 F19): the thumb is opened about the palm's normal (src/initiative/digit-shape.ts), taken from the rig's rest palm
// squared to its rest hand. A rig whose two lie along each other has no normal: the opening was then (0, 0, 0, cos 25°), |q| 0.906, not a
// rotation (written to the thumb root it scales and skews the bone). Now such a hand has no frame: no opening, no digit shapes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Matrix4, Vector3, type SkinnedMesh } from 'three';
import { digitShapes, handFrame, thumbOpening, thumbOpenTurn } from '../src/initiative/digit-shape';
import { ON_BODY, type HandRig } from '../src/initiative/hand-rig';

const DEG = Math.PI / 180;

test('a degenerate palm normal opens nothing: the turn is the identity, never a non-unit quaternion', () => {
  const flat = { restHand: new Vector3(0, 1, 0), restPalm: new Vector3(0, 2, 0) } as unknown as HandRig;
  const q = thumbOpenTurn(flat, 50);
  assert.ok(Math.abs(q.length() - 1) < 1e-9, `|q| = ${q.length().toFixed(4)}`);
  assert.ok(q.angleTo(q.clone().identity()) < 1e-9, 'no turn');
  // The ordinary hand still turns by what it was asked.
  const square = { restHand: new Vector3(0, 1, 0), restPalm: new Vector3(0, 0, 1) } as unknown as HandRig;
  const turned = thumbOpenTurn(square, 50);
  assert.ok(Math.abs(turned.length() - 1) < 1e-9 && Math.abs(turned.angleTo(turned.clone().identity()) - 50 * DEG) < 1e-9);
});

test('a hand with no palm normal gets no thumb opening and no digit shapes (handFrame has nothing to measure in)', () => {
  // A wrist and a thumb of three joints, at rest down the hand and a little across it (so a frame, had it one, would measure it).
  const at = [new Vector3(0, 0, 0), new Vector3(0.2, -0.3, 0), new Vector3(0.3, -0.6, 0), new Vector3(0.4, -0.9, 0)];
  const bones = at.map(() => new Bone()), inverses = at.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const mesh = { skeleton: { bones, boneInverses: inverses } } as unknown as SkinnedMesh;
  const joints = [1, 2, 3].map((b, index) => ({ finger: 'thumb', index, bone: bones[b], spread: new Vector3(0, 0, 1), curl: new Vector3(1, 0, 0) }));
  const rig = { side: 'left', wrist: bones[0], restHand: new Vector3(0, -1, 0), restPalm: new Vector3(0, 1, 0), joints } as unknown as HandRig;
  assert.equal(thumbOpening(mesh, rig, 1, 0.5, ON_BODY, () => null), 0);
  assert.deepEqual(digitShapes(mesh, rig, 1, 0.5, ON_BODY, () => null), []);
  // The same thumb on a hand with a palm normal is measured (the test would not see a frame that never measured anything).
  const square = { ...rig, restPalm: new Vector3(0, 0, 1) } as unknown as HandRig;
  assert.notEqual(thumbOpening(mesh, square, 1, 0.5, ON_BODY, () => null), 0);
  // AKIMBO5 F31 (DeepSeek): the other half, no hand direction (hand-rig.ts normalises a zero restHand when the hand's end sits on the
  // wrist; its palm then falls back to straight down, a good normal). Still no frame: A = H × P would be zero.
  const handless = { ...rig, restHand: new Vector3(0, 0, 0), restPalm: new Vector3(0, -1, 0) } as unknown as HandRig;
  assert.equal(thumbOpening(mesh, handless, 1, 0.5, ON_BODY, () => null), 0);
  assert.deepEqual(digitShapes(mesh, handless, 1, 0.5, ON_BODY, () => null), []);
  // Those two would also come out empty from a frame whose along and across are zero (every lever is zero), so the frame itself is
  // asked: none, rather than one that measures every joint at the same place.
  assert.equal(handFrame(mesh, handless, 1, 0.5), null);
  assert.notEqual(handFrame(mesh, square, 1, 0.5), null);
});
