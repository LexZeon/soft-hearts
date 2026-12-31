/**
 * 「测试：待机定格」 holds her whole stance (docs/claude/2026-12-08-vrm-real-shots.md 「待机定格：整个站定」; src/unbound/window-mode/
 * window-stand-still.ts): on the window's real Gene frame loop, two models whose idles, lives and clocks started differently stand with the
 * head and upper body at the same place once it is in effect, and stay there; one of her actions (a test command's) still plays and comes
 * back to that place; without developer mode, or after it lets go, every layer is what it was. Measured at 60 and 30 fps; "before" is the
 * same loop with only the idle held (what the command did before this).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowArbiter } from '../src/unbound/window-mode/window-arbiter';
import { NO_LIFE, type WindowLifeOut } from '../src/unbound/window-mode/window-proc-life';
import { ownLifeSuppressed, stillKeep, stillLife } from '../src/unbound/window-mode/window-stand-still';
import { IdleHold, STAND_STILL_LAYERS, type IdleHoldLayer } from '../src/unbound/motion/unbound-idle';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { StageModelProfile } from '../src/stage/model-profile';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { apart, stillRun, wander, type StillFrame } from './helpers/stand-still-run';
import { frameSteps, surprises, windowGene } from './helpers/unbound-window';
import { card, faceView } from './helpers/window-face-fixture';
import { max } from './helpers/unbound-gene';

const A = { seed: 7, idleSeed: 101, character: 'still-a' }, B = { seed: 19, idleSeed: 202, character: 'still-b' };
const num = (v: number) => (v !== 0 && v < 0.01 ? v.toExponential(1) : v.toFixed(3));
const fmt = (d: { mm: number; deg: number }) => `${num(d.mm)} mm, ${num(d.deg)}°`;
/** "The same place": head and upper body within a thousandth of a millimetre, every tracked bone's turn within a thousandth of a degree (measured: ~1e-4 mm, ~4e-5° at most). */
const within = (d: { mm: number; deg: number }) => d.mm < 1e-3 && d.deg < 1e-3;
const steps = (frames: readonly StillFrame[]) => { const turns = frames.map(f => f.turns); return { step: max(frameSteps(turns)), surprise: max(surprises(turns).perFrame) }; };

for (const fps of [60, 30]) {
  test(`held at ${fps} fps: two models (other idle seeds, lives and clocks, held at other times) stand with head and upper body at one place, and stay`, async () => {
    // A is held at 3 s, B at 6.5 s; both are measured over the last 3 s, 10 s after they were held.
    const runs = async (layers: boolean) => {
      const a = await stillRun(fps, 16, { holdAt: 3, layers }, A), b = await stillRun(fps, 19.5, { holdAt: 6.5, layers }, B);
      return { a, b, apart: apart(a.frames.at(-1)!, b.frames.at(-1)!), wanderA: wander(a.span(13, 16)), wanderB: wander(b.span(16.5, 19.5)) };
    };
    const before = await runs(false), after = await runs(true);
    console.log(`${fps} fps, between the models: before ${fmt(before.apart)}, after ${fmt(after.apart)}; over 3 s held: before ${fmt(before.wanderA)} / ${fmt(before.wanderB)}, after ${fmt(after.wanderA)} / ${fmt(after.wanderB)}`);
    assert.ok(before.apart.mm > 1 && before.wanderA.mm > 1, 'sanity: with only the idle held they differ and move (what the real shots saw)');
    assert.ok(within(after.apart), `the same place on both (${fmt(after.apart)})`);
    for (const w of [after.wanderA, after.wanderB]) assert.ok(within(w), `it stays (${fmt(w)})`);
    // R29: the stand-still eases in; it never jumps (her free idle's own steps are the yardstick).
    const free = steps(after.a.span(0.5, 3)), onset = steps(after.a.span(3, 6));
    console.log(`${fps} fps: free idle step ${free.step.toFixed(3)}° surprise ${free.surprise.toFixed(3)}°; holding ${onset.step.toFixed(3)}° / ${onset.surprise.toFixed(3)}°`);
    const perFrame = 60 / fps;
    assert.ok(onset.step <= Math.max(free.step * 1.5, 0.6 * perFrame), `holding eases in: largest step ${onset.step.toFixed(3)}°`);
    assert.ok(onset.surprise <= Math.max(free.surprise * 1.5, 0.3 * perFrame), `no unexpected step: ${onset.surprise.toFixed(3)}°`);
  });
}

