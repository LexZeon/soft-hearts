// Codex T-820: after a game she offers a high five. On One (a VRM: her head is measured from the model's skin, T-756) the plain raised palm
// was dropped by the arm reach, so her hand hung down while the click target sat on it and a click counted. Now the raised palm is the high
// five's own marked aim (arm-reach.ts mayDrive), so on every model whose arm the reach drives her palm really rises and faces you, and the
// click target is that palm. Where the right palm cannot rise but the left can, the left one does it; where neither can, the offer is refused
// (Codex's guard, tests/high-five-capability.test.ts). Real frame loop of the companion window (tests/helpers/high-five-run.ts), bundled models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buttonFrame, outFrame, runHighFive, type HighFiveRun } from './helpers/high-five-run';

function raisedPalm(run: HighFiveRun, side: 'left' | 'right') {
  assert.equal(run.started, true, `${run.model}: the high five starts`);
  assert.equal(run.side, side);
  const out = outFrame(run), button = buttonFrame(run);
  assert.ok(out && button, 'her hand gets all the way out and the click target shows');
  assert.ok(out.palmUpM > 0.15, `palm ${(out.palmUpM * 100).toFixed(1)} cm above her shoulder`);
  assert.ok(out.facingDeg < 30, `palm faces you (${out.facingDeg.toFixed(1)}°)`);
  assert.ok(out.fingersUpDeg < 35, `fingers up (${out.fingersUpDeg.toFixed(1)}°)`);
  // The click target is the palm on every frame it shows, and it only shows while the arm is well on its way up.
  for (const f of run.frames.filter(f => f.anchor)) {
    assert.ok(Math.hypot(f.anchor!.x - f.palm.x, f.anchor!.y - f.palm.y) < 1, `t=${f.t}: the target sits on the palm`);
    assert.ok(f.raised > 0.4, `t=${f.t}: the arm is up (${f.raised.toFixed(2)}) while the target shows`);
  }
}

test('One raises her palm for a high five, and the click target is on it (Codex T-820)', { timeout: 300_000 }, async () => {
  raisedPalm(await runHighFive('one', 60, 'high-five'), 'right');
});

test('a Gene whose right hand the reach cannot drive (no index root) gives the high five with her left hand', { timeout: 300_000 }, async () => {
  // In memory only: the bone is renamed in the parsed data, the file is never touched.
  // ui-zh-ok: MMD bone name inside the model file, not interface text
  const run = await runHighFive('gene', 60, 'high-five', { edit: d => { for (const b of d.bones) if (b.name === '右人指１') b.name = 'renamed-index'; } });
  raisedPalm(run, 'left');
  assert.equal(run.armsCan, false, 'both-hand features stay off on this body (ArmReach.available, unchanged)');
});

test('full screen: the same palm rises through HerOutGames, built with the page\'s figure (out-page.ts)', { timeout: 300_000 }, async () => {
  const { readFileSync } = await import('node:fs');
  const { windowVrm } = await import('./helpers/unbound-vrm');
  const { HerOutGames } = await import('../src/unbound/her/out-games');
  const { NEUTRAL_HAND_STYLE } = await import('../shared/behaviors/hands/knobs');
  const w = await windowVrm(new Uint8Array(readFileSync('assets/bundled/one/one.vrm')));
  const games = new HerOutGames(null, () => ({ camera: w.camera, width: w.window.width, height: w.window.height }), () => w.figure);
  games.attach(w.figure.mesh);
  try {
    const zero = { pitch: 0, yaw: 0, roll: 0 };
    const step = () => {
      const g = games.frame(1 / 60, { pointer: null });
      w.body.frame(1 / 60, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false,
        face: { head: zero, torso: g.torso, expr: {}, exprNamed: {}, hands: g.hands, lids: 0, softLids: 0, blink: 0, performing: false } as never });
      games.after();
    };
    step();
    assert.equal(games.stage.startHands({ use: 'high-five', style: NEUTRAL_HAND_STYLE }), true);
    for (let i = 0; i < 120; i++) step();
    assert.ok(w.figure.handsUp > 0.95, `her arm is up (${w.figure.handsUp.toFixed(2)})`);
    assert.ok(games.stage.handsAnchor(), 'the click target shows');
  } finally { games.dispose(); w.close(); }
});
