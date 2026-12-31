// Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1952): on a model change the small window fades the old
// model out for 350 ms; a V taken just before the change still raised the old wrist in that time. Now the beats let go the moment the change is
// asked for (what shows eases back from where it is) and none starts until the new model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';

const gates = { shown: true, asleep: false, armsHeld: false };
const say = (line: string) => { if (process.env.FINGER4_REPORT === '1') console.log(line); };
function raised(beats: WindowBeats, frames = 60): { left: number; right: number } {
  const seen = { left: 0, right: 0 };
  for (let k = 0; k < frames; k++) {
    const hands = beats.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }).hands;
    if (hands?.left) seen.left++;
    if (hands?.right) seen.right++;
  }
  return seen;
}

test('T-1952: a model change lets her beats go at once and starts none until the new model (the old wrist never rises in the fade)', async () => {
  const { UnboundWindowStage } = await import('../src/unbound/window-mode/window-stage');
  const asked: boolean[] = [];
  let released = 0;
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    modelGeneration: 1, lidFollow: { loading() {} }, body: { figure: {} }, presenceTarget: 1, presenceRate: 0, disposed: false,
    face: { beats: { release() { released++; } }, speechBeat: (_word: string, shown: boolean) => { asked.push(shown); return shown; } },
    faceShown: () => true, armsHeldNow: () => false, motions: { turnHands: { holding: [], beat() {} } }, pace: { wake() {} },
  });
  assert.equal(stage.speechBeat('v'), true, 'before the change');
  const load = stage.loadModel('B');
  assert.equal(released, 1, 'her beats let go the moment the change is asked for');
  assert.equal(stage.speechBeat('v'), false, 'none starts while the old model fades');
  assert.deepEqual(asked, [true, false]);
  stage.modelGeneration++; // another change: this load stops after its fade (nothing is cleared or loaded in this test)
  await load;
  // The beats themselves: a V taken a frame before the change never raises the hand once they let go; what shows eases back.
  const beats = new WindowBeats(); beats.canDraw = () => true;
  assert.equal(beats.play('v', gates), true);
  beats.frame(1 / 30, { armsHeld: false, naturalBlink: 0 });
  beats.release();
  assert.deepEqual(raised(beats, 20), { left: 0, right: 0 }, 'no hand request after the let-go');
});

// Codex T-1956: how far the hand had risen when the change came decides what you could see. A V not risen yet is dropped (nothing rises); one
// already on its way is let go by the arm layer's own let-go: it carries on the way it moved for a moment, slows and comes back (never stops
// dead, never jumps: each frame's wrist step stays within the V's own largest step), well below where the V alone would be by the fade's end.
// Bundled Gene, the small window's frame loop, 30 and 60 fps.
for (const fps of [30, 60] as const) {
  test(`T-1956, ${fps} fps: on a model change a V not risen yet never rises; one already up comes down over the fade without a jump`, async () => {
    const { turnHandsRun } = await import('./helpers/turn-hands-run');
    type Run = Awaited<ReturnType<typeof turnHandsRun>>;
    const steps = (r: Run) => r.frames.map((x, i) => i ? x.wrist.distanceTo(r.frames[i - 1].wrist) : 0);
    const none = await turnHandsRun({ fps, beat: null, waveAt: null, seconds: 2 }), alone = await turnHandsRun({ fps, beat: 'v', waveAt: null, seconds: 2 });
    const own = Math.max(...steps(alone));
    for (const at of [1 / 30, 4 / 30, 8 / 30, 16 / 30, 24 / 30]) {
      const leave = Math.max(1, Math.round(at * fps)), end = leave + Math.ceil(0.35 * fps); // the fade: 320 ms, cleared 30 ms after
      const r = await turnHandsRun({ fps, beat: 'v', waveAt: null, seconds: 2, leaveAt: leave });
      const off = r.frames.map((x, i) => x.wrist.distanceTo(none.frames[i].wrist));
      const fade = steps(r).slice(leave - 1, end), up = off[leave - 1], peak = Math.max(...off.slice(leave - 1, end));
      say(`  ${fps} fps, change at F${leave}: hand up ${up.toFixed(2)} mm (alone at the fade's end ${alone.frames[end - 1].wrist.distanceTo(none.frames[end - 1].wrist).toFixed(2)} mm), `
        + `highest in the fade ${peak.toFixed(2)} mm, at its end ${off[end - 1].toFixed(2)} mm; largest step ${Math.max(...fade).toFixed(3)} mm (the V's own ${own.toFixed(3)} mm)`);
      assert.ok(Math.max(...fade) <= own + 1e-6, `F${leave}: no step larger than the V's own`);
      const aloneEnd = alone.frames[end - 1].wrist.distanceTo(none.frames[end - 1].wrist);
      if (up < 0.1) assert.ok(peak < 1, `F${leave}: not risen yet: it never rises (${peak.toFixed(2)} mm)`);
      else assert.ok(off[end - 1] < aloneEnd, `F${leave}: let go: below the V alone by the fade's end (${off[end - 1].toFixed(2)} < ${aloneEnd.toFixed(2)} mm)`);
    }
  });
}
