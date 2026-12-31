import test from 'node:test';
import { NO_CAPABILITY_PREVIEW } from '../src/stage/capability-preview';
import assert from 'node:assert/strict';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { ReactionStudy, applyReaction, previewActive, setReactionStudyEnabled } from '../src/unbound/window-mode/reaction-study';
import { PERFORMANCE_KNOBS, reactionStudyOn } from '../shared/behaviors/performance';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';

const gates = { shown: true, asleep: false, faceOwned: false, armsHeld: false };
const cue = { id: 1, owner: {}, actor: 'a', smile: true, blocked: false, x: 0, voice: false };
const zero = { roll: 0, pitch: 0, chest: 0, lids: 0 };
test('the switch is a performance-layer knob and is off until someone turns it on', () => {
  setReactionStudyEnabled(null);
  assert.equal(PERFORMANCE_KNOBS.reaction.enabled, false);
  assert.equal(reactionStudyOn(), false);
  const beats = new WindowBeats();
  assert.equal(beats.play('smile-warm', gates, true), true);
  assert.equal(beats.reaction, null, 'no controller is built while it is off');
  setReactionStudyEnabled(true); assert.equal(reactionStudyOn(), true);
  setReactionStudyEnabled(null); assert.equal(reactionStudyOn(), false);
});
test('default is inert; enabling mid-smile does not catch up', () => {
  const p = new ReactionStudy();
  assert.deepEqual(p.step(.1, cue), zero);
  setReactionStudyEnabled(true);
  assert.deepEqual(p.step(.2, cue), zero);
  assert.notDeepEqual(p.step(.2, { ...cue, id: 2 }), zero);
});
test('only an accepted solo speech beat can start a phrase, never a competing or rejected one', () => {
  setReactionStudyEnabled(true);
  const e = new WindowBeats();
  assert.equal(e.play('smile-warm', { ...gates, faceOwned: true }), false);
  assert.equal(e.reactionCue.id, 0);
  assert.equal(e.play('smile-warm', gates, true), true);
  assert.ok(e.reactionCue.smile);
  assert.equal(e.play('tilt', gates), true);
  assert.equal(e.reactionCue.smile, false);
  assert.equal(e.play('smile-small', gates, true), true, 'a smile asked while another beat plays still plays');
  assert.equal(e.reactionCue.smile, false, 'but it is not a solitary smile: no return accent');
  e.release();
  assert.equal(e.reactionCue.smile, false);
  e.reset();
  e.play('smile-small', gates, 'line');
  assert.ok(e.reactionCue.smile);
  e.releaseLine();
  assert.equal(e.reactionCue.smile, false);
  e.reset();
  e.play('content', gates, true);
  e.releaseSpan();
  assert.equal(e.reactionCue.smile, false);
});
test('look back opens the eyes before the head settles. No retrigger on jitter', () => {
  setReactionStudyEnabled(true);
  const p = new ReactionStudy();
  function run(n: number, x: number) {
    let q = zero;
    for (let i = 0; i < n; ++i) q = p.step(1 / 60, { ...cue, x, voice: i > 4 });
    return q;
  }
  run(54, 0);
  const turned = run(36, .88);
  const called = run(7, 0);
  assert.ok(called.lids < turned.lids && Math.abs(called.roll) > .006);
  assert.deepEqual(run(48, .88), zero);
  assert.deepEqual(run(8, 0), zero);
});
test('no lip, gaze, blink, hand or named morph writes, including speech', () => {
  const f = { gaze: {}, head: { pitch: 0, roll: 0, yaw: .1 }, torso: { pitch: 0, yaw: 0, roll: 0 },
    softLids: .31, blink: .08, expr: { a: .5 }, mouth: {}, hands: {}, exprNamed: {} } as unknown as WindowFaceFrame;
  assert.equal(applyReaction(f, zero), f);
  const next = applyReaction(f, { roll: .06, pitch: .03, chest: .01, lids: .2 });
  assert.equal(next.softLids, f.softLids);
  for (const key of ['expr','exprNamed','mouth','hands','gaze','blink'] as const) assert.equal(next[key], f[key]);
  assert.equal(next.head.yaw, f.head.yaw);
  assert.equal(f.head.roll, 0);
  assert.ok(next.head.roll && next.torso.pitch);
});

