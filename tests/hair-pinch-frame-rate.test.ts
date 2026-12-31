// DeepSeek c582 §5: the hair spring's step count came from ceil(duration * 240) (so 1/30 s could be 8 or 9 ticks: float noise) and a frame
// longer than 1/30 s moved it by only 1/30 s (slower than the clock below 30 fps). Now it runs fixed 1/240 s ticks on the time it is given
// (down to 5 fps; a longer frame is a stall), so the same hold, release and tap give the same positions at the same moments at any frame rate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HairPinchSpring, hairFrameTime } from '../src/stage/hair-pinch-spring';

const RATES = [5, 8, 10, 12, 15, 20, 24, 30, 45, 60, 75, 120, 144, 240];
/** Hold for a second, release, and read the tip at whole seconds (every rate has a frame there). */
function releaseRun(fps: number, profile: 'soft' | 'natural'): number[] {
  const a = new HairPinchSpring(profile); a.hold(.3, .1);
  const out: number[] = [];
  for (let i = 1; i <= 3 * fps; i++) {
    if (i === fps + 1) a.release();
    const q = a.step(1 / fps);
    if (i % fps === 0) out.push(q.tipX, q.x);
  }
  return out;
}
function tapRun(fps: number): number[] {
  const a = new HairPinchSpring(); a.flick(.15, .05);
  const out: number[] = [];
  for (let i = 1; i <= 2 * fps; i++) { const q = a.step(1 / fps); if (i % fps === 0) out.push(q.tipX, q.tipY, q.x); }
  return out;
}

test('hold, release and tap land in the same place at the same time at 5 to 240 fps', () => {
  for (const profile of ['natural', 'soft'] as const) {
    const ref = releaseRun(240, profile);
    for (const fps of RATES) releaseRun(fps, profile).forEach((v, i) => assert.ok(Math.abs(v - ref[i]) < 1e-6, `${profile} ${fps} fps, reading ${i}: ${v} against ${ref[i]}`));
  }
  const ref = tapRun(240);
  for (const fps of RATES) tapRun(fps).forEach((v, i) => assert.ok(Math.abs(v - ref[i]) < 1e-6, `tap ${fps} fps, reading ${i}: ${v} against ${ref[i]}`));
});

test('a frame moves the hair by the time it took, down to 5 fps; a longer one is a stall and moves it by 1/30 s', () => {
  for (const dt of [1 / 240, 1 / 60, 1 / 30, 1 / 24, 1 / 15, 1 / 12, 0.1, 1 / 5]) assert.equal(hairFrameTime(dt), dt);
  for (const dt of [0.21, 0.5, 2]) assert.equal(hairFrameTime(dt), 1 / 30);
  for (const dt of [0, -1, NaN, Infinity] /* no time */) assert.equal(hairFrameTime(dt), 0);
});