test('without developer mode nothing changes, frame for frame; let go, the stand-still eases out to exactly 0 and she moves again', async () => {
  const fps = 30;
  const plain = await stillRun(fps, 8, {}, A), refused = await stillRun(fps, 8, { holdAt: 2, developer: false }, A);
  assert.equal(refused.hold.still, false);
  const numbers = (frames: readonly StillFrame[]) => frames.map(f => [...f.head.toArray(), ...f.upper.toArray(), ...f.turns.flatMap(q => q.toArray()), f.still, f.ownLateral]);
  assert.deepEqual(numbers(refused.frames), numbers(plain.frames), 'refused (developer mode off): every frame as without the command');
  const released = await stillRun(fps, 16, { holdAt: 2, releaseAt: 8 }, A);
  const after = released.span(8, 16), zeroAt = after.findIndex(f => f.still === 0);
  assert.ok(zeroAt > 0 && after.slice(zeroAt).every(f => f.still === 0), 'eased out, then exactly 0 (every layer is the identity again)');
  console.log(`let go: the weight is exactly 0 after ${(zeroAt / fps).toFixed(2)} s`);
  assert.ok(zeroAt / fps < 4);
  // C-493 item 2: the stand and the standing shift are handed back exactly (not 0.9999), once, on the frame the weight is 0.
  const stance = (f: StillFrame) => [f.poseWeight, f.standShift, f.stanceHeld];
  assert.ok(released.span(5, 7.9).every(f => f.poseWeight === 0 && f.standShift === 0 && f.stanceHeld), 'held: the stand and the shift are all the hold\'s');
  assert.deepEqual(after.slice(zeroAt).map(stance).filter(s => s[0] !== 1 || s[1] !== 1 || s[2] !== false), [], 'let go: the stand\'s weight and the shift exactly 1 again');
  assert.ok(stance(after[zeroAt - 1])[2] === true, 'sanity: the frame before still had them held');
  assert.ok(refused.frames.every(f => f.poseWeight === 1 && f.standShift === 1 && !f.stanceHeld), 'refused: never touched');
  console.log(`let go: stand weight ${after[zeroAt - 1].poseWeight} → ${after[zeroAt].poseWeight}, standing shift ${after[zeroAt - 1].standShift} → ${after[zeroAt].standShift}`);
  assert.deepEqual(released.hold.readoutStill().stilled, []);
  // C-493 items 5, 6: the readout says settled once the stand-still and the idle layer are both at 1, releasing while it eases out
  // (the layers are no longer named then), and neither once it is 0.
  const settledAt = released.frames.findIndex(f => f.readout.settled);
  assert.ok(settledAt > 2 * fps && released.frames[settledAt].still === 1 && released.frames[settledAt].readout.weight === 1, `settled at ${(settledAt / fps).toFixed(2)} s`);
  assert.ok(released.span(settledAt / fps, 7.9).every(f => f.readout.settled && f.readout.stilled.length > 0 && !f.readout.releasing), 'settled until let go');
  assert.ok(after.slice(0, zeroAt).every(f => f.readout.releasing && !f.readout.settled && f.readout.stilled.length === 0), 'easing out: releasing, no layers named');
  assert.ok(after.slice(zeroAt).every(f => !f.readout.releasing && !f.readout.settled), 'let go: neither');
  console.log(`readout: settled ${(settledAt / fps).toFixed(2)} s after the start (held at 2 s); releasing for ${(zeroAt / fps).toFixed(2)} s`);
  assert.ok(wander(released.span(12, 16)).mm > 1, `she moves again (${fmt(wander(released.span(12, 16)))})`);
  const out = steps(released.span(7.5, 12)), free = steps(released.span(0.5, 2));
  console.log(`let go at ${fps} fps: step ${out.step.toFixed(3)}° surprise ${out.surprise.toFixed(3)}° (free idle ${free.step.toFixed(3)}° / ${free.surprise.toFixed(3)}°)`);
  assert.ok(out.step <= Math.max(free.step * 1.5, 1.2) && out.surprise <= Math.max(free.surprise * 1.5, 0.6), 'letting go eases back, never a jump');
});