type Input = Parameters<ReactionStudy['step']>[1];

const channels = Object.keys(zero) as (keyof typeof zero)[];
const rates = [30, 60, 120];
const fresh = (): Input => ({ id: 1, owner: {}, actor: 'a', smile: true, blocked: false, x: 0, voice: false });
function tick(study: ReactionStudy, fps: number, input: Input) {
  const v = study.step(1 / fps, input);
  assert.deepEqual(Object.keys(v).sort(), [...channels].sort(), 'no mouth, eye direction or other writes');
  for (const key of channels) assert.ok(Number.isFinite(v[key]), key);
  assert.ok(v.lids >= 0 && v.lids <= 1);
  return { ...v };
}
const active = (v: typeof zero) => channels.some(k => v[k] !== 0);
function replay(study: ReactionStudy, fps: number, input: Input, side = true) {
  return Array.from({ length: fps * 6 }, (_, i) =>
    tick(study, fps, { ...input, x: side && i >= fps / 2 && i < 1.5 * fps ? .88 : 0 }));
}
function enabled(run: () => void) {
  setReactionStudyEnabled(true);
  try { run(); } finally { setReactionStudyEnabled(false); }
}

test('reaction study is off by default', () => {
  setReactionStudyEnabled(false);
  assert.ok(!replay(new ReactionStudy(), 60, fresh()).some(active));
});

test('front, side and back use the same clock at 30, 60 and 120 fps', () => enabled(() => {
  const durations = rates.map(fps => {
    const input = fresh();
    const frames = replay(new ReactionStudy(), fps, input);
    const front = replay(new ReactionStudy(), fps, input, false);
    assert.ok(frames.slice(0, fps / 2).some(active), 'first smile starts facing front');
    assert.ok(frames.slice(fps / 2, 1.5 * fps).some((v, i) =>
      v.roll !== front[i + fps / 2].roll || v.pitch !== front[i + fps / 2].pitch), 'side look changes head');
    for (const k of ['chest', 'lids'] as const) assert.ok(frames.some(v => v[k] !== 0), k);
    assert.ok(!frames.slice(-fps).some(active), 'same id stays at rest after the return');
    const last = frames.map(active).lastIndexOf(true);
    return (last - frames.findIndex(active) + 1) / fps;
  });
  assert.ok(Math.max(...durations) - Math.min(...durations) <= 2 / 30 + 1e-8, durations.join(', '));
}));

for (const fps of rates) {
  for (const cause of ['actor', 'owner', 'blocked', 'disabled'] as const) {
    test(cause + ' interrupts immediately and consumes the current id at ' + fps, () => enabled(() => {
      const study = new ReactionStudy(), input = fresh();
      let started = false;
      for (let i = 0; i < fps; i++) {
        if (active(tick(study, fps, input))) { started = true; break; }
      }
      assert.ok(started);
      const next = { ...input, x: .88 };
      if (cause === 'actor') next.actor = 'b';
      if (cause === 'owner') next.owner = {};
      if (cause === 'blocked') next.blocked = true;
      if (cause === 'disabled') setReactionStudyEnabled(false);
      assert.deepEqual(tick(study, fps, next), zero);
      if (cause === 'disabled') setReactionStudyEnabled(true);
      next.blocked = false;
      assert.ok(!replay(study, fps, next).some(active), 'same smile may not restart');
      assert.deepEqual(tick(study, fps, { ...next, smile: false }), zero);
      assert.ok(!replay(study, fps, next).some(active), 'same id after a smile edge');
      assert.ok(replay(study, fps, { ...next, id: 2 }).some(active), 'new id can perform');
    }));
  }
  test('voice leaves the mouth and eye direction to their existing owners at ' + fps, () => enabled(() => {
    const study = new ReactionStudy(), input = fresh();
    for (let i = 0; i < fps * 3; i++) {
      tick(study, fps, { ...input, voice: i < 2 * fps, x: i < fps ? .88 : 0 });
    }
  }));
}

