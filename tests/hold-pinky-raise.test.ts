// 2026-12-14 (after Codex T-820, docs/claude/2026-12-14-codex-c520-t820.md): her hand held out to hold yours (牵手) and her curled little
// finger (拉钩) had the high five's flaw on One. Their aims bore no mark, so the arm reach of a body whose head is measured from the model's
// skin (a VRM's standard body) dropped them: her arm hung 42.4 cm below her shoulder while the click target sat on that hanging hand, and
// a click counted. Now each use marks its own aim (aim-marks.ts), so her hand really comes out, and where a hand cannot carry the pose
// the other one does it (WindowGames.startHands). Real frame loop of the companion window (tests/helpers/high-five-run.ts), bundled models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buttonFrame, outFrame, runHighFive, type HighFiveRun } from './helpers/high-five-run';

/** Her hand all the way out at shoulder height (Gene and Mumi: 1–2 cm below it), not hanging; the click target on her palm whenever it shows. */
function handOut(run: HighFiveRun, side: 'left' | 'right') {
  assert.equal(run.started, true, `${run.model} ${run.scene}: starts`);
  assert.equal(run.side, side);
  const out = outFrame(run), button = buttonFrame(run);
  assert.ok(out && button, 'her hand gets all the way out and the click target shows');
  assert.ok(out.palmUpM > -0.08, `palm ${(out.palmUpM * 100).toFixed(1)} cm from her shoulder (hanging: −42.4)`);
  assert.ok(out.raised > 0.95, `her arm is out (${out.raised.toFixed(2)})`);
  assert.ok(out.fingersUpDeg < 90, `the hand points forward, not down (${out.fingersUpDeg.toFixed(1)}°)`);
  for (const f of run.frames.filter(f => f.anchor)) {
    assert.ok(Math.hypot(f.anchor!.x - f.palm.x, f.anchor!.y - f.palm.y) < 1, `t=${f.t}: the target sits on the palm`);
    assert.ok(f.raised > 0.4, `t=${f.t}: the arm is out (${f.raised.toFixed(2)}) while the target shows`);
  }
}

for (const scene of ['hold', 'pinky'] as const) {
  test(`One holds out her hand for ${scene}, and the click target is on it`, { timeout: 300_000 }, async () => {
    handOut(await runHighFive('one', 60, scene), 'right');
  });
  test(`a Gene whose right hand the reach cannot drive (no index root) does ${scene} with her left hand`, { timeout: 300_000 }, async () => {
    // In memory only: the bone is renamed in the parsed data, the file is never touched.
    // ui-zh-ok: MMD bone name inside the model file, not interface text
    handOut(await runHighFive('gene', 60, scene, { edit: d => { for (const b of d.bones) if (b.name === '右人指１') b.name = 'renamed-index'; } }), 'left');
  });
}
