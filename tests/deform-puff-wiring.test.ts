/**
 * What feeds the soft layer's puff, and what the card says (docs/claude/2026-12-01-deform-puff.md), without the soft layer itself:
 *  - the face exclusive's virtual shape: a cheek-puff clip with no morph to write takes the mouth scope, eases in and out, waits for speech and
 *    ends like any face shape, and says what the shape is this frame (0 when nothing plays it); the morph tracks are exactly as before;
 *  - the card: a model without a cheekPuff shape is 「缺」 as today, and 「近似」 (ok, lighter) only when the soft layer is on and found the cheeks;
 *    the model's own shape is always first; only the cheek puff can be stood in for;
 *  - the mood feedback's chew (after the bite, on the mouth's own clock) and the face's pout reading are what the puff is given.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { HER_ACTIONS, HER_ACTION_SPECS, herActionSupport } from '../shared/actions/her-actions';
import { buildModelProfile } from '../shared/stage/model-profile';
import { JAPANESE_MORPHS, profileInput, toyModel } from './helpers/model-fixtures';
import { modelAdaptation } from '../shared/brain/model-adaptation';
import { FaceExclusive } from '../src/stage/face-exclusive';
import { composePuff, facePuff } from '../src/stage/deform/puff/puff-drive';
import { puffPlan, puffShapes } from '../src/stage/deform/puff/puff-action';
import { CHEW_RATE, EMPTY_CONTACT, MoodFeedback, type StageMoodState } from '../src/mood/mood-feedback';
import { WindowExpressions } from '../src/unbound/window-mode/window-expression';

const CHEEK = { times: [0, 9, 18, 35, 47, 55].map(f => f / 30), values: [0, 0.25, 0.9, 0.9, 0.15, 0] };
function face() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(Array.from({ length: 30 }, (_, i) => i * 0.1), 3));
  geometry.morphAttributes.position = [new Float32BufferAttribute(Array.from({ length: 30 }, (_, i) => i * 0.1 + (i % 3 === 2 ? 0.05 : 0)), 3)];
  return { geometry, morphTargetInfluences: [0] };
}
const request = (over: Record<string, unknown> = {}) => ({ id: 'a', scope: 'mouth' as const, key: 'k', duration: 55 / 30, tracks: [], virtual: [{ name: 'puff', ...CHEEK }], ...over });

test('a virtual shape takes the mouth, eases in and out with the clip, and says its value; nothing is written to a morph', () => {
  const mesh = face(), exclusive = new FaceExclusive(mesh), layers: { index: number; value: number }[] = [];
  assert.equal(exclusive.virtual('puff'), 0);
  assert.equal(exclusive.request(request()), true);
  assert.equal(exclusive.active('mouth'), true); assert.equal(exclusive.busy('mouth'), true);
  assert.equal(exclusive.request(request({ id: 'b' })), 'busy', 'one at a time, as any face shape');
  let peak = 0, last = 0, step = 0;
  for (let i = 0; i < 55 / 30 * 120 + 30; i++) {
    exclusive.frame(1 / 120, { key: 'k' }, mesh.morphTargetInfluences, layers);
    const value = exclusive.virtual('puff');
    assert.ok(value >= 0 && value <= 0.9 + 1e-9, `${value}`);
    peak = Math.max(peak, value); step = Math.max(step, Math.abs(value - last)); last = value;
  }
  assert.ok(peak > 0.8 && peak <= 0.9, `the clip's peak ${peak}`);
  assert.ok(step < 0.05, `no jump between frames (${step})`);
  assert.equal(exclusive.virtual('puff'), 0, 'over: nothing plays it'); assert.equal(exclusive.active('mouth'), false);
  assert.deepEqual(layers, [], 'no morph was written'); assert.deepEqual(mesh.morphTargetInfluences, [0]);
  assert.equal(exclusive.getState().ended?.how, 'completed');
});

test('a virtual shape yields to speech like any face shape (handed back over the scope\'s cancel time), is cut at once, and is refused when empty or malformed', () => {
  const mesh = face(), exclusive = new FaceExclusive(mesh);
  exclusive.request(request());
  for (let i = 0; i < 55; i++) exclusive.frame(1 / 60, { key: 'k' }, mesh.morphTargetInfluences, []);
  const held = exclusive.virtual('puff');
  assert.ok(held > 0.5);
  let last = held, step = 0;
  for (let i = 0; i < 40; i++) { exclusive.frame(1 / 60, { key: 'k', cancel: { mouth: 'speech' } }, mesh.morphTargetInfluences, []); const now = exclusive.virtual('puff'); step = Math.max(step, last - now); last = now; }
  assert.equal(last, 0); assert.ok(step < 0.2 * held, `eased away (${(step / held).toFixed(2)} of it in one frame)`);
  const cut = new FaceExclusive(face());
  cut.request(request({ id: 'c' })); for (let i = 0; i < 40; i++) cut.frame(1 / 60, { key: 'k' }, [0], []);
  assert.ok(cut.virtual('puff') > 0); cut.cut('hidden'); assert.equal(cut.virtual('puff'), 0, 'zero at once');
  const other = new FaceExclusive(face());
  for (const bad of [request({ id: 'd', virtual: [] }), request({ id: 'e', virtual: [{ name: '', times: [0, 1], values: [0, 1] }] }), request({ id: 'f', virtual: [{ name: 'puff', times: [1, 0], values: [0, 1] }] }),
    request({ id: 'g', virtual: [{ name: 'puff', times: [0, 99], values: [0, 1] }] }), request({ id: 'h', virtual: [{ name: 'puff', times: [0, 1], values: [0, NaN] }] })]) assert.equal(other.request(bad), 'empty');
  assert.equal(other.active('mouth'), false, 'a refused request holds nothing');
  assert.equal(other.request(request({ id: 'i', tracks: [{ index: 0, times: [0, 1], values: [0, 1] }], virtual: undefined, duration: 1 })), true, 'a morph-only request is exactly as before');
  assert.equal(other.virtual('puff'), 0);
});

test('the card: 缺 without the soft layer, 近似 with it, the model\'s own shape first, only the cheek puff can be stood in for', () => {
  assert.equal(HER_ACTION_SPECS['cheek-puff'].face!.soft, 'puff');
  for (const id of HER_ACTIONS) if (id !== 'cheek-puff') assert.equal(HER_ACTION_SPECS[id].face?.soft ?? null, null, id);
  // A pout action's own first key is also how far the pout is for the soft layer; no other face action drives it.
  for (const id of HER_ACTIONS) assert.equal(HER_ACTION_SPECS[id].face?.drives ?? null, id === 'pout' ? 'pout' : null, id);
  assert.equal(HER_ACTION_SPECS.pout.face!.morphs[0].track, 'mouthPucker', 'the key it reads is the pucker\'s');
  const plain = buildModelProfile(profileInput(toyModel())), shaped = buildModelProfile(profileInput(toyModel({ morphs: [...JAPANESE_MORPHS, { name: 'cheekPuff', region: 'cheeks', amount: 0.2 }] })));
  const without = herActionSupport(plain, {}, {}), withSoft = herActionSupport(plain, {}, {}, { puff: true }), soft: { puff?: boolean } = { puff: true };
  assert.equal(without['cheek-puff'].ok, false); assert.deepEqual(without['cheek-puff'].missing, ['鼓腮的表情（cheekPuff）'], 'as today: missing');
  assert.equal(withSoft['cheek-puff'].ok, true); assert.deepEqual(withSoft['cheek-puff'].missing, []);
  assert.equal(withSoft['cheek-puff'].approximate?.[0].lighter, true); assert.match(withSoft['cheek-puff'].approximate![0].using[0], /软层/);
  assert.equal(herActionSupport(plain, {}, {}, { puff: false })['cheek-puff'].ok, false, 'the layer off or no cheeks: still missing');
  const own = herActionSupport(shaped, {}, {}, soft);
  assert.equal(own['cheek-puff'].ok, true); assert.equal(own['cheek-puff'].approximate, undefined, 'the model\'s own shape: no approximation');
  for (const id of ['pout', 'wink', 'tongue-out'] as const) assert.deepEqual(withSoft[id].missing, without[id].missing, `${id}: the soft layer stands in for the cheek puff only`);
  assert.deepEqual(modelAdaptation(plain, {}, { puff: true }).actions['cheek-puff'], withSoft['cheek-puff'], 'the card\'s adaptation carries it');
  assert.equal(modelAdaptation(plain).actions['cheek-puff'].ok, false, 'and without it, as before');
});

test('her chew (after the bite) is given as how big and where in it, on the mouth\'s own clock; none when not eating', () => {
  const feedback = new MoodFeedback(), state: StageMoodState = { mood: '满足', phase: 'food-eating', expressive: true, face: 50, posture: 50, playful: 50, responding: true };
  const eating = { ...EMPTY_CONTACT, feeding: true, prepared: true }, frame = (on: boolean) => feedback.frame(1 / 60, on ? eating : EMPTY_CONTACT, on ? state : { ...state, phase: 'rua' });
  assert.equal(frame(false).chew, null, 'not eating: none');
  let last = 0, ended = -1;
  for (let i = 0; i < 120; i++) { const out = frame(true); if (out.chew) { assert.ok(out.chew.amount >= 0 && out.chew.amount <= 1 && out.chew.phase >= last); last = out.chew.phase; } }
  assert.ok(last > 0.5 * CHEW_RATE * 1.5, `the phase runs on the mouth's clock (${last})`);
  for (let i = 0; i < 240; i++) if (!frame(false).chew) { ended = i; break; }
  assert.ok(ended > 5, `it fades after the bite (${ended} frames), never cut`);
});

test('the pout\'s strength and the mouth\'s ease for speech are what the face hands the puff', () => {
  const expressions = new WindowExpressions();
  assert.equal(expressions.mouthFreeNow, 1);
  assert.equal(expressions.show('pout', { intensity: 1, holdS: 3 }, { shown: true, asleep: false, faceOwned: false }).ok, true);
  let pout = 0;
  for (let i = 0; i < 90; i++) pout = Math.max(pout, expressions.frame(1 / 60, false).face.pout);
  assert.ok(pout > 0.9, `the pout expression's own strength ${pout}`);
  for (let i = 0; i < 60; i++) expressions.frame(1 / 60, true);
  assert.ok(expressions.mouthFreeNow < 0.05, 'speaking: the mouth is not free');
  for (let i = 0; i < 90; i++) expressions.frame(1 / 60, false);
  assert.ok(expressions.mouthFreeNow > 0.95, 'and free again');
});

test('which action the puff follows: the cheek puff only where the model lacks it and the layer is ready; a pout only lends its strength; the clip\'s first key is what is read', () => {
  const cheek = HER_ACTION_SPECS['cheek-puff'].face!, pout = HER_ACTION_SPECS.pout.face!, wink = HER_ACTION_SPECS.wink.face!;
  assert.deepEqual(puffPlan(cheek, true, true), { soft: true, drive: 'puff' });
  assert.deepEqual(puffPlan(cheek, true, false), { soft: false, drive: null }, 'the layer or the puff off, or no cheeks: as today');
  assert.deepEqual(puffPlan(cheek, false, true), { soft: false, drive: null }, 'the model has the shape: it plays its own, nothing is added');
  assert.deepEqual(puffPlan(pout, false, true), { soft: false, drive: 'pout' }, 'a pout lends its strength');
  assert.deepEqual(puffPlan(pout, true, true), { soft: false, drive: 'pout' }, 'and is never stood in for');
  assert.deepEqual(puffPlan(pout, false, false), { soft: false, drive: null });
  assert.deepEqual(puffPlan(wink, true, true), { soft: false, drive: null }, 'no other face action');
  const keys = new Map([['cheekPuff', { times: [0, 1], values: [0, 0.9] }], ['mouthPucker', { times: [0, 2], values: [0, 0.8] }]]);
  assert.deepEqual(puffShapes({ soft: true, drive: 'puff' }, 'cheekPuff', keys), [{ name: 'puff', times: [0, 1], values: [0, 0.9] }]);
  assert.deepEqual(puffShapes({ soft: false, drive: 'pout' }, 'mouthPucker', keys), [{ name: 'pout', times: [0, 2], values: [0, 0.8] }]);
  assert.deepEqual(puffShapes({ soft: false, drive: null }, 'cheekPuff', keys), [], 'no drive, no shape');
  assert.deepEqual(puffShapes({ soft: true, drive: 'puff' }, 'nothing', keys), [], 'a clip without that key');
});

test('what the face hands over and what a frame is given: the stronger pout, the chew, the ease; nothing when nothing is asked', () => {
  assert.deepEqual(facePuff([0.2, 0.6], { amount: 0.5, phase: 1.5 }, 0.8), { pout: 0.6, chew: { amount: 0.5, phase: 1.5 }, free: 0.8 });
  assert.deepEqual(facePuff([], undefined, NaN), { pout: 0, chew: null, free: 0 }, 'nothing, and a broken ease is no ease');
  assert.deepEqual(facePuff([5, -2, NaN], undefined, 3), { pout: 1, chew: null, free: 1 });
  assert.equal(composePuff(null, 0, 0), null);
  assert.deepEqual(composePuff(null, 0.5, 0), { action: 0.5, pout: 0, chew: null, free: 1 });
  assert.deepEqual(composePuff(null, 0, 0.7), { action: 0, pout: 0.7, chew: null, free: 1 }, 'a pout action');
  assert.equal(composePuff({ pout: 0.3, chew: null, free: 1 }, 0, 0.7)!.pout, 0.7, 'the stronger of the expression and the action');
  assert.equal(composePuff({ pout: 0.9, chew: null, free: 1 }, 0, 0.7)!.pout, 0.9);
  assert.equal(composePuff({ pout: 0, chew: null, free: 0.2 }, 0.4, 0)!.free, 0.2, 'speech\'s ease comes through');
  assert.deepEqual(composePuff({ pout: 0, chew: { amount: 1, phase: 0.5 }, free: 1 }, 0, 0)!.chew, { amount: 1, phase: 0.5 });
});