for (const [fps, action] of [[60, 'nod'], [30, 'open-arms']] as const) {
  test(`held at ${fps} fps: a test command's action (${action}) plays as always and she comes back to the held place`, async () => {
    const run = await stillRun(fps, 20, { holdAt: 2, action: { at: 9, id: action } }, B);
    const held = run.span(8.9, 8.9)[0], playing = run.frames.filter(f => f.acting);
    assert.ok(playing.length > fps * 0.5, `it played (${(playing.length / fps).toFixed(2)} s)`);
    const reach = Math.max(...playing.map(f => apart(f, held).deg));
    const end = run.frames.length - 1 - [...run.frames].reverse().findIndex(f => f.acting), back = apart(run.frames.at(-1)!, held), still = wander(run.span(17, 20));
    console.log(`${fps} fps ${action}: played ${(playing.length / fps).toFixed(2)} s, a bone turned up to ${reach.toFixed(2)}° from the held pose; ${(20 - end / fps).toFixed(1)} s after its end: ${fmt(back)} from the held place`);
    assert.ok(reach > 5, 'the action really moves her');
    assert.ok(within(back), `back at the held place (${fmt(back)})`);
    assert.ok(within(still), `and still there (${fmt(still)})`);
    // As always: the same steps as the same action without the hold (R29: the action's own, nothing added by holding).
    const free = await stillRun(fps, 14, { action: { at: 9, id: action } }, B);
    const during = steps(run.span(8.5, 13)), unheld = steps(free.span(8.5, 13));
    console.log(`${fps} fps ${action}: step ${during.step.toFixed(3)}°, surprise ${during.surprise.toFixed(3)}° (not held: ${unheld.step.toFixed(3)}° / ${unheld.surprise.toFixed(3)}°)`);
    assert.ok(Math.abs(during.step - unheld.step) <= 0.1 * unheld.step && during.surprise <= unheld.surprise * 1.1, 'it plays as it does without the hold');
  });
}

// ---- the pieces --------------------------------------------------------------------------------------------------------------

/** A layer that records what it was asked (IdleHold only forwards). */
function fakeLayer(): IdleHoldLayer { const layer = { holding: false, weight: 1, source: 'model+events' as string | null, hold(seed: number | null) { layer.holding = seed !== null; } }; return layer; }

