/**
 * DeepSeek C-578 (review of the 表演层 step 1 merge, I-290; docs/claude/2026-12-14-performance-layer-step1.md「DeepSeek C-578 复核」): each
 * finding reproduced as a test, then fixed. The pure parts; the real Gene frame loop for the expression body under an owner is in
 * tests/performance-layer-frames.test.ts, the long gap before her voice in tests/graded-listening-frames.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyPerformance, PERFORMANCE_KNOBS, SpeechAhead } from '../shared/behaviors/performance';
import { BeatFaceShaper, speechMouthFor } from '../src/unbound/window-mode/window-expression-scene';
import { WindowExpressions } from '../src/unbound/window-mode/window-expression';
import { WindowPerformance } from '../src/unbound/window-mode/window-performance';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

const DT = 1 / 60;
const GATES = { shown: true, asleep: false, faceOwned: false };
const FACE = { expr: {}, exprNamed: {}, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null,
  gaze: { x: 0, y: 0 }, lids: 0, softLids: 0 } as unknown as WindowFaceFrame;
const INPUT = { view: null, speaking: false, owned: false, ownLife: null, heightM: 1.6, clip: false, dancing: false };
const levels = (key: string, aheadMs: number) => ({ kind: 'levels', key, aheadMs, stepMs: 20, levels: [0.4, 0.5] });

// ---- 1. the expression's body follows the owners ---------------------------------------------------------------------------------
test('C-578 #1: the expression\'s body move gives way with the rest of the layer (setYield), eased; at 1 it is untouched', () => {
  const peak = (weight: (i: number) => number) => {
    const shows = new WindowExpressions();
    shows.show('laugh', { holdS: 2 }, GATES);
    let top = 0, last = 0, step = 0;
    for (let i = 0; i < 150; i++) {
      shows.setYield(weight(i));
      const chest = shows.frame(DT, false).body?.chestPitch ?? 0;
      if (i >= 60) top = Math.max(top, Math.abs(chest));
      if (i) step = Math.max(step, Math.abs(chest - last));
      last = chest;
    }
    return { top, step };
  };
  const free = peak(() => 1), held = peak(i => Math.max(0, 1 - i / 27)); // the layer's own ramp (yieldS 0.45 s) toward nothing
  assert.ok(free.top > 0.02, `a laugh moves her chest (${free.top})`);
  assert.ok(held.top < 1e-9, `an owner: the expression's body is gone (${held.top})`);
  assert.ok(held.step < 0.01, `eased, never cut (${held.step} rad a frame)`);
});

// ---- 10. the same expression again lets its old body move go -----------------------------------------------------------------------
test('C-578 #10: the same expression again: the old one\'s body move eases out (released by its id), not added on top', () => {
  // The chest's largest lean over a span of frames (from, to).
  const chest = (times: number[], from = 0, to = 240) => {
    const shows = new WindowExpressions();
    let top = 0;
    for (let i = 0; i < 240; i++) {
      if (times.includes(i)) shows.show('laugh', { holdS: 2 }, GATES);
      const v = Math.abs(shows.frame(DT, false).body?.chestPitch ?? 0);
      if (i >= from && i < to) top = Math.max(top, v);
    }
    return top;
  };
  const once = chest([0], 60, 120), twice = chest([0, 40], 100, 160), peak = chest([0, 40]);
  // Once the old one has eased out (its release), the new one holds at one laugh's lean; before, both held for the whole hold (2×).
  assert.ok(twice < 1.1 * once, `twice ${twice} vs once ${once}: no doubling`);
  assert.ok(peak < 1.8 * chest([0]), `the handover adds for a moment only (${peak} vs ${chest([0])})`);
});

// ---- 2. her mouth belongs to speech: the voice's own times ------------------------------------------------------------------------
test('C-578 #2: a sound whose time has come but is not heard yet keeps her mouth given way (at most lateS), not freed back', () => {
  const ahead = new SpeechAhead();
  ahead.cue(levels('r#0', 200), 0);
  assert.equal(speechMouthFor(ahead, 0.25, false, null), true, 'due at 0.2 s, not heard at 0.25 s: still given way');
  assert.equal(speechMouthFor(ahead, 0.2 + PERFORMANCE_KNOBS.speech.lateS - 0.05, false, null), true);
  assert.equal(speechMouthFor(ahead, 0.2 + PERFORMANCE_KNOBS.speech.lateS + 0.05, false, null), false, 'a sound that never came lets go');
});

test('C-578 #2: the next sound announced while she still speaks is kept: the gap between two of her sounds stays given way', () => {
  const ahead = new SpeechAhead();
  ahead.cue(levels('r#0', 100), 0);
  for (let t = 0.1; t < 1; t += DT) assert.equal(speechMouthFor(ahead, t, true, null), true);
  ahead.cue(levels('r#1', 1200), 1); // the next sentence at 2.2 s, announced while the first still sounds
  assert.equal(speechMouthFor(ahead, 1.1, true, null), true);
  assert.ok(Math.abs(ahead.startsIn(1.3)! - 0.9) < 1e-9, 'speaking did not forget the next sound');
  for (let t = 1.3; t < 2.2; t += DT) assert.equal(speechMouthFor(ahead, t, false, null), true, `a 1 s gap inside her answer: given way (${t.toFixed(2)} s)`);
  // A long gap (a pause of more than joinS between two sounds): the expression may come back, and gives way again before the sound.
  const pause = new SpeechAhead();
  pause.cue(levels('r#0', 0), 0);
  speechMouthFor(pause, 0.5, true, null);
  pause.cue(levels('r#1', 4000), 0.6);
  assert.equal(speechMouthFor(pause, 1.5, false, null), false, 'a pause of 4 s: free for a while');
  assert.equal(speechMouthFor(pause, 4.6 - PERFORMANCE_KNOBS.speech.releaseS + 0.02, false, null), true, 'and given way just before her sound');
});

test('C-578 #2: a stop with a key ends only that sound; a hold forgets what starts after it; a malformed cue changes nothing', () => {
  const ahead = new SpeechAhead();
  ahead.cue(levels('r#0', 2000), 0);
  ahead.cue({ kind: 'stop', key: 'other#3' }, 0.1);
  assert.ok(Math.abs(ahead.startsIn(0.1)! - 1.9) < 1e-9, 'another sound\'s end does not forget this one');
  ahead.cue({ kind: 'stop', key: 'r#0' }, 0.2);
  assert.equal(ahead.startsIn(0.2), null, 'its own end does');
  ahead.cue(levels('r#1', 1000), 1);
  ahead.cue({ kind: 'hold', aheadMs: 500 }, 1);
  assert.equal(ahead.startsIn(1), null, 'held from 1.5 s: the sound at 2 s is not coming then');
  ahead.cue(levels('r#2', 300), 3);
  ahead.cue({ kind: 'hold', aheadMs: 800 }, 3);
  assert.ok(Math.abs(ahead.startsIn(3)! - 0.3) < 1e-9, 'a sound before the hold still comes');
  const bare = new SpeechAhead();
  bare.cue({ kind: 'levels', key: 'r#0', aheadMs: 300 }, 0); // no levels, no step: the face stage refuses it, so does this
  bare.cue({ kind: 'vowels', key: 'r#0', aheadMs: 300, stepMs: 20, frames: [1, 2, 3] }, 0);
  assert.equal(bare.startsIn(0), null);
  bare.cue({ kind: 'stop', key: 7 }, 0); // a broken key never widens to "everything"
  bare.cue(levels('r#1', 300), 0); bare.cue({ kind: 'stop', key: 7 }, 0.1);
  assert.ok(Math.abs(bare.startsIn(0.1)! - 0.2) < 1e-9);
});

// ---- 5. a new model or character starts her performance over ----------------------------------------------------------------------
test('C-578 #5: BodyPerformance.reset() is a fresh start (delay lines, clock, the shift, the seed); the window resets on another model', () => {
  const drive = (p: BodyPerformance, from: number, n: number) => {
    const out: number[] = [];
    for (let i = from; i < from + n; i++) {
      const f = p.frame(DT, { head: { pitch: 0, yaw: 0.3 * Math.sin(i / 20), roll: 0.1 }, speaking: i % 200 < 90, owned: false, heightM: 1.6 });
      out.push(f.lateral, f.torso.yaw, f.torso.roll, f.head.yaw, f.torso.pitch);
    }
    return out;
  };
  const used = new BodyPerformance(0.37); drive(used, 0, 60 * 12);
  used.reset();
  assert.deepEqual(drive(used, 0, 60 * 20), drive(new BodyPerformance(0.37), 0, 60 * 20), 'after reset it is exactly a new one');
  // The window: another figure (a model change) starts the layer over; the same figure goes on.
  const a = {}, b = {}, perf = new WindowPerformance(), fresh = new WindowPerformance();
  const face = (i: number) => ({ ...FACE, head: { pitch: 0, yaw: 0.25 * Math.sin(i / 25), roll: 0.05 } });
  for (let i = 0; i < 60 * 9; i++) perf.frame(DT, face(i), { ...INPUT, owner: a });
  const after = [], ref = [];
  for (let i = 0; i < 60 * 12; i++) { after.push(perf.frame(DT, face(i), { ...INPUT, owner: b }).face.pelvis?.lateral ?? 0); ref.push(fresh.frame(DT, face(i), { ...INPUT, owner: b }).face.pelvis?.lateral ?? 0); }
  assert.deepEqual(after, ref, 'a new model: nothing of the old one\'s weight or follow carries over');
});

test('C-578 #5: her variation is her own: the seed follows her character (also when the mood view comes after the first frame), never with a jump', () => {
  const firstShift = (views: (i: number) => { characterId: string } | null) => {
    const perf = new WindowPerformance();
    let last = 0, step = 0;
    for (let i = 0; i < 60 * 20; i++) {
      const lateral = perf.frame(DT, FACE, { ...INPUT, view: views(i) as never }).face.pelvis?.lateral ?? 0;
      if (i) step = Math.max(step, Math.abs(lateral - last));
      if (Math.abs(lateral) > 1e-5 && Math.abs(last) <= 1e-5) return { at: i, step };
      last = lateral;
    }
    return { at: -1, step };
  };
  const a = firstShift(() => ({ characterId: 'aa' })), late = firstShift(i => i < 3 ? null : { characterId: 'aa' }), b = firstShift(() => ({ characterId: 'bb' }));
  assert.ok(a.at > 0 && Math.abs(late.at - a.at) <= 3, `the view a few frames late: still her timing (${late.at} vs ${a.at})`);
  assert.notEqual(a.at, b.at, 'another character: another timing');
});

test('C-578 #5: the beats\' face of the old model does not carry over to a new one', () => {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(faceView({ primary: 'calm', companion: null }));
  const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
  assert.equal(face.speechBeat('smile-warm'), true);
  let smiling = false;
  for (let i = 0; i < 60 * 8 && !smiling; i++) { const smile = (face.frame(DT, env).expr as Record<string, number>).mouthSmile ?? 0; smiling = face.beats.lastFace === null && face.beats.active && smile > 0.02; }
  assert.ok(smiling, 'the smile\'s tail lingers after the beat');
  face.attach(syntheticRig());
  assert.equal(face.beats.active, false, 'a new model: the tail is gone');
  assert.equal((face.frame(DT, env).expr as Record<string, number>).mouthSmile ?? 0, 0);
});

// ---- 6. a beat's face plays out its delays, whatever its slots ----------------------------------------------------------------------
test('C-578 #6: a beat without a smile plays out its delay after it ends, and a later beat never reads its old values', () => {
  const shaper = new BeatFaceShaper();
  for (let i = 0; i < 30; i++) shaper.apply({ a: 0.6, browUp: 0.4 }, {}, DT);
  const ended: Record<string, number> = {};
  shaper.apply(ended, {}, DT);
  assert.equal(shaper.active, true, 'the open mouth\'s delay still shows');
  assert.ok((ended.a ?? 0) > 0.3, `it plays out (${ended.a})`);
  let frames = 0;
  while (shaper.active && frames < 600) { shaper.apply({}, {}, DT); frames++; } // the window keeps applying while active (window-beats.ts)
  assert.ok(frames < 90, `and drains (${frames} frames)`);
  // Long after, a new beat with a small open mouth: its first frames show its own value delayed from nothing, never the old 0.6.
  const next: Record<string, number> = { a: 0.1 };
  shaper.apply(next, {}, DT);
  assert.ok((next.a ?? 0) <= 0.1 + 1e-9, `no stale value (${next.a})`);
});

// ---- 7. the stage's pace sees the layer move ---------------------------------------------------------------------------------------
test('C-578 #7: the layer moving keeps the pace at full rate; a shift counts while it moves, the yield and return while they ease', () => {
  const lively = new WindowLiveliness();
  let moving = false;
  for (let i = 0; i < 60 * 20 && !moving; i++) { lively.performance.frame(DT, FACE, INPUT); moving = lively.performance.moving; }
  assert.ok(moving && lively.moving, 'a weight shift under way: the liveliness says it moves');
  const p = new BodyPerformance(0.5), still = { head: { pitch: 0, yaw: 0, roll: 0 }, speaking: false, heightM: 1.6 };
  let shiftStart = -1, last = 0;
  for (let i = 0; i < 60 * 20; i++) {
    const lateral = p.frame(DT, { ...still, owned: false }).lateral;
    if (shiftStart < 0 && Math.abs(lateral) > 1e-6) shiftStart = i;
    if (shiftStart >= 0 && i > shiftStart + 30 && Math.abs(lateral - last) < 1e-9 && !p.moving) break;
    last = lateral;
  }
  // When it is no longer moving, the hips have arrived: the next 30 frames do not move them.
  const at = p.frame(DT, { ...still, owned: false }).lateral;
  assert.equal(p.moving, false, 'a settled shift is not "moving"');
  for (let i = 0; i < 30 && !p.moving; i++) assert.ok(Math.abs(p.frame(DT, { ...still, owned: false }).lateral - at) < 1e-6);
  const y = new BodyPerformance(0.5);
  for (let i = 0; i < 10; i++) y.frame(DT, { ...still, owned: true });
  assert.equal(y.moving, true, 'yielding: easing');
  for (let i = 0; i < 60; i++) y.frame(DT, { ...still, owned: true });
  assert.equal(y.moving, false, 'yielded: still');
});

// ---- 8. the kiss's eye dip: a goal that cannot all fit, and a goal that is not a number ------------------------------------------
test('C-578 #8: the eye dip\'s goal: inside the frame\'s room; the middle when eyes and mouth cannot both fit; nothing when not a number', async () => {
  const { dipWant } = await import('../shared/unbound/arrival/frame');
  assert.equal(dipWant(0.05, { need: 0.01, room: 0.03 }), 0.03, 'down at most the room');
  assert.equal(dipWant(-0.02, { need: 0.01, room: 0.03 }), 0.01, 'down at least the need');
  assert.equal(dipWant(0.02, null), 0.02, 'no frame known: as asked');
  assert.ok(Math.abs(dipWant(0.05, { need: 0.04, room: 0.01 })! - 0.025) < 1e-12, 'they cannot both fit: each edge over by the same');
  for (const bad of [NaN, Infinity, -Infinity]) assert.equal(dipWant(bad, { need: 0, room: 0.02 }), null, `${bad}: keep the dip as it is`);
  assert.equal(dipWant(0.01, { need: NaN, room: 0.02 }), 0.01, 'a frame that is not a number is no frame');
});

// ---- 9. the off golden's check fails on any difference -----------------------------------------------------------------------------
test('C-578 #9: the off golden check reports every difference: a frame, a length, a scene missing or extra', async () => {
  const { goldenDiffs } = await import('../scripts/dev/perf-step1/golden-diff');
  const was = { 'a@60': ['x', 'y'], 'b@60': ['z'] };
  assert.deepEqual(goldenDiffs({ 'a@60': ['x', 'y'], 'b@60': ['z'] }, was), []);
  assert.deepEqual(goldenDiffs({ 'a@60': ['x', 'q'], 'b@60': ['z'] }, was), ['a@60 differs from frame 1']);
  assert.deepEqual(goldenDiffs({ 'a@60': ['x'], 'b@60': ['z'] }, was), ['a@60 has 1 frames, the golden 2']);
  assert.deepEqual(goldenDiffs({ 'a@60': ['x', 'y'] }, was), ['b@60 missing']);
  assert.deepEqual(goldenDiffs({ 'a@60': ['x', 'y'], 'b@60': ['z'], 'c@30': [] }, was), ['c@30 not in the golden']);
});
