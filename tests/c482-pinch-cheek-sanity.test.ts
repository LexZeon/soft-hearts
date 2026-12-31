// C-482: the pinch's cheeks trusted a blush probe's reading whenever the probe said "supported". A probe measured with a wrong frame (her
// cheeks on the back of her head, or left and right swapped) still says supported, and the hit region then landed behind her face or on the
// wrong side. A reading must now pass a model-independent check against her root's own frame (WindowBlush.cheekFrame: her +X/+Z in the head
// bone's space): the "left" cheek on the screen's left, the "right" one on the right, both in front of the eye midpoint, and the reading's own
// right/forward agreeing with the frame. A reading that fails falls back to the profile's cheeks (and those are checked too). Synthetic VRM and
// the bundled One (read only) are used to show the check accepts real readings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { pinchCheeks } from '../src/unbound/window-mode/window-blush';
import { faceFrame } from '../src/stage/face-frame';
import type { BlushAnchors, FaceFrame } from '../src/stage';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const FRAME: FaceFrame = { right: new Vector3(1, 0, 0), forward: new Vector3(0, 0, 1) };

/** A symmetric face (head-local, one eye distance = 1): eyes at y 0.2, mouth at -0.5, cheeks at -0.1, slightly in front of the eyes. */
function face(overrides: Partial<BlushAnchors> = {}): BlushAnchors {
  return {
    leftEye: [-0.5, 0.2, 0], rightEye: [0.5, 0.2, 0], mouth: [0, -0.5, 0],
    leftCheek: [-0.54, -0.1, 0.1], rightCheek: [0.54, -0.1, 0.1],
    leftNormal: [0, 0, 1], rightNormal: [0, 0, 1], forward: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0],
    eyeDistance: 1, boneEyeDistance: 1, eyeReference: 'model-profile', mouthEstimated: false,
    surfaceSource: 'local-face', materialIndices: [],
    ...overrides,
  };
}

test('C-482: a probe whose cheeks are behind her head falls back to the profile cheeks', () => {
  const backwards = face({ leftCheek: [-0.54, -0.1, -1], rightCheek: [0.54, -0.1, -1], leftNormal: [0, 0, -1], rightNormal: [0, 0, -1] });
  const fallback = face();
  assert.equal(pinchCheeks(backwards, fallback, false, null, FRAME).anchors, fallback);
});

test('C-482: a probe that swapped left and right falls back to the profile cheeks', () => {
  const swapped = face({ leftCheek: [0.54, -0.1, 0.1], rightCheek: [-0.54, -0.1, 0.1] });
  const fallback = face();
  assert.equal(pinchCheeks(swapped, fallback, false, null, FRAME).anchors, fallback);
});

test('C-482: a probe whose own right and forward disagree with her root is not trusted', () => {
  const turned = face({ right: [-1, 0, 0], forward: [0, 0, -1] });
  const fallback = face();
  assert.equal(pinchCheeks(turned, fallback, false, null, FRAME).anchors, fallback);
});

test('C-482: a reading that passes is kept, and without a frame the old behaviour is unchanged', () => {
  const measured = face();
  assert.equal(pinchCheeks(measured, null, false, null, FRAME).anchors, measured);
  // No frame to judge with: exactly the old choice (a caller that has no root, or a head whose root cannot be read).
  const backwards = face({ leftCheek: [-0.54, -0.1, -1], rightCheek: [0.54, -0.1, -1] });
  assert.equal(pinchCheeks(backwards, null, false, null).anchors, backwards);
});

test('C-482: when both the probe and the fallback fail, no cheek is offered (never the bad reading)', () => {
  const backwards = face({ leftCheek: [-0.54, -0.1, -1], rightCheek: [0.54, -0.1, -1] });
  const alsoBackwards = face({ leftCheek: [-0.54, -0.1, -2], rightCheek: [0.54, -0.1, -2] });
  assert.equal(pinchCheeks(backwards, alsoBackwards, false, null, FRAME).anchors, null);
});

/** The real fallback of a model, and the rest frame it was measured with (faceFrame itself, not the painter's new field): the check must
 * not reject a model's own measured face. */
async function realFallback(bytes: Uint8Array) {
  const standard = StandardBody.of(await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false }));
  const measure = measureWindowModel(standard.mesh, standard, false);
  try {
    measure.painter?.build(null, false);
    const frame = standard.head ? faceFrame(standard.head, standard.mesh) : null;
    return { fallback: measure.profile?.cheekAnchors ?? null, probe: measure.painter?.cheeks ?? null, frame };
  } finally { measure.painter?.dispose(); standard.dispose(); }
}

test('C-482: the check accepts the real cheeks of a synthetic VRM and of the bundled One (not a rule that rejects everything)', async () => {
  const synthetic = await realFallback(syntheticVrm({ face: 'full', body: 'full' }));
  assert.ok(synthetic.fallback && synthetic.frame, 'the synthetic fallback and the rest frame exist');
  assert.equal(pinchCheeks(null, synthetic.fallback, false, null, synthetic.frame).anchors, synthetic.fallback, 'the synthetic fallback passes');

  const one = await realFallback(new Uint8Array(await readFile('assets/bundled/one/one.vrm')));
  assert.ok(one.fallback && one.frame, 'the bundled One\'s fallback and the rest frame exist');
  assert.equal(pinchCheeks(null, one.fallback, false, null, one.frame).anchors, one.fallback, 'One\'s fallback (from its own eyes and mouth) passes');
});
