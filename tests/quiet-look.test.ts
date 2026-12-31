/**
 * How she sits beside you by her own mark (I-233, I-309): a little aside at her own thing, now and then a look at you, her eyes first.
 * The window's own face at 30 fps, and the real frame loop on the three bundled models at 30 and 60 fps, before and after.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { quietDrive, QUIET_DRIVE_BASE, QUIET_LOOK_KNOBS } from '../shared/behaviors/quiet-look';
import type { HerLifeActivity } from '../shared/stage/her-life';
import type { MoodView } from '../shared/mood';
import { EMPTY_CONTACT } from '../src/mood';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { WindowHeldLooks } from '../src/unbound/window-mode/window-held-looks';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { dispositionsOf } from '../scripts/dev/i263-hurt/scenes';
import { QUIET_MODELS, quietScript, type QuietModel } from '../scripts/dev/i233-quiet/scenes';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { standRun } from '../scripts/dev/i292-standing/run';
import { herView, type Her } from './helpers/mood-body-view';
import { syntheticRig } from './helpers/window-face-fixture';

const DEG = 180 / Math.PI, env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
const quietOf = (her: Her = {}, activity: HerLifeActivity = 'daydream', on = true): MoodView =>
  ({ ...herView(her), herLife: { activity, since: 1, until: 9e15, source: 'rule', lookUp: null }, ...(on ? { beside: { since: 1 } } : {}) }) as unknown as MoodView;
function player(view: MoodView, rig: Partial<WindowFaceRig> = {}) {
  const face = new WindowFace();
  Object.assign(face, { held: new WindowHeldLooks(() => 0.5) }); // the same chances every run
  face.attach(syntheticRig(rig)); face.setMood(view);
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}, each?: (f: WindowFaceFrame) => void) => {
    let out!: WindowFaceFrame;
    for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) { out = face.frame(1 / 30, { ...env, ...extra }); each?.(out); }
    return out;
  };
  return { face, run, looking: () => face.held.quiet.state?.looking === true };
}
const aside = (f: WindowFaceFrame) => Math.abs(f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw) * DEG;

test('no agreement: not one number of her face or body is touched, whatever she is at', () => {
  for (const activity of ['daydream', 'humming', 'thinking', 'company'] as const) {
    const a = player(quietOf({}, activity, false)), b = player(quietOf({}, activity, false));
    (b.face.held.quiet as unknown as { apply: () => void }).apply = () => {};
    for (let i = 0; i < 90; i++) assert.deepEqual(a.run(0.03), b.run(0.03));
    assert.equal(a.face.held.quiet.state, null); assert.ok(!('gazeRecenter' in a.run(0.03)) && !('idleRate' in a.run(0.03)));
  }
});

test('with it she settles aside and lets you be; then her eyes come first, her head after them, with a small smile, and go back', () => {
  const p = player(quietOf());
  const settled = p.run(8);
  assert.ok(aside(settled) > 15 && aside(settled) < 40, `${aside(settled)}`); assert.ok(settled.gaze.pull < 0.05, 'she does not follow you with her eyes');
  const smile = settled.expr.mouthSmile ?? 0;
  while (!p.looking()) p.run(0.03);
  // Where her eyes point against your side of her own turn: 1 = still aside, 0 = at you.
  let eyes = -1, head = -1, t = 0; const start = aside(p.run(0.03));
  p.run(4, {}, f => { t += 1 / 30; if (eyes < 0 && f.gaze.pull > 0.5) eyes = t; if (head < 0 && aside(f) < 0.6 * start) head = t; });
  assert.ok(eyes > 0 && head > eyes + 0.1, `eyes ${eyes} s, head ${head} s`);
  assert.ok((p.run(0.03).expr.mouthSmile ?? 0) > smile + 0.1);
  while (p.looking()) p.run(0.03);
  const back = p.run(4); assert.ok(back.gaze.pull < 0.1 && aside(back) > 15);
});

test('her mood and her card decide how: at her own usual the knobs, whoever she is; close or missing you looks more, sleepy less, tense shorter and without the smile', () => {
  const drive = (her: Her = {}, weights = {}) => quietDrive(herView(her), weights);
  for (const her of [{}, { baseline: { O: 80, C: 20, N: 30 } }]) { const d = drive(her); for (const k of Object.keys(QUIET_DRIVE_BASE) as (keyof typeof d)[]) assert.ok(Math.abs(d[k] - QUIET_DRIVE_BASE[k]) < 1e-9, k); }
  const usual = drive(), close = drive({ values: { O: 90 } }), missing = drive({ M: 85 }), sleepy = drive({ A: 0.9 }), tense = drive({ values: { C: 90 } }), lively = drive({ values: { N: 90 } });
  assert.ok(close.every < 0.75 * usual.every && close.aside < 0.85 * usual.aside && close.smile > 1.1 * usual.smile);
  assert.ok(missing.every < 0.75 * usual.every && missing.hold > 1.15 * usual.hold);
  assert.ok(sleepy.every > 1.3 * usual.every && sleepy.pace < 0.8 && sleepy.lids > 0.1);
  assert.ok(tense.every < usual.every && tense.hold < 0.85 * usual.hold && tense.smile < 0.6);
  assert.ok(lively.pace > 1.1);
  const warm = drive({}, { close: 1.8, comfortable: 1.5 }), wary = drive({}, { cautious: 1.9 }), playful = drive({}, { playful: 1.9 });
  assert.ok(warm.every < 0.8 * usual.every && wary.every > 1.2 * usual.every && wary.aside > 1.15 && playful.tilt > 1.4);
  // And all the way to the window: ten minutes of each, how often she looks.
  const looks = (view: MoodView) => { const p = player(view); let n = 0, was = false; p.run(600, {}, () => { const now = p.looking(); if (now && !was) n++; was = now; }); return n; };
  const n = [looks(quietOf({ A: 0.9 })), looks(quietOf()), looks(quietOf({ values: { O: 90 }, M: 80 }))];
  assert.ok(n[0]! < n[1]! && n[1]! < n[2]! && n[2]! <= 600 / QUIET_LOOK_KNOBS.look.everyRange[0], n.join(' < '));
});

test('you come first: a hand on her, her words and a pull bring her round softly, and she settles again after; the end of it leaves softly', () => {
  const turned = (extra: Partial<WindowFaceEnv>, touch = false) => {
    const p = player(quietOf()); p.run(8); if (touch) p.face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1 });
    return aside(p.run(2, extra));
  };
  const before = aside(player(quietOf()).run(10));
  assert.ok(turned({ speaking: true, voiced: true }) < 0.5 * before); assert.ok(turned({}, true) < 0.6 * before); assert.ok(turned({ adjusting: true }) < 2);
  const p = player(quietOf()); let last = aside(p.run(8)), step = 0;
  p.face.setMood(quietOf({}, 'company', false));
  p.run(8, {}, f => { step = Math.max(step, Math.abs(aside(f) - last)); last = aside(f); });
  assert.ok(step < 2 && p.face.held.quiet.state === null, `largest step ${step}`);
  const asleep = player({ ...quietOf(), fatigue: { ...quietOf().fatigue, sleeping: true, phase: 'asleep' } } as unknown as MoodView); asleep.run(5); assert.equal(asleep.face.held.quiet.state, null);
});

test('a model without eye bones or a smile says it with her head', () => {
  const p = player(quietOf(), { slots: { a: 1, blink: 8 } });
  const settled = aside(p.run(8, { eyes: false })); assert.ok(settled > 18);
  while (!p.looking()) p.run(0.03, { eyes: false });
  assert.ok(aside(p.run(3, { eyes: false })) < 0.5 * settled);
});

// ---------------------------------------------------------------- the whole body, the real frame loop

const at = new Map<string, Promise<StandFrame[]>>();
const played = (model: QuietModel, on: boolean, fps: number) => {
  const key = `${model}/${on}/${fps}`;
  if (!at.has(key)) at.set(key, standRun(model, fps, quietScript(model, on, {}, 2, { seconds: 26 }), { dispositions: dispositionsOf(model), characterId: `i233-${model}` }));
  return at.get(key)!;
};
const mean = (f: readonly StandFrame[], key: 'headYaw' | 'chestYaw', from: number, to: number) => { const w = f.filter(x => x.t >= from && x.t < to); return w.reduce((s, x) => s + x[key], 0) / w.length; };
/** Fastest turn of her head (°/s) and its largest change from one frame to the next (°/s): a jump shows as the second. */
const motion = (f: readonly StandFrame[], fps: number) => {
  let most = 0, jump = 0, was: number | null = null;
  for (let i = 1; i < f.length; i++) if (f[i]!.t > 1.9) { const v = Math.hypot(f[i]!.headYaw - f[i - 1]!.headYaw, f[i]!.headPitch - f[i - 1]!.headPitch) * fps; most = Math.max(most, v); if (was !== null) jump = Math.max(jump, Math.abs(v - was)); was = v; }
  return { most, jump };
};

