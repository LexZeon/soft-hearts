/**
 * 「测试：待机定格」 and what she starts by herself (DeepSeek C-493, docs/claude/2026-12-08-vrm-real-shots.md 「DeepSeek 审查整个站定」), on the
 * window's real Gene frame loop (tests/helpers/stand-still-run.ts) at 60 and 30 fps:
 *  - an automatic body motion showing when the hold starts is handed back through the R29c bridge (window-clips.ts handOff), never cut
 *    in one frame (before: the hold wrote the stand's weight under the body player, which took it for a base fade and stopped on that
 *    frame); its largest step is compared with the same motion's own natural end;
 *  - while it is in effect no automatic body motion or chat gesture of hers starts (the command asks her to stand still); once it has let
 *    go they start as always;
 *  - 「看鼠标」 (and pose sensing's look, the same pull) does not turn her head while it is in effect; a touch's head still follows.
 * A test command's action plays as always under the hold (unbound-stand-still.test.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { apart, stillRun, wander, type StillFrame } from './helpers/stand-still-run';
import { frameSteps, surprises } from './helpers/unbound-window';
import { max } from './helpers/unbound-gene';
import { stillLook } from '../src/unbound/window-mode/window-stand-still';
import { WindowLife } from '../src/unbound/window-mode/window-life';

const A = { seed: 7, idleSeed: 101, character: 'still-a' };
const steps = (frames: readonly StillFrame[]) => { const turns = frames.map(f => f.turns); return { step: max(frameSteps(turns)), surprise: max(surprises(turns).perFrame) }; };
const num = (v: number) => (v !== 0 && v < 0.01 ? v.toExponential(1) : v.toFixed(3));
const fmt = (d: { mm: number; deg: number }) => `${num(d.mm)} mm, ${num(d.deg)}°`;

for (const fps of [60, 30]) {
  test(`${fps} fps: an automatic body motion showing when 待机定格 starts is handed back through the bridge, no bigger a step than its own natural end`, async () => {
    const BODY = 3, HOLD = 3.67; // 0.67 s in: faded in to its full strength (DeepSeek's probe)
    const held = await stillRun(fps, 7, { body: [BODY], holdAt: HOLD }, A), free = await stillRun(fps, 16, { body: [BODY] }, A);
    const index = (t: number) => Math.round(t * fps);
    assert.ok(held.frames[index(HOLD) - 1].body, 'sanity: the body motion is showing when the hold is asked');
    const end = held.frames.findIndex((f, i) => i >= index(HOLD) && !f.body);
    // Its own natural end, the same motion on the same model without the hold: the yardstick.
    const naturalEnd = free.frames.findIndex((f, i) => i > index(BODY) + fps && !f.body);
    assert.ok(naturalEnd > 0 && free.frames[naturalEnd - 1].body, 'sanity: without the hold it plays to its own end');
    const handBack = steps(held.span(HOLD - 0.2, HOLD + 1.5)), natural = steps(free.frames.slice(naturalEnd - Math.round(0.6 * fps), naturalEnd + Math.round(0.5 * fps)));
    const playing = steps(free.span(HOLD - 0.2, HOLD + 1.5));
    console.log(`${fps} fps: hold over a showing body motion (ends at frame ${end}, the hold at ${index(HOLD)}, reason ${held.frames[end]?.bodyReason}, bridge ${held.frames[end]?.bridge}): `
      + `largest step ${handBack.step.toFixed(3)}°, surprise ${handBack.surprise.toFixed(3)}°; `
      + `its natural end ${natural.step.toFixed(3)}° / ${natural.surprise.toFixed(3)}°; the same span not held ${playing.step.toFixed(3)}° / ${playing.surprise.toFixed(3)}°`);
    assert.ok(end >= index(HOLD) && end <= index(HOLD) + 1, `it gives way at once (frame ${end}, the hold at ${index(HOLD)})`);
    assert.ok(held.frames[end].bridge, 'handed back through the bridge (window-clips.ts handOff), not cut');
    assert.notEqual(held.frames[end].bodyReason, 'finished', 'revoked by the gate (before: the player stopped by itself on a "base fade")');
    assert.ok(held.frames.slice(end).every(f => !f.body), 'and nothing of it starts again while the hold is in effect');
    const perFrame = 60 / fps;
    assert.ok(handBack.step <= Math.max(natural.step, playing.step) * 1.5 + 0.1 * perFrame, `no cut: largest step ${handBack.step.toFixed(3)}°`);
    assert.ok(handBack.surprise <= Math.max(natural.surprise, playing.surprise) * 1.5 + 0.05 * perFrame, `no unexpected step: ${handBack.surprise.toFixed(3)}°`);
  });
}

test('while 待机定格 is in effect no automatic body motion or chat gesture of hers starts; once it has let go they start as always', async () => {
  // Held at 2 s (its weight is exactly 1 from about 4.8 s); a body motion at 5.5 s and a chat gesture at 6.5 s (its grant leaves the view at
  // 9.5 s); let go at 10 s (exactly 0 about 2.8 s later), a body motion at 10.5 s while it eases out; then a body motion at 14 s and a chat
  // gesture at 17 s.
  const fps = 30, HOLD = 2, RELEASE = 10;
  const run = await stillRun(fps, 20, { holdAt: HOLD, releaseAt: RELEASE, body: [5.5, 10.5, 14], gesture: [6.5, 17] }, A);
  const during = (from: number, to: number) => run.span(from, to);
  assert.equal(run.frames[Math.round(5.5 * fps)].still, 1, 'sanity: the body motion is issued while the hold stands at full weight');
  assert.ok(during(HOLD, 13.5).every(f => !f.body), 'a body motion issued while held does not start (nor while the stand-still eases out)');
  assert.ok(during(HOLD, RELEASE).every(f => !f.chat), 'a chat gesture granted while held does not start');
  const zero = run.frames.findIndex((f, i) => i > RELEASE * fps && f.still === 0);
  assert.ok(zero > 0 && zero / fps < 13.5, `let go: the weight is 0 at ${(zero / fps).toFixed(2)} s`);
  assert.ok(during(14.5, 16.9).every(f => f.body), 'let go: the next body motion plays');
  assert.ok(during(17.5, 18.5).every(f => f.chat), 'and the next chat gesture');
});

for (const fps of [60, 30]) {
  test(`${fps} fps: a chat gesture showing when 待机定格 starts gives way at once and goes home, no bigger a step than when its reply ends`, async () => {
    const GESTURE = 1, HOLD = 2;
    const run = await stillRun(fps, 4, { gesture: [GESTURE], holdAt: HOLD }, A), free = await stillRun(fps, 14, { gesture: [GESTURE] }, A);
    const at = Math.round(HOLD * fps);
    assert.ok(run.frames[at - 1].chat, 'sanity: the gesture is showing when the hold is asked');
    assert.ok(run.frames[at].chat && run.frames[at].leaving, 'it gives way at once: let go, on its way home (not cut)');
    const home = run.frames.findIndex((f, i) => i > at && !f.chat);
    assert.ok(home > at && home - at <= 1.45 * fps && run.frames.slice(at, home).every(f => f.leaving), `home within a second and a half (${((home - at) / fps).toFixed(2)} s)`);
    assert.ok(run.frames.slice(home).every(f => !f.chat), 'and does not come back while held');
    const end = free.frames.findIndex((f, i) => i > at && (!f.chat || f.leaving));
    assert.ok(end > at, 'sanity: without the hold it plays on until its grant leaves the view (the reply is over, 3 s in), then gives way');
    const handBack = steps(run.span(HOLD - 0.2, HOLD + 1.5)), playing = steps(free.span(HOLD - 0.2, HOLD + 1.5));
    const natural = steps(free.frames.slice(end - Math.round(0.6 * fps), end + Math.round(1.5 * fps)));
    console.log(`${fps} fps: hold over a showing chat gesture: step ${handBack.step.toFixed(3)}°, surprise ${handBack.surprise.toFixed(3)}° `
      + `(the gesture playing on: ${playing.step.toFixed(3)}° / ${playing.surprise.toFixed(3)}°; given back when its reply ends, ${(end / fps).toFixed(2)} s: ${natural.step.toFixed(3)}° / ${natural.surprise.toFixed(3)}°)`);
    const perFrame = 60 / fps;
    assert.ok(handBack.surprise <= Math.max(playing.surprise, natural.surprise) * 1.5 + 0.1 * perFrame, `no unexpected step (R29c): ${handBack.surprise.toFixed(3)}°`);
    assert.ok(handBack.step <= Math.max(playing.step, natural.step) * 1.5 + 0.1 * perFrame, `no bigger a step than the gesture's own: ${handBack.step.toFixed(3)}°`);
  });
}

test('「看鼠标」 does not turn her head while 待机定格 is in effect (it does without it)', async () => {
  const fps = 30, cursor = (t: number) => ({ x: 0.8 * Math.sin(t * 1.3), y: 0.3 * Math.cos(t * 0.9) });
  const followed = await stillRun(fps, 12, { holdAt: 2, pointer: cursor }, A), plain = await stillRun(fps, 12, { holdAt: 2 }, A);
  const free = await stillRun(fps, 6, { pointer: cursor }, A), freePlain = await stillRun(fps, 6, {}, A);
  const looked = apart(free.frames.at(-1)!, freePlain.frames.at(-1)!), heldApart = apart(followed.frames.at(-1)!, plain.frames.at(-1)!);
  console.log(`the cursor's look: not held ${fmt(looked)} from the run without it; held ${fmt(heldApart)}; held over 3 s ${fmt(wander(followed.span(9, 12)))}`);
  assert.ok(looked.deg > 1, 'sanity: without the hold she turns to the cursor');
  assert.ok(heldApart.mm < 1e-3 && heldApart.deg < 1e-3, `held: the same place as without the cursor (${fmt(heldApart)})`);
  const w = wander(followed.span(9, 12));
  assert.ok(w.mm < 1e-3 && w.deg < 1e-3, `and still while the cursor moves (${fmt(w)})`);
});

test('stillLook: weight 0 is the same object; held, the cursor\'s pull (and pose sensing\'s aim, which it scales) goes, her head, face and glances stay', () => {
  const face = { gaze: { pull: 0.8, x: 0.1, y: -0.05, strength: 1, allowed: true, eyeYaw: 0.02, eyePitch: 0 }, head: { pitch: -0.07, yaw: 0.03, roll: 0 }, lids: 0.38 };
  assert.equal(stillLook(face, 0), face); assert.equal(stillLook(face, undefined), face);
  const held = stillLook(face, 1), half = stillLook(face, 0.5);
  assert.equal(held.gaze.pull, 0); assert.ok(Math.abs(half.gaze.pull - 0.4) < 1e-12, 'eased by the weight');
  assert.deepEqual({ ...held.gaze, pull: 0.8 }, face.gaze, 'the thinking glance and the mood\'s eye motions stay');
  assert.equal(held.head, face.head, 'a pat or a touch on her head (the face\'s head) stays'); assert.equal(held.lids, face.lids);
  // window-life.ts: pose sensing's aim is scaled by the same pull, so the held look turns neither to the cursor nor to you.
  const look = (pull: number) => new WindowLife(() => 0.5).frame({ dt: 1 / 60, pointer: { x: 0.9, y: 0.4 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false,
    aim: { x: 0.7, y: -0.2 }, face: { lids: 0, softLids: 0, ownsPat: false, gaze: { ...face.gaze, x: 0, y: 0, eyeYaw: 0, pull } } }).eyes;
  assert.ok(Math.abs(look(1).yaw) > 0.1, 'sanity: free, she looks where pose sensing aims');
  const ahead = look(0);
  assert.ok(Math.abs(ahead.yaw) < 1e-12 && Math.abs(ahead.pitch) < 1e-12, `held: ahead (${JSON.stringify(ahead)})`);
});
