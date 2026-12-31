// T-1265 follow-up (docs/claude/2026-12-15-gaze-follows-real-head.md "后续"): a model born with one eye bone has a stand-in for the other
// (its real eye mirrored across her head) to measure her head points from, but the stand-in is never an eye that is read or seen; an eye she
// has that cannot be read now still means "not arrived". Codex's re-test: after the stand-in came in, one-eyed hugs never reached their hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eyeLineNow, eyesSeenNow, type EyeReading } from '../src/unbound/motion/eye-line';
import { FaceArrivalCheck } from '../src/unbound/motion/arrive';
import { frameWorst } from '../shared/unbound/arrival';
import type { LensView, V3 } from '../src/unbound/motion/lens-align';
import { headSteps, runOneEyeClose } from './helpers/one-eye-hug-run';

const L: V3 = { x: 0.13, y: 1.5, z: -0.3 }, R: V3 = { x: 0.07, y: 1.5, z: -0.3 };

test('eye line and seen eyes: two eyes, one eye by birth (either side), an eye not read now, no eyes', () => {
  const two: EyeReading = { eyes: { left: L, right: R } };
  assert.deepEqual(eyeLineNow(two), { left: L, right: R });
  assert.deepEqual(eyesSeenNow(two), [L, R]);
  const leftOnly: EyeReading = { eyes: { left: L, right: null }, oneEye: 'left', eyeStandIn: R };
  assert.deepEqual(eyeLineNow(leftOnly), { left: L, right: R }, 'the line takes the stand-in on the missing side');
  assert.deepEqual(eyesSeenNow(leftOnly), [L], 'only the real eye is there to be seen');
  const rightOnly: EyeReading = { eyes: { left: null, right: R }, oneEye: 'right', eyeStandIn: L };
  assert.deepEqual(eyeLineNow(rightOnly), { left: L, right: R });
  assert.deepEqual(eyesSeenNow(rightOnly), [R]);
  // An eye she has, not read this frame: unknown, whatever else is there.
  for (const s of [
    { eyes: { left: L, right: null } },
    { eyes: { left: null, right: R }, eyeStandIn: L },
    { eyes: { left: null, right: null }, oneEye: 'left', eyeStandIn: R },
    { eyes: { left: null, right: R }, oneEye: 'left', eyeStandIn: R },
    { eyes: { left: L, right: null }, oneEye: 'left' },
    { eyes: { left: null, right: null } },
  ] as EyeReading[]) {
    assert.equal(eyeLineNow(s), null, JSON.stringify(s));
    assert.equal(eyesSeenNow(s), null, JSON.stringify(s));
  }
});

test('the arrival check keeps a one-eyed face by its real eye and mouth, never the stand-in; an unread eye is never in the window', () => {
  const lens: LensView = { camera: { x: 0, y: 1.5, z: 0 }, axis: { x: 0, y: 0, z: -1 }, heightPerM: 0.6, window: { left: -0.5, right: 0.5, top: 0.3, bottom: -0.3 } };
  const body = { head: null, root: { heading: 0 }, offsets: { lateral: 0, forward: 0, up: 0 }, tiptoeRise: 0 };
  const check = (eyes: EyeReading) => new FaceArrivalCheck(0.3).frame(1 / 60, lens, { ...body, ...eyes }, 0.03, 0.05, null);
  const mouth: V3 = { x: 0.1, y: 1.45, z: -0.3 };
  // Her left eye only (the stand-in further toward the window's right edge than anything real).
  const one = check({ eyes: { left: null, right: R }, oneEye: 'right', eyeStandIn: L });
  const real = frameWorst(lens, [R, mouth])!, withStandIn = frameWorst(lens, [R, L, mouth])!;
  assert.ok(withStandIn > real + 0.1, 'the case tells them apart');
  assert.ok(one.worst !== null && Math.abs(one.worst - real) < 1e-9, `worst ${one.worst} (real eye and mouth ${real}, with the stand-in ${withStandIn})`);
  // Two eyes: both are seen.
  const two = check({ eyes: { left: L, right: R } });
  assert.ok(two.worst !== null && Math.abs(two.worst - withStandIn) < 1e-9);
  // Not read now (a two-eyed face missing one, a one-eyed face missing its own): not there, nothing measured.
  for (const eyes of [{ eyes: { left: null, right: R } }, { eyes: { left: null, right: null }, oneEye: 'right', eyeStandIn: L }] as EyeReading[])
    assert.deepEqual(check(eyes), { reached: false, worst: null, nearestM: null, aimM: null });
});

test('a full-screen hug arrives on one-eyed models as on two-eyed ones; an eye that cannot be read keeps it from arriving', () => {
  const lines: string[] = [];
  for (const [rig, fps] of [['A', 60], ['B', 60], ['A', 30]] as const) {
    const two = runOneEyeClose(rig, 'both', fps);
    assert.ok(two.holdAt !== null && !two.cancelled, `${rig} ${fps} two eyes: hold ${two.holdAt} ${two.cancelled}`);
    const step = headSteps(two);
    for (const eyes of ['left', 'right'] as const) {
      const one = runOneEyeClose(rig, eyes, fps), s = headSteps(one);
      lines.push(`${rig} ${fps} ${eyes}: hold ${one.holdAt} (two ${two.holdAt}) ${one.cancelled ?? ''}`);
      assert.ok(one.holdAt !== null && !one.cancelled, lines.at(-1));
      assert.ok(Math.abs(one.holdAt - two.holdAt) <= 2 / fps, lines.at(-1));
      // As smooth as the two-eyed hug (R29's unexpected step).
      assert.ok(s.mm <= step.mm * 1.25 + 0.05 && s.deg <= step.deg * 1.25 + 0.05, `${rig} ${fps} ${eyes}: step ${s.mm} mm ${s.deg}° (two ${step.mm} / ${step.deg})`);
    }
  }
  // No eyes: the old face station, as before.
  const none = runOneEyeClose('A', 'none', 60);
  assert.ok(none.holdAt !== null && !none.cancelled, `no eyes: ${none.holdAt} ${none.cancelled}`);
  // An eye she has that cannot be read from 6 s on: she never claims to be there and backs off (T-264), two-eyed or one-eyed.
  for (const [eyes, hidden] of [['both', 'left'], ['right', 'right']] as const) {
    const lost = runOneEyeClose('A', eyes, 60, { hide: t => t >= 6 ? [hidden] : [] });
    assert.equal(lost.holdAt, null, `${eyes}, ${hidden} unread: no hold`);
    assert.equal(lost.cancelled, 'unreached', `${eyes}, ${hidden} unread`);
  }
  // Read again after a moment: she still arrives.
  const back = runOneEyeClose('A', 'left', 60, { hide: t => t >= 6 && t < 7 ? ['left'] : [] });
  assert.ok(back.holdAt !== null && !back.cancelled, `left, unread 6–7 s: ${back.holdAt} ${back.cancelled}`);
});

test('a full-screen kiss arrives on one-eyed models (its eyes in the window: only the real one)', () => {
  for (const eyes of ['left', 'right'] as const) {
    const one = runOneEyeClose('B', eyes, 60, { kind: 'kiss' });
    assert.ok(one.holdAt !== null && !one.cancelled, `${eyes}: ${one.holdAt} ${one.cancelled}`);
  }
});