test('ordinary stage preview is an object, only nonzero preview values should block', () => {
  assert.equal(previewActive(NO_CAPABILITY_PREVIEW), false);
  assert.equal(previewActive({ ...NO_CAPABILITY_PREVIEW, mouth: .1 }), true);
  assert.equal(previewActive({ ...NO_CAPABILITY_PREVIEW, closure: .1 }), true);
  assert.equal(previewActive({ ...NO_CAPABILITY_PREVIEW, wave: { id: 'x', at: 0 } }), true);
});

test('a smile may not push a natural blink past the quiet threshold', () => enabled(() => {
  const input = fresh();
  for (const v of replay(new ReactionStudy(), 120, input)) assert.ok(v.lids < .2);
}));
test('the head follows the sign of the expression, without drawing random numbers', () => enabled(() => {
  const l = new ReactionStudy(), r = new ReactionStudy();
  const input = fresh();
  const a = l.step(.24, { ...input, tilt: -1 }), b = r.step(.24, { ...input, tilt: 1 });
  assert.ok(a.roll < 0 && b.roll > 0);
  assert.equal(a.roll, -b.roll);
}));
test('a different actor with a fresh higher request id can start in the same frame', () => enabled(() => {
  const p = new ReactionStudy();
  p.step(.2, cue);
  assert.notDeepEqual(p.step(.2, { ...cue, actor: 'other', id: 2 }), zero);
  setReactionStudyEnabled(false); setReactionStudyEnabled(true);
  assert.equal(p.moving, false);
}));
test('the held smile does not squeeze its eyes back shut as the body settles', () => enabled(() => {
  const a = new WindowBeats(), b = new WindowBeats(), owner = {};
  for (const track of [a,b]) assert.ok(track.play('smile-warm', gates, true));
  let kept = 0;
  for (let i = 0; i < 175; i++) {
    if (i === 117) { a.releaseSpan(); b.releaseSpan(); }
    const left = a.frame(1 / 60, gates).slots, right = b.frame(1 / 60, gates).slots;
    b.reaction?.step(1 / 60, { ...b.reactionCue, owner, actor: 'a', blocked: false, x: i >= 54 && i < 90 ? .88 : 0, voice: false });
    assert.equal(right.mouthSmile, left.mouthSmile);
    if (i >= 102 && (left.smileEyes ?? 0) > .1) {
      assert.ok((right.smileEyes ?? 0) <= left.smileEyes! * .5, 'eye re-closes at frame ' + i);
      kept++;
    }
  }
  assert.ok(kept > 26);
}));
test('staying to one side is not a request to look back', () => enabled(() => {
  const p = new ReactionStudy();
  for (let i = 0; i < 170; i++) {
    p.step(1/60, { ...cue, x: .85 });
    assert.equal(p.openForReturn, 0);
  }
}));
test('a disabled beat costs no controller and cannot start halfway through', () => {
  setReactionStudyEnabled(false);
  const b = new WindowBeats();
  assert.ok(b.play('smile-warm', gates, true));
  assert.equal(b.reaction, null);
  setReactionStudyEnabled(true);
  b.frame(1/60, gates);
  assert.equal(b.reaction, null);
  b.reset();
  assert.ok(b.play('smile-warm', gates, true));
  assert.ok(b.reaction);
  b.release();
  assert.equal(b.reaction, null);
  setReactionStudyEnabled(false);
});
