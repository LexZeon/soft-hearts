// c635, her body (docs/claude/2026-12-24-review-c634-636-body.md): falling asleep over a change of model and under a hand, on the three bundled
// models and an odd one, in the window's real frame loop at 60 and 30 fps; nothing of the last body or of a hidden minute left on her.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, MeshBasicMaterial, PerspectiveCamera, Skeleton, SkinnedMesh } from 'three';
import { REST_CHANNELS, backChannels, leanChannels, nuzzleAt, type CloseChannels, type CloseMomentPlan } from '../shared/unbound/close-moments';
import { DriftOff } from '../src/stage/drift-off';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { HerOutFace } from '../src/unbound/her/out-face';
import { RealLooking, type RealLookFrameInput } from '../src/unbound/her/real-looking';
import { WindowRide } from '../src/unbound/window-mode/window-inertia';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { BODY_MODELS, lidStep, sleepRun, type SleepFrame } from './helpers/body-review-run';
import { HAND, NEUTRAL, handAt } from './helpers/window-inertia-run';

const LIMIT: Readonly<Record<number, number>> = { 60: 0.15, 30: 0.6 }; // unexpected step (degrees), docs/claude/2026-11-02-R29b-continuity.md
const night = (t: number) => t < 1 ? 'awake' as const : t < 31 ? 'falling-asleep' as const : 'asleep' as const;
const at = (frames: readonly SleepFrame[], t: number) => frames.find(f => f.t >= t)!;

for (const model of BODY_MODELS) for (const fps of [60, 30]) {
  test(`${model} ${fps} fps: her model is changed while she falls asleep: she goes on going under on the new one, and nothing jumps`, async () => {
    const { frames } = await sleepRun(model, fps, { seconds: 45, phase: night, change: 2 }), after = frames.filter(f => f.t > 2.2);
    const stages = new Set(after.map(f => f.stage));
    assert.ok(!stages.has('none'), 'never without her way of going under'); assert.ok(stages.has('falling') && stages.has('closing'), [...stages].join(' '));
    const { worst } = unexpected(after as never); assert.ok(worst < LIMIT[fps], `unexpected step ${worst.toFixed(3)} deg`);
    assert.ok(lidStep(after) < 3 / fps, `lids ${lidStep(after)}`);
  });
  test(`${model} ${fps} fps: a hand while her eyes are closing: they stay half open under it, and nothing jumps`, async () => {
    const run = await sleepRun(model, fps, { seconds: 45, phase: night, hand: { stage: 'closing', after: 0.5, long: 4 } });
    const h = run.handAt!; assert.ok(h, 'she was closing her eyes');
    for (const s of [2, 3.5, 6]) assert.ok(at(run.frames, h + s).lids < 0.8, `${s} s after the hand: lids ${at(run.frames, h + s).lids}`);
    const part = run.frames.filter(f => f.t > h - 0.2 && f.t < h + 11), { worst } = unexpected(part as never);
    assert.ok(worst < LIMIT[fps], `unexpected step ${worst.toFixed(3)} deg`); assert.ok(lidStep(part) < 1.2 / fps, `lids ${lidStep(part)}`);
  });
}

test('called softly, she looks at you and closes her eyes again; a hand comes then: they stay half open under it', () => {
  for (const fps of [60, 30]) for (const wait of [0.3, 6]) { // as they close; once they are shut
    let s = 7; const drift = new DriftOff(() => { s = s * 16807 % 2147483647; return s / 2147483647; }), tired = 0.66, lids: number[] = [];
    drift.context = { mood: null, style: { size: 1, speed: 1 }, habit: 0, hurt: false, camera: null, head: null, eyes: [] };
    const step = (phase: 'asleep' | 'micro-awake', touched = false) => { drift.step(1 / fps, { phase, p: 2, target: 2, kind: 'lie', W: 0, touched, poseOk: true }); lids.push(drift.lids(phase === 'asleep' ? 0.98 : tired, true)); };
    for (let i = 0; i < fps; i++) step('asleep');
    for (let i = 0; i < 40 * fps && drift.state.stage !== 'closing'; i++) step('micro-awake');
    assert.equal(drift.state.stage, 'closing', 'she has looked at you, and closes her eyes');
    for (let i = 0; i < wait * fps; i++) step('micro-awake');
    const from = lids.length; for (let i = 0; i < 3 * fps; i++) step('micro-awake', true);
    assert.ok(Math.abs(lids.at(-1)! - tired) < 0.02, `${fps} fps, ${wait} s: ${lids.at(-1)}`);
    const most = Math.max(...lids.slice(from).map((v, i) => Math.abs(v - lids[from + i - 1]))); assert.ok(most < 2 / fps, `one frame: ${most}`);
  }
});

