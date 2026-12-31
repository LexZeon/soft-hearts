// The push of a hand at her face goes by time, not by drawn frames (src/unbound/arm-reach-push.ts; wrist round 3, Codex T-1827, T-1833,
// T-1859, T-1862, T-1840). At 60 fps it is the old per-frame law bit for bit; a redraw that took no time changes nothing; 30, 60 and 120 fps
// bring the hand back on the same clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLEAR_MIN_M, HOLD_BAND_M, PUSH_MAX_M, RETURN_M_PER_S, nextPush } from '../src/unbound/arm-reach-push';
import { Spring, substeps } from '../src/unbound/dynamics';

/** The law before (one step per drawn frame), as arm-reach.ts had it. */
const perFrame = (push: number, c: number | null) => {
  if (c !== null && c < 0.02) return Math.min(0.06, push + (0.02 - c) * 1.0);
  if (c !== null && c > 0.02 + 0.01) return Math.max(0, push - 0.0003);
  return push;
};
/** What advance() hands apply() for one frame at `fps`: its sub-steps added up. */
const frameTime = (fps: number) => { const { count, h } = substeps(1 / fps); let t = 0; for (let i = 0; i < count; i++) t += h; return t; };

test('with the hand having all of its push (seen = push), at 60 fps the push is the old per-frame law, bit for bit', () => {
  const dt = frameTime(60);
  for (const push of [0, 0.0003, 0.0127, 0.03, 0.0599, 0.06]) for (const c of [null, -0.05, -0.006, 0, 0.0101, 0.019999, 0.02, 0.025, 0.03, 0.030001, 0.05, 0.4]) {
    assert.equal(nextPush(push, c, dt), perFrame(push, c), `push ${push}, margin ${c}`);
  }
});

test('by the second: the same time at 30, 60 and 120 fps eases back the same and pushes the same; a redraw that took no time changes nothing (Codex T-1840)', () => {
  const run = (fps: number, seconds: number, margin: number, from: number) => { let p = from; for (let f = 0; f < Math.round(seconds * fps); f++) p = nextPush(p, margin, frameTime(fps)); return p; };
  for (const fps of [30, 60, 120]) {
    // Room: 0.018 m/s back. Two seconds from 60 mm leave 24 mm at every rate (before: 42 at 30 fps, 24 at 60, 0 at 120).
    assert.ok(Math.abs(run(fps, 2, 0.05, PUSH_MAX_M) - (PUSH_MAX_M - 2 * RETURN_M_PER_S)) < 1e-12, `${fps} fps: back at ${RETURN_M_PER_S} m/s`);
    // 1 mm missing while the hand has 2 mm of push: 3 mm asked, however many frames it is measured (a level, not a rate: Codex T-1842, T-1865).
    let p = 0.002; for (let f = 0; f < Math.round(0.1 * fps); f++) p = nextPush(p, CLEAR_MIN_M - 0.001, frameTime(fps), 0.002);
    assert.ok(Math.abs(p - 0.003) < 1e-12, `${fps} fps: what is missing on top of what the hand has (${p})`);
  }
  for (const c of [-0.01, 0.01, CLEAR_MIN_M + HOLD_BAND_M + 0.001]) assert.equal(nextPush(0.03, c, 0), 0.03, 'no time, no change');
  assert.equal(nextPush(0.03, 0.05, Number.NaN), 0.03, 'NaN is no time');
  // A hand idle for seconds (no apply) takes at most one long frame's worth (dynamics.ts MAX_FRAME_DELTA).
  assert.ok(Math.abs(nextPush(0.06, 0.05, 30) - (0.06 - RETURN_M_PER_S * 0.1)) < 1e-12);
});

test('a hand closing in on her through the springs: the push settles at what is missing, not at its cap, the same at 30, 60 and 120 fps and with dropped frames (Codex T-1842, T-1865, T-1872)', () => {
  // A 1-D stand-in for the arm: the hand would sit 5 mm off her; the push reaches it through a spring (7 Hz, eased: PUSH_SPRING in arm-reach.ts).
  const run = (frames: number[]) => {
    const seen = new Spring({ hz: 7, eased: true }), drawn = new Spring({ hz: 7, eased: true });
    let push = 0, peak = 0;
    for (const dt of frames) {
      const { count, h } = substeps(dt);
      for (let i = 0; i < count; i++) { seen.advance(h); drawn.advance(h); }
      seen.target = drawn.target = push;
      push = nextPush(push, 0.005 + drawn.value, dt, seen.value);
      peak = Math.max(peak, push);
    }
    return { push, peak };
  };
  const steady = (fps: number) => Array(Math.round(3 * fps)).fill(1 / fps);
  const need = CLEAR_MIN_M - 0.005;
  for (const fps of [30, 60, 120]) {
    const r = run(steady(fps));
    assert.ok(r.peak < need + 0.001 && r.push > need - 1e-9, `${fps} fps: settles at ${(r.push * 1000).toFixed(2)} mm, peak ${(r.peak * 1000).toFixed(2)} (needs ${need * 1000})`);
  }
  // Dropped frames (four, then eight at 60 fps): no more asked than at a steady rate.
  const drops = steady(60); drops.splice(20, 4, 4 / 60); drops.splice(60, 8, 8 / 60);
  const d = run(drops);
  assert.ok(d.peak < need + 0.001, `dropped frames: peak ${(d.peak * 1000).toFixed(2)} mm`);
  void HOLD_BAND_M;
});
