/**
 * A tap in the small window is answered with her eyes, head and upper body (on One
 * and Mumi the picked face alone could not be seen). Measured as it is seen: shares of her head's height, on every bundled model.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { tapAngles, tapGoals, tapReach, tapSide, tapTemper, type TapCharacter, type TapReach, type TapSpot } from '../shared/behaviors/touch-response/tap-move';
import { TAP_MOVE_KNOBS as K } from '../shared/behaviors/touch-response/tap-move-knobs';
import { TOUCH_FACE_IDS } from '../shared/behaviors/touch-response/interface';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { TapMove, layTap, type TapMoveGates } from '../src/unbound/window-mode/window-tap-move';
import { TAP_EYES, TouchFaceHold } from '../src/unbound/window-mode/window-touch-face';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { tapRun, TAP_SPOTS } from './helpers/window-tap-run';

const usual: TapCharacter = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
const cheek: TapSpot = { x: 0.3, y: -0.1, body: false, side: null }, shoulder: TapSpot = { x: 0.5, y: -0.9, body: true, side: 'left' };
const GO: TapMoveGates = { off: false, head: false, face: false, speaking: false, body: false };
const reach = tapReach(null, 1.6);

test('her character decides: usually toward the hand, a shy or restrained one draws away, a wince always does; never no answer', () => {
  assert.ok(tapTemper(usual, 'smile').toward > 0); assert.ok(tapTemper(null, null).toward > 0);
  assert.ok(tapTemper({ ...usual, shy: 90 }, 'smile').toward < 0); assert.ok(tapTemper({ ...usual, clingy: 90 }, 'wince').toward < 0);
  for (const shy of [0, 25, 50, 60, 75, 80, 100]) for (const restrained of [0, 50, 100]) assert.ok(Math.abs(tapTemper({ ...usual, shy, restrained }, 'smile').toward) >= K.towardLeast);
  assert.ok(tapTemper({ ...usual, lively: 100 }, 'smile').size > tapTemper({ ...usual, restrained: 100 }, 'smile').size);
  assert.ok(tapTemper({ ...usual, lively: 100 }, 'smile').pace > 1);
});

test('sizes are what is seen: heads of any shape move the same share, and no head is turned too far', () => {
  const small: TapReach = { headM: 0.2, forwardM: 0.1, upM: 0.15, waistM: 0.5 }, big: TapReach = { headM: 0.4, forwardM: 0.16, upM: 0.3, waistM: 0.4 };
  for (const r of [small, big]) {
    assert.ok(Math.abs(Math.sin(tapAngles(r).tilt(0.1)) * r.upM / r.headM - 0.1) < 1e-9);
    assert.ok(Math.abs(Math.sin(tapAngles(r).turn(0.1)) * r.forwardM / r.headM - 0.1) < 1e-9);
    assert.ok(tapAngles(r).turn(5) <= K.maxTurn && tapAngles(r).tilt(5) <= K.maxTilt && tapAngles(r).lean(5) <= K.maxLean);
  }
  for (const odd of [tapReach({ eyes: { y: NaN, z: NaN }, mouthDropM: 90, eyeSizeM: 0 }, NaN), tapReach({ eyes: { y: -3, z: 9 }, mouthDropM: NaN, eyeSizeM: 0 }, 1.6)])
    assert.ok(Object.values(odd).every(v => Number.isFinite(v) && v > 0), JSON.stringify(odd));
});

test('eyes to the place, head after them, the touched shoulder gives, all of it zero again within three seconds', () => {
  for (const face of [null, ...TOUCH_FACE_IDS]) for (const spot of [cheek, shoulder]) {
    const temper = tapTemper(usual, face), g = (t: number) => tapGoals(t, spot, tapSide(spot, 1), temper, face, reach);
    assert.ok(g(0.1).eyes.yaw > 0.2 && g(0.1).glance > 0.9, 'her eyes are on their way at once');
    assert.ok(Math.abs(g(0.5).head.yaw) + Math.abs(g(0.5).head.roll) > 0.15); assert.ok(Math.abs(g(face === 'drowsy' ? 1.5 : 1.2).eyes.yaw) < 0.01, 'then she looks at you');
    assert.equal(spot.body, Math.abs(g(0.25).torso.roll) > 0.02);
    const end = g(face === 'drowsy' ? 3.5 : 2.9); for (const v of [end.glance, end.face, ...Object.values(end.head), ...Object.values(end.torso)]) assert.ok(Math.abs(v) < 1e-6, `${face}: ${v}`);
  }
  assert.equal(tapSide({ x: 0.02, y: 0.5, body: false, side: null }, -1), -1); assert.equal(tapSide({ ...shoulder, x: -0.4 }, 1), 1, 'her left arm is on your right wherever it hangs');
});

test('it gives way: asleep or held nothing, a picked head motion keeps her head, a picked face her face, her clip her body, speaking is smaller', () => {
  const at = (gates: Partial<TapMoveGates>, t = 0.5) => { const m = new TapMove(); m.start(shoulder, usual); let f = null as ReturnType<TapMove['frame']>; for (let i = 0; i < t * 60; i++) f = m.frame(1 / 60, { ...GO, ...gates }, 'beam'); return { f, active: m.active }; };
  const full = at({}).f!;
  assert.ok(Math.abs(full.head.yaw) > 0.1 && Math.abs(full.torso.roll) > 0 && (full.slots.mouthSmile ?? 0) > 0.3);
  assert.deepEqual(at({ off: true }), { f: null, active: false });
  assert.deepEqual(at({ head: true }).f!.head, { pitch: 0, yaw: 0, roll: 0 }); assert.deepEqual(at({ body: true }).f!.torso, { pitch: 0, yaw: 0, roll: 0 });
  const owned = at({ face: true }).f!; assert.equal(owned.glance, 0); assert.deepEqual(owned.slots, {});
  const talking = at({ speaking: true }).f!; assert.ok(Math.abs(talking.head.yaw) < 0.7 * Math.abs(full.head.yaw)); assert.equal(talking.slots.mouthSmile, undefined, 'her mouth is the words\'');
  assert.ok(at({ speaking: true }, 1).f!.glance < 0.01, 'while she speaks her look is hers again after the glance');
});

test('a tap on her cheek is a pinch until you let go: it waits for the release; one that begins to be pinched stops', () => {
  const m = new TapMove(); m.start(cheek, usual);
  assert.equal(m.frame(1 / 60, { ...GO, pressed: true }, null), null); assert.ok(m.active); assert.ok(m.frame(1 / 60, GO, null)); assert.equal(m.frame(1 / 60, { ...GO, pressed: true }, null), null); assert.equal(m.active, false);
  const late = new TapMove(); late.start(cheek, usual); for (let i = 0; i < 30; i++) late.frame(1 / 60, { ...GO, pressed: true }, null);
  assert.equal(late.active, false, 'a cheek held on is no tap');
});

test('tapped again and again: each a little less, never nothing, whole again after a pause; hostile numbers change nothing', () => {
  const m = new TapMove(), sizes: number[] = [];
  for (let n = 0; n < 8; n++) { m.start(cheek, usual); let f = null as ReturnType<TapMove['frame']>; for (let i = 0; i < 30; i++) f = m.frame(1 / 60, GO, null); sizes.push(Math.abs(f!.head.yaw)); }
  assert.ok(sizes[1] < sizes[0] && sizes[7] >= K.againLeast * sizes[0] * 0.99, sizes.join());
  for (let i = 0; i < 400; i++) m.frame(1 / 60, GO, null);
  m.start(cheek, usual); let f = null as ReturnType<TapMove['frame']>; for (let i = 0; i < 30; i++) f = m.frame(1 / 60, GO, null);
  assert.ok(Math.abs(Math.abs(f!.head.yaw) - sizes[0]) < 1e-6);
  const odd = new TapMove(); odd.start({ ...cheek, x: NaN }, usual); assert.equal(odd.active, false);
  odd.start(cheek, { ...usual, shy: NaN }); assert.ok(Number.isFinite(odd.frame(NaN, GO, 'beam')!.head.yaw));
});

test('poked again in the middle of her: the same side, and her head does not go back first', () => {
  const m = new TapMove(), middle: TapSpot = { x: 0, y: 0, body: false, side: null }, yaw: number[] = [];
  for (let n = 0; n < 4; n++) { m.start(middle, usual); for (let i = 0; i < 30; i++) yaw.push(m.frame(1 / 60, GO, null)!.head.yaw); }
  const sign = Math.sign(yaw[29]); assert.ok(yaw.slice(10).every(v => v * sign > 0.4 * Math.abs(yaw[29])), yaw.map(v => v.toFixed(2)).join(' '));
});

test('laid on her face: only added, only slots her model has, and nothing at all without a tap (full screen)', () => {
  const stage = new WindowFace(); stage.attach(syntheticRig()); stage.setBlocks({ face: false, head: false, mouth: false }); stage.setMood(faceView({ primary: 'calm' }));
  const env = { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6 }, frame = stage.frame(1 / 60, env);
  assert.equal(layTap(frame, null, () => 1), frame); assert.equal(frame.quick, undefined);
  const m = new TapMove(); m.start(cheek, usual); let tap = null as ReturnType<TapMove['frame']>; for (let i = 0; i < 20; i++) tap = m.frame(1 / 60, GO, 'beam');
  const laid = layTap({ ...frame, expr: { ...frame.expr, mouthSmile: 0.9 } }, tap, slot => slot === 'browUp' ? null : 0.5);
  assert.equal(laid.expr.mouthSmile, 0.9, 'the larger stays'); assert.equal(laid.expr.browUp, frame.expr.browUp);
  assert.ok(Math.abs(laid.head.yaw - frame.head.yaw - tap!.head.yaw) < 1e-12);
});

test('her eyes: a tap closes them in at most one of four, and then opens them again while her smile goes on', () => {
  let now = 1_000; const hold = new TouchFaceHold(() => now), view = faceView({ primary: 'calm' }); let shut = 0;
  for (let n = 0; n < 12; n++) {
    let most = 0, last = 0, smile = 0; const v = { ...view, touchFace: touchFaceView(`t${n}`, 'click', n % 3 ? 'beam' : 'wince', now, 2_500, 'head') };
    for (let i = 0; i < 180; i++) { const f = hold.frame(1 / 60, v, { face: false, head: false }, false); most = Math.max(most, f.lids); if (i === 90) { last = f.lids; smile = f.smile; } now += 1000 / 60; }
    if (most > TAP_EYES.openLids + 0.03) shut++;
    assert.ok(last <= TAP_EYES.openLids + 0.03, `tap ${n}: open again after a second and a half (${last.toFixed(2)})`); if (n % 3) assert.ok(smile > 0.05);
  }
  assert.equal(shut, 3, 'twelve taps, three with her eyes closed');
});

for (const model of ['Gene', 'One', 'Mumi'] as const) test(`${model}: a tap anywhere is seen by 0.2 s, clear by 0.4 s, back at three seconds, and no frame jumps`, async () => {
  for (const spot of Object.keys(TAP_SPOTS) as (keyof typeof TAP_SPOTS)[]) for (const fps of spot === 'cheek' ? [60, 30] : [30]) {
    const run = await tapRun(model, spot, fps), name = `${model} ${spot} ${fps}`;
    assert.ok(run.at(0.2).eyes > (spot === 'top' ? 0.045 : 0.055), `${name}: ${run.at(0.2).eyes.toFixed(3)} of her head at 0.2 s`); assert.ok(run.at(0.4).eyes > (spot === 'top' ? 0.055 : 0.08), `${name}: ${run.at(0.4).eyes.toFixed(3)} at 0.4 s`);
    assert.ok(run.at(0.8).eyes < 0.2, `${name}: she does not look away from you (${run.at(0.8).eyes.toFixed(3)})`);
    assert.ok(run.at(3).eyes < 0.02 && run.at(3).crown < 0.02, `${name}: back (${run.at(3).eyes.toFixed(3)})`);
    assert.ok(run.step < (fps === 60 ? 0.5 : 0.9), `${name}: ${run.step.toFixed(2)} px in one frame`);
    if (spot === 'cheek') assert.ok(run.at(0.1).eyeYaw > 0.05, `${name}: her eyes go first (${run.at(0.1).eyeYaw.toFixed(3)})`);
  }
});

test('poked quickly four times, at 30 fps: every one goes on from what shows', async () => {
  const run = await tapRun('Gene', 'shoulder', 30, 'beam', [0, 0.35, 0.7, 1.05]);
  assert.ok(run.step < 0.9, `${run.step.toFixed(2)} px`);
});