// ---- where she really looks ----
const view = null, eyes = { x: 0.5, y: 0.3 }, tall = { x: 2, y: 2 };
const LOOK: RealLookFrameInput = { may: 'said', view, character: null, eyes, tall, headYaw: 0.5 } as RealLookFrameInput;
/** Turned to a place you named, until her body goes with it. */
function turned(real: RealLooking): RealLooking {
  for (let i = 0; i < 30 * 4; i++) { real.set({ pointer: null, sights: [{ id: 'said:1', kind: 'said', x: 3, y: 0.3 }] }); real.frame(1 / 30, LOOK); }
  assert.ok(real.last!.weight > 0.9 && Math.abs(real.last!.torsoShown) > 0.01, 'she is turned to it'); return real;
}
const straight = (real: RealLooking, why: string) => {
  const f = real.frame(1 / 30, { ...LOOK, may: 'none', headYaw: 0 });
  assert.deepEqual([f.weight, f.torsoShown, f.kind, real.moving, real.blush], [0, 0, null, false, 0], why);
};
test('another body in full screen: it is not turned to where the last one was looking', () => {
  const her = new HerOutFace(() => 0.5), real = turned(new RealLooking(() => 0.5, true)); (her as unknown as { real: RealLooking }).real = real;
  her.attach(null); straight(real, 'the new body looks straight ahead');
});
test('her small window: another body starts straight; hidden, the same body still eases back', () => {
  const calls = { ride: 0 }, lively = (real: RealLooking) => ({ gaze: { forget() {} }, caught: { forget() {} }, nearly: { forget() {} }, real, ride: { clear: () => { calls.ride++; } } }) as unknown as WindowLiveliness;
  const gone = turned(new RealLooking(() => 0.5, true)); WindowLiveliness.prototype.forget.call(lively(gone), true); straight(gone, 'another body');
  const hidden = turned(new RealLooking(() => 0.5, true)); WindowLiveliness.prototype.forget.call(lively(hidden));
  const f = hidden.frame(1 / 30, { ...LOOK, may: 'none' }); assert.ok(f.weight > 0.5 && Math.abs(f.torsoShown) > 0.01, 'eased, not cut'); assert.equal(f.kind, null);
  assert.equal(calls.ride, 2, 'either way a pull at her window is over');
});

