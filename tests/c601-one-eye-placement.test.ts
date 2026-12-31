// DeepSeek c601 #3 (docs/claude/2026-12-19-deepseek-c601-fixes.md): the eye line her head points are measured from took its direction from
// the eyes' names. A one-eyed model whose only eye sits on her middle mirrored onto itself (a line of no length: no head point, no face turn,
// a hug's arrival with no goals), and one whose only eye is named for one side but sits on the other turned her head frame round (a point in
// front of her face came out behind it; her face read as turned away, π). The eyes now go to the side they sit on (model/eye-slots.ts
// eyePlacement, read once per model) and a middle eye's stand-in sits half a millimetre to each side of her middle.
//
// DeepSeek's repro fed eyeLineNow a reading whose eye and stand-in coincide: no reading can say which way her head points then, and the
// figure no longer makes one (its stand-in is never on the eye), so these tests go through the producer, as the figure does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Scene, Vector3 } from 'three';
import { eyePlacement, placedEyes, MIDLINE_HALF_SPAN_M } from '../src/unbound/model/eye-slots';
import { eyeLineNow, eyesSeenNow } from '../src/unbound/motion/eye-line';
import { headPointNow, faceTurnSeen } from '../shared/unbound/arrival/screen-frame';
import { FaceArrival, faceAimNow } from '../src/unbound/motion/arrive';
import { UNITS_PER_M as U } from '../src/unbound/figure';
import { headSteps, runOneEyeClose, type EyeSet } from './helpers/one-eye-hug-run';
import { subjectOf } from './helpers/gaze-real-head-run';

type P = { x: number; y: number; z: number };
/** Her head at 1.5 m facing +z (her left +x), turned `yaw` about the vertical; `eye` in its own frame (m). */
function headWith(yaw: number) {
  const scene = new Scene(), head = new Bone();
  head.position.set(0, 1.5 * U, 0); head.rotation.y = yaw; scene.add(head); scene.updateMatrixWorld(true);
  const at = (local: P): P => { const v = head.localToWorld(new Vector3(local.x * U, local.y * U, local.z * U)).divideScalar(U); return { x: v.x, y: v.y, z: v.z }; };
  return { head, at };
}
/** The reading the figure hands on (BodySense's eyes, oneEye and eyeStandIn) for one eye named `name` at `local` (head frame, m). */
function oneEyed(name: 'left' | 'right', local: P, yaw = 0) {
  const { head, at } = headWith(yaw), eye = at(local), named = name === 'left' ? { left: eye, right: null } : { left: null, right: eye };
  const placement = eyePlacement(named, name, head, U), read = placedEyes(named, name, head, U, placement);
  return { placement, read, eye, reading: { eyes: read.eyes, ...read.one } };
}
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) < tol;

test('one eye on her middle: the line still points across her head, so head points and her face turn are measured', () => {
  for (const yaw of [0, 0.4, -0.7]) for (const name of ['left', 'right'] as const) {
    const { placement, read, eye, reading } = oneEyed(name, { x: 0, y: 0, z: 0.1 }, yaw);
    assert.deepEqual(placement, { swap: false, side: name, mid: true }, 'on the middle: its name keeps the side');
    const line = eyeLineNow(reading)!;
    assert.ok(line, 'eye line');
    assert.deepEqual(eyesSeenNow(reading), [eye], 'only the real eye is there to be seen');
    const span = Math.hypot(line.left.x - line.right.x, line.left.y - line.right.y, line.left.z - line.right.z);
    assert.ok(near(span, 2 * MIDLINE_HALF_SPAN_M, 1e-9), `span ${span}`);
    // A point 5 cm in front of her face: in front of the eye along where her head points, its middle within half a millimetre of hers.
    const front = headPointNow(line, { across: 0, up: 0, forward: 0.05 })!;
    assert.ok(front, `${name} ${yaw}: headPointNow`);
    const want = { x: eye.x + 0.05 * Math.sin(yaw), y: eye.y, z: eye.z + 0.05 * Math.cos(yaw) };
    assert.ok(Math.hypot(front.x - want.x, front.y - want.y, front.z - want.z) <= MIDLINE_HALF_SPAN_M + 1e-9, `${name} ${yaw}: front ${JSON.stringify(front)} want ${JSON.stringify(want)}`);
    assert.ok(near(faceTurnSeen(line)!, yaw, 1e-9), `${name} ${yaw}: face turn ${faceTurnSeen(line)}`);
    assert.ok(faceAimNow(line, 0.03), 'the kiss aim below her eyes');
    assert.equal(read.one.oneEye, name);
  }
});

test('one eye on her middle: a hug arrival (her ear, a head point) has goals', () => {
  const lens = { camera: { x: 0, y: 1.5, z: 0 }, axis: { x: 0, y: 0, z: -1 }, heightPerM: 0.6, window: { left: -0.5, right: 0.5, top: 0.3, bottom: -0.3 } };
  const { reading } = oneEyed('left', { x: 0, y: 0, z: 0.1 }, Math.PI);
  const sense = { ...reading, root: { heading: 0 }, offsets: { lateral: 0, forward: 0, up: 0 }, tiptoeRise: 0 };
  const goals = new FaceArrival().goals({ point: { across: -0.02, up: -0.01, forward: -0.01 }, dropM: 0.03, distanceM: 0.3, spot: { u: 0.5, v: 0.1 }, weight: 1, toes: 1 },
    lens, sense, 1 / 60, { lateral: 0, forward: 0, vertical: 0 });
  assert.ok(goals, 'FaceArrival.goals');
});

