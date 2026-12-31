import assert from 'node:assert/strict';
import test from 'node:test';
import { StickDrive, type StickFigure } from '../src/unbound/pull-stick';
import { STICK_KNOBS } from '../shared/unbound/pull-stick';

// I-297: the stick held against the edge of her display (she cannot go further: clampX) hands her to the next display.
function fixture(x: number, rand = () => 0) {
  const figure: StickFigure & { rootM: { x: number; z: number } } = { rootM: { x, z: -8 }, followTo(point) { (this as { rootM: { x: number; z: number } }).rootM = { ...this.rootM }; void point; } };
  const drive = new StickDrive({ viewerDistanceM: () => 0.55, clampX: xM => Math.max(-1, Math.min(1, xM)), clampDepth: d => d, random: rand }, STICK_KNOBS);
  return { figure, drive };
}
const run = (f: ReturnType<typeof fixture>, dx: number, from: number, to: number, step = 16) => {
  const out: (number | undefined)[] = [];
  for (let t = from; t <= to; t += step) out.push(f.drive.frame(f.figure, { dx, dy: 0 }, 0, t));
  return out;
};

test('leaning on the right edge for a while asks for the display on that side, once', () => {
  const f = fixture(1);
  const seen = run(f, 140, 0, 1500).filter(v => v !== undefined);
  assert.deepEqual(seen, [1]);
});

test('leaning left on the left edge asks for the left side', () => {
  const f = fixture(-1);
  assert.deepEqual(run(f, -140, 0, 1500).filter(v => v !== undefined), [-1]);
});

test('not at the edge, or leaning away from it, never asks', () => {
  assert.deepEqual(run(fixture(0), 140, 0, 3000).filter(v => v !== undefined), []);
  assert.deepEqual(run(fixture(1), -140, 0, 3000).filter(v => v !== undefined), []);
});

test('a short lean at the edge is just standing there: it needs a moment, and letting go starts it over', () => {
  const f = fixture(1);
  assert.deepEqual(run(f, 140, 0, 200).filter(v => v !== undefined), []);
  f.drive.reset();
  assert.deepEqual(run(f, 140, 1000, 1200).filter(v => v !== undefined), [], 'the dwell starts again after a let-go');
});

test('the wait is her own: it is drawn from a range, not one fixed number', () => {
  const first = (r: number) => { const f = fixture(1, () => r); const times: number[] = []; for (let t = 0; t <= 2000; t += 10) if (f.drive.frame(f.figure, { dx: 140, dy: 0 }, 0, t) !== undefined) times.push(t); return times[0]; };
  assert.ok(first(0) < first(1), `${first(0)} vs ${first(1)}`);
});

test('walking toward the edge but still some way from it (the goal overshoots the end of her range) never asks', () => {
  assert.deepEqual(run(fixture(0.8), 140, 0, 3000).filter(v => v !== undefined), []);
});
