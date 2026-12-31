/**
 * I-292: how she stands, on the real window frame loop (scripts/dev/i292-standing/loop.ts: listening, small things, face, liveliness, body, in the
 * stage's order) on the three bundled models. Behind its switch: off, nothing of it reaches her body.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Bone, Quaternion, type SkinnedMesh } from 'three';
import { setStanceOn, NO_STANCE, STANCE_KNOBS, type StanceFrame } from '../shared/behaviors/stance';
import { standRun } from '../scripts/dev/i292-standing/run';
import { CHARACTERS, CHAT, STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import { STAND_TRACKED, type StandFrame, type StandScript } from '../scripts/dev/i292-standing/loop';
import { straight } from '../scripts/dev/i292-standing/stats';
import { LimbResidual } from '../src/unbound/limb-residual';
import { stancePhase, withStance } from '../src/unbound/window-mode/window-stance';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import type { ListenModel } from './helpers/window-listen-run';

const DEG = 180 / Math.PI;
afterEach(() => setStanceOn(null));
const run = async (model: ListenModel, fps: number, script: StandScript, on: boolean) => { setStanceOn(on); try { return await standRun(model, fps, script); } finally { setStanceOn(null); } };
/** R29's unexpected step (deg) per tracked bone. */
function unexpected(frames: readonly StandFrame[]): number[] {
  const s = new Quaternion(), l = new Quaternion(), inv = new Quaternion(), top = frames[0].turns.map(() => 0);
  for (let i = 2; i < frames.length; i++) for (let b = 0; b < top.length; b++) {
    s.copy(frames[i].turns[b]).multiply(inv.copy(frames[i - 1].turns[b]).invert()); l.copy(frames[i - 1].turns[b]).multiply(inv.copy(frames[i - 2].turns[b]).invert());
    top[b] = Math.max(top[b], s.angleTo(l) * DEG);
  }
  return top;
}
const talk: StandScript = { ...CHAT, seconds: 30 };

for (const [model, fps] of [['gene', 60], ['gene', 30], ['mumi', 60], ['mumi', 30], ['one', 60], ['one', 30]] as const) test(`${model}, ${fps} fps: a talk without a jump, never straight, her feet planted, her look on you`, async () => {
  const on = await run(model, fps, talk, true), off = await run(model, fps, talk, false);
  const a = unexpected(on), b = unexpected(off), floor = fps === 60 ? 0.15 : 0.6;
  a.forEach((v, i) => assert.ok(v <= Math.max(1.25 * b[i], floor), `${STAND_TRACKED[i]}: ${v.toFixed(3)}° (now ${b[i].toFixed(3)}°)`));
  const settled = (frames: StandFrame[]) => frames.filter(f => f.t > 2.5);
  const share = (frames: StandFrame[]) => settled(frames).filter(straight).length / settled(frames).length;
  assert.ok(share(on) < 0.05 && share(off) > 0.15, `straight ${share(on).toFixed(2)}, now ${share(off).toFixed(2)}`);
  const high = (frames: StandFrame[]) => Math.max(...frames.map(f => Math.abs(f.pelvisTilt)));
  assert.ok(high(on) > 4 && high(off) < 2, 'one hip is higher than the other');
  // Balance: the middle of her hips comes over the ankle that carries her, not past it (the idle's own small sway may add a hair).
  const past = Math.max(...settled(on).map(f => Math.abs(f.hipX) / (Math.abs(f.feet[0] - f.feet[3]) / 2)));
  assert.ok(past < 1.15, `her hips went ${past.toFixed(2)} of the way to her ankle`);
  // Her look: where her eye points stays within 2.5° of where it points without her stance, whatever her body does.
  const eye = on.map((f, i) => Math.hypot(f.eyeYaw - off[i].eyeYaw, f.eyePitch - off[i].eyePitch)).slice(2.5 * fps).filter(Number.isFinite).sort((x, y) => x - y);
  if (eye.length) assert.ok(eye[Math.floor(eye.length * 0.95)] < 2.5, `her eyes left you by ${eye[Math.floor(eye.length * 0.95)].toFixed(2)}°`);
  // A foot moves only as a step: at most one is off its spot at a time, and between steps neither slides.
  for (let i = 1; i < on.length; i++) { const moved = [0, 1].filter(s => Math.hypot(on[i].feet[s * 3] - on[i - 1].feet[s * 3], on[i].feet[s * 3 + 2] - on[i - 1].feet[s * 3 + 2]) > 0.05); assert.ok(moved.length < 2, `both feet moved at ${on[i].t}`); }
});

test('the deepest stance still comes to rest over the ankle: her feet are measured where she stands, not in her bind pose', async () => {
  setStanceOn(true);
  const frames = (await standRun('gene', 30, { ...STAND_SCENES.quiet, seconds: 45 }, { dispositions: CHARACTERS.lively.dispositions })).filter(f => f.t > 2.5);
  const past = Math.max(...frames.map(f => Math.abs(f.hipX) / (Math.abs(f.feet[0] - f.feet[3]) / 2)));
  assert.ok(past > 0.7 && past < 1.12, `${past.toFixed(2)} of the way`);
});