test('IdleHold: the stand-still weight is 0 unless the hold is in effect, eases in to exactly 1 and out to exactly 0, the same curve at any frame rate', () => {
  const curve = (fps: number) => {
    const hold = new IdleHold(); hold.attach(fakeLayer());
    const at: Record<string, number> = {};
    for (let i = 0; i < fps; i++) hold.frame(1 / fps);
    at.unasked = hold.stillWeight;
    hold.set(true, false); for (let i = 0; i < fps; i++) hold.frame(1 / fps);
    at.refused = hold.stillWeight;
    hold.set(true, true); for (let i = 0; i < fps / 2; i++) hold.frame(1 / fps);
    at.half = hold.stillWeight;
    for (let i = 0; i < fps * 3; i++) hold.frame(1 / fps);
    at.in = hold.stillWeight;
    hold.lost(); for (let i = 0; i < fps * 4; i++) hold.frame(1 / fps);
    at.lost = hold.stillWeight;
    hold.view(true); for (let i = 0; i < fps * 4; i++) hold.frame(1 / fps);
    at.back = hold.stillWeight;
    hold.view(false); for (let i = 0; i < fps * 4; i++) hold.frame(1 / fps);
    at.off = hold.stillWeight;
    return { at, hold };
  };
  const a = curve(60), b = curve(30);
  assert.equal(a.at.unasked, 0); assert.equal(a.at.refused, 0, 'refused without developer mode: nothing held');
  assert.ok(a.at.half > 0.2 && a.at.half < 0.9, `eased, not switched (${a.at.half})`);
  assert.ok(Math.abs(a.at.half - b.at.half) < 1e-9, 'the same curve at 60 and 30 fps');
  assert.equal(a.at.in, 1); assert.equal(a.at.lost, 0, 'her scope lost (developer mode unknown): she moves again');
  assert.equal(a.at.back, 1, 'back with a view in developer mode'); assert.equal(a.at.off, 0, 'developer mode off: let go');
  assert.deepEqual(a.hold.readoutStill(), { asked: false, holding: false, weight: 1, source: 'model+events', still: false, stillWeight: 0, stilled: [],
    releasing: false, settled: false });
  const on = new IdleHold(); on.attach(fakeLayer()); on.set(true, true); on.frame(0.1);
  const r = on.readoutStill();
  assert.equal(r.still, true); assert.ok(r.stillWeight > 0 && r.stillWeight < 1);
  assert.deepEqual(r.stilled, [...STAND_STILL_LAYERS], 'the readout names the layers held');
  assert.equal(r.settled, false, 'easing in: not settled yet');
});

test('IdleHold readout (C-493): settled only with the stand-still at 1 and the idle layer\'s own weight at 1 (a new model\'s fades in from 0); releasing while it eases out', () => {
  const layer = { holding: false, weight: 0, source: 'model+events' as string | null, hold(seed: number | null) { layer.holding = seed !== null; } };
  const hold = new IdleHold(); hold.attach(layer); hold.set(true, true);
  for (let i = 0; i < 300; i++) hold.frame(1 / 60);
  assert.equal(hold.stillWeight, 1);
  assert.equal(hold.readoutStill().settled, false, 'the idle layer still fading in on a new model');
  layer.weight = 0.999; assert.equal(hold.readoutStill().settled, false, 'reads 0.999: not yet');
  layer.weight = 0.9996; assert.equal(hold.readoutStill().settled, true, 'reads 1.000: settled');
  hold.set(false, true); hold.frame(1 / 60);
  const out = hold.readoutStill();
  assert.deepEqual([out.still, out.settled, out.releasing, out.stilled], [false, false, true, []], 'let go: releasing, no layers named');
  for (let i = 0; i < 300; i++) hold.frame(1 / 60);
  assert.deepEqual([hold.readoutStill().releasing, hold.stillWeight], [false, 0]);
  hold.set(true, true); for (let i = 0; i < 300; i++) hold.frame(1 / 60);
  hold.attach(null); assert.equal(hold.readoutStill().settled, false, 'no model: not settled');
});