for (const model of QUIET_MODELS) test(`${model}: the whole of her turns aside and comes back without a jump, the same at 30 and 60 fps, and her feet stay`, async () => {
  const [usual, slow, fast] = [await played(model, false, 30), await played(model, true, 30), await played(model, true, 60)];
  const moved = Math.abs(mean(slow, 'headYaw', 6, 11) - mean(usual, 'headYaw', 0, 1.9));
  assert.ok(moved > 12, `turned ${moved}°`); assert.ok(Math.abs(mean(slow, 'chestYaw', 6, 11)) > 5, 'her upper body too');
  assert.ok(Math.abs(mean(slow, 'headYaw', 6, 11) - mean(fast, 'headYaw', 6, 11)) < 2.5);
  const a = motion(slow, 30), b = motion(fast, 60);
  assert.ok(a.most < 60 && b.most < 60 && a.jump < 8 && b.jump < 4.5, JSON.stringify([a, b]));
  let feet = 0; for (const f of slow) f.feet.forEach((v, i) => { feet = Math.max(feet, Math.abs(v - slow[0]!.feet[i]!)); });
  let own = 0; for (const f of usual) f.feet.forEach((v, i) => { own = Math.max(own, Math.abs(v - usual[0]!.feet[i]!)); });
  assert.ok(feet < own + 3, `feet ${feet} mm (${own} without)`);
});