test('60 and 30 fps stand the same way', async () => {
  const a = await run('gene', 60, talk, true), b = await run('gene', 30, talk, true);
  for (const key of ['hipX', 'pelvisTilt', 'shoulderTilt', 'kneeL', 'kneeR'] as const) {
    let far = 0; b.forEach((f, i) => { const near = [-2, -1, 0, 1, 2].map(d => a[i * 2 + d]?.[key]).filter(x => x !== undefined); far = Math.max(far, f[key] - Math.max(...near), Math.min(...near) - f[key]); });
    assert.ok(far < 1.2, `${key} differs by ${far.toFixed(2)}`);
  }
});

test('one owner of her weight: with her stance on, no other layer shifts her hips', async () => {
  const on = (await run('gene', 30, { ...STAND_SCENES.quiet, seconds: 90 }, true)).filter(f => f.t > 1.5), off = await run('gene', 30, { ...STAND_SCENES.quiet, seconds: 90 }, false);
  assert.ok(off.some(f => Math.abs(f.goals.lateral) > 0.005), 'without it the performance layer shifts her weight on a timer');
  const left = Math.max(...on.map(f => Math.abs(f.goals.lateral)));
  assert.ok(left < 0.0008, `with it that shift is gone, not added (only the hair her hips follow her head by is left): ${left}`);
  assert.ok(new Set(on.map(f => f.why!.t)).size >= 2 && on.every(f => ['start', 'tired'].includes(f.why!.why)), 'her own idle pausing is not you talking');
});

for (const [who, owner] of [['a pull', { pulled: [[4, 7]] as const }], ['a held hand', { handHeld: [[4, 7]] as const }]] as const) test(`${who} takes all of it, eased, and her feet do not step for it`, async () => {
  const script = { ...STAND_SCENES.quiet, seconds: 9, ...owner };
  const on = await run('gene', 60, script, true), off = await run('gene', 60, script, false), a = unexpected(on.filter(f => f.t > 1.5)), b = unexpected(off.filter(f => f.t > 1.5));
  a.forEach((v, i) => assert.ok(v <= Math.max(1.25 * b[i], 0.15), `${STAND_TRACKED[i]}: ${v.toFixed(3)}°`));
  const at = (t: number) => on.find(f => f.t >= t)!;
  assert.ok(Math.abs(at(3.9).pelvisTilt) > 3 && Math.abs(at(6.5).pelvisTilt) < 1.6, 'level hips while you hold her');
  at(6.5).feet.forEach((v, k) => { if (k % 3 !== 1) assert.ok(Math.abs(v - at(3.9).feet[k]) < 1, 'her feet stayed'); });
});

test('a gesture of hers plays: she stands as she stood, and changes legs only after it', async () => {
  const on = await run('gene', 30, { ...STAND_SCENES.quiet, seconds: 60, performing: [[3, 50]] }, true);
  assert.ok(on.filter(f => f.t < 50).every(f => (f.why?.why ?? 'start') === 'start'), 'nothing new starts under it');
  assert.ok(on.at(-1)!.why!.why === 'tired' && on.at(-1)!.why!.t >= 50, 'the change that was due comes after');
});

test('switched off, her goals are the very objects they were', () => {
  const targets = { ...REST_TARGETS };
  assert.equal(withStance(targets, NO_STANCE), targets); assert.equal(withStance(targets, null), targets);
  const half: StanceFrame = { ...NO_STANCE, on: 1, waist: { pitch: 0, yaw: 0, roll: 0.1 }, hips: { pitch: 0, yaw: 0, roll: -0.1 } };
  const laid = withStance(targets, half);
  assert.equal(laid.eyes, targets.eyes, 'no look asked for: none made up'); assert.equal(laid.hands, undefined); assert.equal(laid.expr, undefined);
  assert.equal(laid.hips!.roll, -0.1);
  assert.deepEqual([stancePhase({ speaking: true, thinking: true, preparing: true, listening: true }), stancePhase({ speaking: false, thinking: false, preparing: true, listening: true }), stancePhase({ speaking: false, thinking: false, preparing: false, listening: true }),
    stancePhase({ speaking: false, thinking: false, preparing: false, listening: false })], ['speaking', 'thinking', 'listening', 'quiet']);
  assert.equal(STANCE_KNOBS.enabled, false);
});

test('a model without the upper chest bone gets no half a curve', () => {
  const bones = (names: string[]) => names.map(name => Object.assign(new Bone(), { name }));
  const body = (names: string[]) => { const list = bones(names); list.slice(1).forEach((b, i) => list[i].add(b)); return new LimbResidual({ skeleton: { bones: list } } as unknown as SkinnedMesh); };
  assert.ok(!body(['下半身', '上半身']).bones.includes('上半身'));
  assert.deepEqual(body(['上半身', '上半身2']).bones, [], 'nor one over hips she has not got');
  assert.deepEqual(body(['下半身', '上半身', '上半身2']).bones, ['下半身', '上半身', '上半身2']);
});