test('stillLife, stillKeep, ownLifeSuppressed: the identity at weight 0; held: procedural life keeps its face and its show', () => {
  const life: WindowLifeOut = { ...NO_LIFE, active: true, head: { pitch: 0.02, yaw: -0.03, roll: 0.01 }, torso: { pitch: 0, yaw: 0.01, roll: -0.02 },
    gaze: { follow: 0.4, x: 0.1, y: -0.05, toUser: 0.3 }, expr: { smileEyes: 0.4 }, softLids: 0.2, blush: 0.3,
    show: { head: { pitch: 0.05, yaw: 0, roll: 0 }, torso: { pitch: 0.01, yaw: 0, roll: 0 }, eyeYaw: 0.02, eyePitch: 0 } };
  assert.equal(stillLife(life, 0), life, 'weight 0: the same object');
  assert.equal(stillLife(life, undefined), life);
  assert.equal(stillKeep(0), 1); assert.equal(stillKeep(Number.NaN), 1); assert.equal(stillKeep(2), 0);
  const held = stillLife(life, 1);
  assert.deepEqual([held.head, held.torso], [{ pitch: 0, yaw: -0, roll: 0 }, { pitch: 0, yaw: 0, roll: -0 }]);
  assert.deepEqual([held.gaze.x, held.gaze.y, held.gaze.toUser, held.gaze.follow], [0, -0, 0, 0.4], 'her look held; the cursor\'s pull left to 「看鼠标」');
  assert.deepEqual([held.expr, held.softLids, held.blush, held.show], [life.expr, life.softLids, life.blush, life.show], 'her face and the show stay');
  const half = stillLife(life, 0.5);
  assert.ok(Math.abs(half.head.yaw - life.head.yaw / 2) < 1e-12, 'eased by the weight');
  const none = { asleep: false, pulled: false, adjusting: false, still: false };
  assert.equal(ownLifeSuppressed(none), false);
  for (const key of ['asleep', 'pulled', 'adjusting', 'still'] as const) assert.equal(ownLifeSuppressed({ ...none, [key]: true }), true, key);
});

test('her own small things: a weight shift asked while 待机定格 is in effect lays nothing on; without it, it does', () => {
  const run = (still: boolean) => {
    const clock = { now: 1_000_000 };
    const arbiter = new WindowArbiter({ clock: () => clock.now, random: () => 0.5, every: () => () => {} });
    arbiter.situation({ shown: true, typing: false, waiting: false, speaking: false, playing: false, view: faceView({ primary: 'calm', companion: null }) as never });
    arbiter.start();
    assert.equal(arbiter.host.trial('shift'), true);
    let most = 0;
    for (let i = 0; i < 120; i++) { clock.now += 1000 / 60; most = Math.max(most, Math.abs(arbiter.frame(1 / 60, { sense: null, heightM: 1.55 }, ownLifeSuppressed({ asleep: false, pulled: false, adjusting: false, still })).lateral)); }
    arbiter.halt();
    return most;
  };
  assert.ok(run(false) > 1e-3, 'free: her weight shift shows');
  assert.equal(run(true), 0, 'held: nothing of it');
});

test('her mood\'s own small head motions and eye lifts give way to the stand-still; a touch\'s head still follows', async () => {
  const g = await windowGene(3);
  try {
    const mesh = g.fixture.mesh, rig = windowFaceRig(mesh, new StageModelProfile(mesh, { reviewed: true }), true, g.figure.head);
    const run = (still: number, contact = false) => {
      const face = new WindowFace(); face.attach(rig); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
      // Wistful, with a look cue: her mood lifts her eyes and tilts her head by itself.
      const view = faceView({ primary: 'calm', companion: 'wistful' });
      view.snapshot = { ...view.snapshot, cue: { id: 'look-1', kind: 'look', at: 0 } as never };
      face.setMood(view);
      if (contact) face.setContact({ ...EMPTY_CONTACT, contact: true, x: 0.6, y: 0.4 });
      let frame = face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, still });
      for (let i = 0; i < 240; i++) frame = face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, still });
      return frame;
    };
    const free = run(0), held = run(1);
    const size = (r: { pitch: number; yaw: number; roll: number }) => Math.abs(r.pitch) + Math.abs(r.yaw) + Math.abs(r.roll);
    assert.ok(Math.abs(free.gaze.eyePitch) + Math.abs(free.gaze.eyeYaw) > 1e-3, `sanity: her mood lifts her eyes (${free.gaze.eyePitch})`);
    assert.equal(held.gaze.eyePitch, 0); assert.equal(held.gaze.eyeYaw, 0);
    assert.ok(size(free.head) > 1e-3, `sanity: her mood moves her head (${size(free.head)})`);
    assert.ok(size(held.head) < 1e-4, `held: her own head motions gave way (${size(held.head)})`);
    assert.ok(size(run(1, true).head) > 1e-2, 'a touch: her head still follows the hand');
  } finally { g.close(); }
});
