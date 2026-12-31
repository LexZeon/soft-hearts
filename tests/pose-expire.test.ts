import assert from 'node:assert/strict';
import test from 'node:test';
import { PoseFeatureTracker, type PoseSample } from '../electron/senses/pose/features';
import { UserGazeHost } from '../electron/senses/user-gaze';
import { parsePoseSignal } from '../shared/senses/pose-signals';

function good(t: number, shift = 0): PoseSample {
  const scores = new Float32Array(17), kpts = new Float32Array(34);
  [[285, 290], [313, 255], [257, 255], [345, 261], [225, 261], [397, 412], [173, 412]].forEach(([x, y], i) => {
    scores[i] = .95; kpts[2 * i] = x + shift; kpts[2 * i + 1] = y;
  });
  return { t, detected: true, detScore: .95, width: 640, height: 480, kpts, scores };
}
function ready() {
  const tracker = new PoseFeatureTracker();
  for (let t = 0; t <= 600; t += 100) tracker.push(good(t));
  const first = tracker.signal();
  assert.ok(first.present && first.face && first.head && first.points[1]);
  return { tracker, first };
}
const lost = (t: number): PoseSample => ({ t, detected: false, detScore: 0, kpts: null, scores: null });
const misses: Record<string, (t: number) => PoseSample> = {
  absent: lost,
  detectorOnly: t => ({ ...lost(t), detected: true, detScore: .95 }),
  scoresMissing: t => ({ ...good(t), scores: null }),
  tooFew: t => ({ ...good(t), scores: new Float32Array(17).fill(.95, 0, 3) }),
  width: t => ({ ...good(t), width: 15 }),
  height: t => ({ ...good(t), height: Infinity }),
};
for (const [name, sample] of Object.entries(misses)) {
  test('point hold on skipped tracking: ' + name, () => {
    const { tracker, first } = ready();
    for (const t of [700, 1599, 1600]) {
      tracker.push(sample(t));
      const s = tracker.signal();
      assert.deepEqual(s.face, first.face); assert.deepEqual(s.head, first.head); assert.deepEqual(s.points, first.points);
    }
    tracker.push(sample(1601));
    const expired = tracker.signal();
    assert.ok(expired.present && parsePoseSignal(expired));
    assert.equal(expired.face, null); assert.equal(expired.head, null); assert.deepEqual(expired.points, []);
    // A new shoulder observation must not uncover a stale head or any old facial keypoint.
    const partial = good(1620, 100);
    partial.scores!.fill(0, 0, 5); partial.scores!.fill(.9, 7, 9);
    tracker.push(partial);
    const recovered = tracker.signal();
    assert.ok(recovered.face && recovered.points[5]);
    assert.equal(recovered.head, null); assert.deepEqual(recovered.points.slice(0, 5), [null, null, null, null, null]);
    tracker.push(good(1700, 100));
    const next = tracker.signal();
    assert.ok(next.head && next.face && next.points[1] && next.face.x > first.face!.x + .1);
  });
}

test('stationary, presence-only output and the independent three-second presence grace', () => {
  const { tracker, first } = ready();
  for (let t = 700; t <= 4000; t += 100) tracker.push(good(t));
  assert.deepEqual(tracker.signal().head, first.head); assert.deepEqual(tracker.signal().face, first.face);
  const only = tracker.signal('presence-only');
  assert.ok(only.present); assert.equal(only.face, null); assert.equal(only.head, null); assert.deepEqual(only.points, []);
  tracker.push(lost(7000)); assert.ok(tracker.present);
  tracker.push(lost(7001)); assert.equal(tracker.present, false);
  tracker.push(good(7100)); assert.equal(tracker.present, false);
  tracker.push(good(7200)); assert.ok(tracker.signal().head);
});

test('T-1031: the host cannot refresh the missing direction after 1500 ms', () => {
  const { tracker } = ready();
  for (let t = 700; t <= 2100; t += 100) tracker.push(lost(t));
  const host = new UserGazeHost(() => 2100), rect = { x: 0, y: 0, width: 800, height: 800 };
  host.note(tracker.signal());
  const reading = host.read(rect, rect);
  assert.ok(reading?.present); assert.equal(reading.point, null); assert.equal(reading.turn ?? null, null);
});

test('independent timestamps: an already older head and nose expire before the fresh eyes', () => {
  const { tracker, first } = ready(), partial = good(1300);
  partial.scores![0] = 0;
  tracker.push(partial); tracker.push(lost(1601));
  const s = tracker.signal();
  assert.deepEqual(s.face, first.face); assert.deepEqual(s.points[1], first.points[1]);
  assert.equal(s.head, null); assert.equal(s.points[0], null);
});