test('one eye named for one side but sitting on the other: it is her eye on the side it sits on, and her head frame faces forward', () => {
  for (const yaw of [0, 0.5]) for (const [name, x] of [['left', -0.03], ['right', 0.03]] as const) {
    const { placement, read, eye, reading } = oneEyed(name, { x, y: 0, z: 0.1 }, yaw), side = x > 0 ? 'left' : 'right';
    assert.deepEqual(placement, { swap: false, side, mid: false });
    assert.equal(read.one.oneEye, side, 'the eye brought to the lens is the real one, on its real side');
    assert.deepEqual(read.eyes[side], eye);
    const line = eyeLineNow(reading)!, front = headPointNow(line, { across: 0, up: 0, forward: 0.05 })!;
    const mid = { x: 0.1 * Math.sin(yaw), z: 0.1 * Math.cos(yaw) };
    assert.ok(near(front.x, mid.x + 0.05 * Math.sin(yaw), 1e-9) && near(front.z, mid.z + 0.05 * Math.cos(yaw), 1e-9), `${name} at ${x}, ${yaw}: front ${JSON.stringify(front)}`);
    assert.ok(near(faceTurnSeen(line)!, yaw, 1e-9), `${name} at ${x}, ${yaw}: face turn ${faceTurnSeen(line)}`);
  }
});

test('names that match where the eyes sit read exactly as before (the stand-in is the mirror); two eyes named the other way round are put back', () => {
  const { head, at } = headWith(0.3);
  const L = at({ x: 0.03, y: 0, z: 0.1 }), R = at({ x: -0.03, y: 0, z: 0.1 });
  const right = placedEyes({ left: L, right: R }, null, head, U, eyePlacement({ left: L, right: R }, null, head, U));
  assert.deepEqual(right.line, { left: L, right: R });
  const swapped = placedEyes({ left: R, right: L }, null, head, U, eyePlacement({ left: R, right: L }, null, head, U));
  assert.deepEqual(swapped.line, { left: L, right: R }, 'two eyes named the other way round: her left is still her left');
  assert.deepEqual(swapped.eyes, { left: L, right: R });
  const one = oneEyed('left', { x: 0.03, y: 0, z: 0.1 }, 0.3);
  assert.ok(near(one.read.one.eyeStandIn!.x, R.x, 1e-12) && near(one.read.one.eyeStandIn!.z, R.z, 1e-12), 'the mirror, as before');
  // Not known yet (no head bone, an eye not read): by name, no stand-in, as before.
  assert.equal(eyePlacement({ left: L, right: null }, 'left', null, U), null);
  assert.deepEqual(placedEyes({ left: L, right: null }, 'left', null, U, null), { eyes: { left: L, right: null }, line: null, one: {} });
});

test('a full-screen hug arrives on a one-eyed model whose eye is on her middle or on the side its name does not say, as smoothly as on two eyes (60 and 30 fps)', () => {
  const lines: string[] = [];
  for (const [rig, fps] of [['A', 60], ['A', 30], ['B', 60]] as const) {
    const two = runOneEyeClose(rig, 'both', fps), step = headSteps(two);
    assert.ok(two.holdAt !== null && !two.cancelled);
    for (const eyes of ['middle', 'left on right'] as EyeSet[]) {
      const one = runOneEyeClose(rig, eyes, fps), s = headSteps(one);
      lines.push(`${rig} ${fps} ${eyes}: hold ${one.holdAt} (two ${two.holdAt}) ${one.cancelled ?? ''}; step ${s.mm.toFixed(3)} mm ${s.deg.toFixed(3)}° (two ${step.mm.toFixed(3)} / ${step.deg.toFixed(3)})`);
      assert.ok(one.holdAt !== null && !one.cancelled, lines.at(-1));
      // Mis-sided: the same eye span as two eyes, so the same hug (before: 0.73 s late at 60 fps, never on B). On her middle there is no eye
      // span to size her face by, so the hug's frame comes from her head's width alone (before: she never arrived, 'unreached' at ~12 s).
      assert.ok(Math.abs(one.holdAt - two.holdAt!) <= (eyes === 'middle' ? 0.5 : 2 / fps), lines.at(-1));
      assert.ok(s.mm <= step.mm * 1.25 + 0.05 && s.deg <= step.deg * 1.25 + 0.05, lines.at(-1));
    }
  }
  if (process.env.C601_REPORT) console.log(lines.join('\n'));
});

test('the shipped models and the synthetic VRM keep their eyes as named: her left eye sits on her left', async () => {
  for (const what of ['gene', 'mumi', 'one'] as const) {
    const subject = await subjectOf(what);
    try {
      subject.figure.frame(1 / 60); subject.figure.frame(1 / 60);
      const placement = (subject.figure as unknown as { eyeSet: { placement: unknown } }).eyeSet.placement;
      assert.deepEqual(placement, { swap: false, side: null, mid: false }, what);
    } finally { subject.dispose(); }
  }
  for (const version of ['1.0', '0.x'] as const) {
    const vrm = await subjectOf({ name: version, vrm: { version } });
    try {
      vrm.figure.frame(1 / 60); vrm.figure.frame(1 / 60);
      assert.deepEqual((vrm.figure as unknown as { eyeSet: { placement: unknown } }).eyeSet.placement, { swap: false, side: null, mid: false }, `synthetic VRM ${version}`);
    } finally { vrm.dispose(); }
  }
});
