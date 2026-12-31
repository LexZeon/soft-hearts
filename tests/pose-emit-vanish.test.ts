import assert from 'node:assert/strict';
import test from 'node:test';
import { poseEmitDue } from '../electron/senses/pose/emit-gate';
import { EMPTY_POSE_SIGNAL, type PoseSignal } from '../shared/senses/pose-signals';

// T-1033: when a position or head reading that already went out expires while she is still present, that goes out at once.
const face = { x: 0.5, y: 0.4 }, head = { yaw: 0, pitch: 10, distance: 0.6 };
const signal = (over: Partial<PoseSignal>): PoseSignal => ({ ...EMPTY_POSE_SIGNAL, present: true, facing: 'toward', face, head, ...over });
const base = { t: 1000, lastEmit: 1000 - 10, lastFace: face, lastHead: head, lastPresent: true, attending: false };

test('the vanishing of the sent face or head sends now, even just after the last signal', () => {
  assert.equal(poseEmitDue(base, signal({})), false, 'nothing changed: the regular rhythm');
  assert.equal(poseEmitDue(base, signal({ face: null, head: null, points: [] })), true, 'face and head expired');
  assert.equal(poseEmitDue(base, signal({ head: null })), true, 'head alone expired');
  assert.equal(poseEmitDue(base, signal({ face: null })), true, 'face alone expired');
});

test('it is one signal: once the empty reading went out, the next empty one waits for the regular rhythm', () => {
  const gone = signal({ face: null, head: null, points: [] });
  assert.equal(poseEmitDue({ ...base, lastFace: null, lastHead: null }, gone), false);
  assert.equal(poseEmitDue({ ...base, lastFace: null, lastHead: undefined }, gone), false);
});
