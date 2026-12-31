// C-482: vrm-blush's pinch fallback found the two eyes by splitting the eye surface on the HEAD BONE's local x. That is only the eye pair's
// axis when the head bone's own axes happen to be her root's: a VRM head bone may be authored turned (Charakuru exports one turned 180° about Y;
// a general exporter can turn it by any angle). With the geometry kept in place and only the head's axes turned, the eye surface was split across
// the wrong direction, so the two "eyes" collapsed toward the midline or the fallback fell back to the eye BONES (look-at pivots, much closer
// together than the eyes on a VRoid model) and the cheeks moved to the nose. The split now uses her root's +X carried into the head (face-frame),
// the same frame cheekAnchorsFrom orders and fronts with. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { standardBlush } from '../src/unbound/her/vrm-blush';
import type { BlushAnchors } from '../src/stage';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { turnHeadBy } from './helpers/turned-head-any';

/** The full-face model with its face SKIN primitive removed (material 1): the blush probe finds no cheek surface, so the pinch's cheeks can
 * only come from vrm-blush's fallback (surfaceEyes first, the eye bones second). The eye surface (both irises) is still there. */
function eyeSurfaceOnly(bytes: Uint8Array): Uint8Array {
  const json = readGlbJson(bytes)! as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const face = json.meshes.find((mesh: { name: string }) => mesh.name === 'Face');
  face.primitives = face.primitives.filter((primitive: { material?: number }) => primitive.material !== 1);
  return glbWithJson(bytes, json);
}

interface WorldFace { cheeks: BlushAnchors; leftCheek: Vector3; rightCheek: Vector3; leftEye: Vector3; rightEye: Vector3; mouth: Vector3 }
async function fallbackAt(angle: number): Promise<WorldFace> {
  const bytes = turnHeadBy(eyeSurfaceOnly(syntheticVrm({ face: 'full', body: 'full' })), angle * Math.PI / 180);
  const standard = StandardBody.of(await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false }));
  const painter = standardBlush(standard);
  try {
    assert.ok(painter, 'the VRM gets a blush painter');
    painter.build(null, false);
    const cheeks = painter.cheeks;
    assert.ok(cheeks, `the fallback cheeks exist (${painter.reason})`);
    assert.equal(cheeks.eyeReference, 'model-profile', 'they are the pinch fallback, not a probe reading');
    const head = standard.head!; head.updateWorldMatrix(true, false);
    const world = (point: readonly number[]) => new Vector3().fromArray(point).applyMatrix4(head.matrixWorld);
    return { cheeks, leftCheek: world(cheeks.leftCheek), rightCheek: world(cheeks.rightCheek),
      leftEye: world(cheeks.leftEye), rightEye: world(cheeks.rightEye), mouth: world(cheeks.mouth) };
  } finally { painter?.dispose(); standard.dispose(); }
}

for (const angle of [30, 90, 135]) {
  test(`C-482: a head bone turned ${angle}° (geometry kept in place) still measures the fallback cheeks from the eye surface, not the eye bones`, async () => {
    const straight = await fallbackAt(0), turned = await fallbackAt(angle);
    const distance = (a: Vector3, b: Vector3) => a.distanceTo(b);
    // Only the head's own axes changed: every measured point is in the same world place, so the fallback must be too. The eye bones
    // (look-at pivots, closer than the irises) would move the cheeks inward; the old x split would find no two halves at all.
    assert.ok(distance(straight.leftCheek, turned.leftCheek) < 0.01, `left cheek moved ${distance(straight.leftCheek, turned.leftCheek).toFixed(3)}`);
    assert.ok(distance(straight.rightCheek, turned.rightCheek) < 0.01, `right cheek moved ${distance(straight.rightCheek, turned.rightCheek).toFixed(3)}`);
    assert.ok(distance(straight.leftEye, turned.leftEye) < 0.01, 'the measured eye line is the eye surface');
    assert.ok(distance(straight.rightEye, turned.rightEye) < 0.01, 'the measured eye line is the eye surface');
    assert.ok(distance(straight.mouth, turned.mouth) < 0.01, 'the mouth is unchanged');
    for (const face of [straight, turned]) {
      assert.ok(face.leftCheek.x < face.rightCheek.x, 'the "left" cheek is on the screen\'s left');
      assert.ok(Math.min(face.leftEye.y, face.rightEye.y) > face.leftCheek.y, 'the cheeks are below the eyes');
      assert.ok(face.leftCheek.y > face.mouth.y, 'the cheeks are above the mouth');
    }
  });
}