// ---- her window pulled ----
function pulled() {
  const mesh = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
  mesh.skeleton = new Skeleton(['センター', '上半身2', '首', '頭'].map(name => { const b = new Bone(); b.name = name; return b; })); mesh.updateMatrixWorld(true);
  const camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000); camera.position.set(0, 10, 50); camera.lookAt(0, 10, 0); camera.updateMatrixWorld(true);
  const pushes: number[] = [], body = { mesh, heightUnits: 20, setRide() {} }; let t = 0;
  const ride = new WindowRide(() => ({ ...handAt(HAND.yank, t), held: t > 0.3 && t < 0.9 }), { push: (x, y, z) => { pushes.push(Math.hypot(x, y, z)); }, carried() {} });
  const step = (dt = 1 / 60) => { t += dt; return ride.frame(dt, { body, camera, height: 640, character: NEUTRAL, mood: null, free: true, head: true, face: true, mouth: true } as never); };
  return { ride, pushes, step, run: (seconds: number) => { for (let i = 0; i < seconds * 60; i++) step(); } };
}
test('after a pull has settled, her hair is pushed by exactly nothing, and told so once', () => {
  const her = pulled(); her.run(8);
  assert.equal(her.ride.moving, false); assert.ok(Math.max(...her.pushes) > 0.05, 'the pull reached her hair'); assert.equal(her.pushes.at(-1), 0);
  assert.ok(her.pushes.at(-2)! > 0, 'once'); const told = her.pushes.length; her.run(1); assert.equal(her.pushes.length, told, 'then nothing more');
});
test('hidden in the middle of a pull: when she is back, her face and her body have nothing of it', () => {
  const long = pulled(); long.run(0.75); assert.ok(long.ride.readout().face, 'it shows on her face');
  assert.equal(long.step(300), null, 'five minutes in one frame'); assert.equal(long.ride.readout().face, false);
  const told = pulled(); told.run(0.75); told.ride.clear(); assert.equal(told.step(), null, 'the page said she is hidden'); assert.equal(told.pushes.at(-1), 0);
});

// ---- foreheads together ----
test('a forehead rub broken off: she draws back from where her head is, on either side of the rub, and without a kink', () => {
  const plan: CloseMomentPlan = { action: 'close-moment', kind: 'forehead', after: 'pleased', via: 'own', noticeS: 0.7, walkSpeedMps: 0.65, approachS: 2,
    holdS: 5, backS: 1.2, afterS: 1.6, leanRad: 0.2, tiltRad: 0.05, yawRad: 0, seed: 0.5, show: 1, extras: ['nuzzle'], bowRad: 0.25, spot: { u: 0, v: 0.58 } };
  const still = Object.fromEntries(Object.keys(REST_CHANNELS).map(k => [k, 0])) as Partial<CloseChannels>;
  let left = 0, right = 0;
  for (let t = 0.5; t < 4; t += 0.05) for (const bow of [0.25, -0.1]) {
    const nuzzle = nuzzleAt(plan, t), from: CloseChannels = { ...leanChannels(plan, plan.approachS), nuzzle, bow }; left = Math.min(left, nuzzle); right = Math.max(right, nuzzle);
    const start = backChannels(plan, from, 0, true, still); assert.equal(start.nuzzle, nuzzle); assert.equal(start.bow, bow);
    const next = backChannels(plan, from, 1 / 60, true, still); assert.ok(Math.abs(next.nuzzle - nuzzle) < 0.002 && Math.abs(next.bow - bow) < 0.002);
  }
  assert.ok(left < -0.03 && right > 0.03, 'both sides were tried');
});

test('on another body her lids go on from the tired ones, not from wide open', () => {
  for (const [phase, tired] of [['falling-asleep', 0.45], ['micro-awake', 0.66]] as const) for (const fps of [60, 30]) {
    const drift = new DriftOff(() => 0.5), lids: number[] = [];
    drift.context = { mood: null, style: { size: 1, speed: 1 }, habit: 0, hurt: false, camera: null, head: null, eyes: [] };
    drift.lids(tired, true); drift.reset(); // the window asks for her lids before the sleep body, which starts over, has run
    for (let i = 0; i < 1.5 * fps; i++) { drift.step(1 / fps, { phase, p: 0, target: 0, kind: null, W: 0, touched: false, poseOk: true }); lids.push(drift.lids(tired, true)); }
    assert.ok(Math.abs(lids[0] - tired) < 0.02, `${phase} ${fps} fps: first frame ${lids[0]}`);
    assert.ok(Math.min(...lids.slice(0, fps / 2)) > 0.3, `${phase} ${fps} fps: open ${Math.min(...lids.slice(0, fps / 2))}`);
    const most = Math.max(...lids.slice(1).map((v, i) => Math.abs(v - lids[i]))); assert.ok(most < 2 / fps, `${phase}: one frame ${most}`);
  }
});
