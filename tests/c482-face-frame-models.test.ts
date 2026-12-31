// C-482, audit of 7671d636b (the face-frame convention): "at rest she faces her root's +Z, screen-left is the root's -X". This is the
// guard across every kind of model the stage loads: a VRM 1.0, a VRM 0.x (the adapter turns its file-facing -Z into the root's +Z), MMD
// through MMDLoader (the bundled Gene) and the bundled VRM One. It also checks the frame's math itself under a turned head bone and a scaled
// (uniform and non-uniform) root, and that a degenerate head is refused rather than guessed. The bundled models are read only. Synthetic VRM
// and the packaged One/Gene only; nothing from a private model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Bone, Group, Vector3 } from 'three';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { faceFrame, orderEyes } from '../src/stage/face-frame';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { loadPublicGene } from './helpers/r05-public-gene-fixture';

interface Family { name: string; root: import('three').Object3D; head: Bone; eyes: Bone[]; dispose(): void }

/** A direction in `object`'s own space (its +X or +Z) carried into `head`'s local space, the independent yardstick for faceFrame. */
const directionInHead = (object: import('three').Object3D, head: import('three').Object3D, direction: Vector3) =>
  direction.clone().transformDirection(object.matrixWorld).transformDirection(head.matrixWorld.clone().invert()).normalize();
/** A point in root-local space. */
const inRoot = (root: import('three').Object3D, point: Vector3) => point.clone().applyMatrix4(root.matrixWorld.clone().invert());

async function vrmFamily(name: string, bytes: Uint8Array): Promise<Family> {
  const model = await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false });
  const head = model.bone('head');
  assert.ok(head, `${name}: a head`);
  return { name, root: model.object, head, eyes: [model.bone('eyeLeft'), model.bone('eyeRight')].filter((eye): eye is Bone => !!eye), dispose: () => model.dispose() };
}

async function families(): Promise<Family[]> {
  const out: Family[] = [];
  out.push(await vrmFamily('synthetic VRM 1.0', syntheticVrm({ face: 'full', body: 'full' })));
  out.push(await vrmFamily('synthetic VRM 0.x', syntheticVrm({ version: '0.x', face: 'full', body: 'full' })));
  out.push(await vrmFamily('bundled One (VRM 1.0)', new Uint8Array(await readFile('assets/bundled/one/one.vrm'))));
  const gene = await loadPublicGene();
  out.push({ name: 'bundled Gene (PMX via MMDLoader)', root: gene.mesh, head: gene.head, eyes: gene.eyes, dispose: () => gene.dispose() });
  return out;
}

for (const family of await families()) {
  test(`C-482 face frame · ${family.name}: her front is her root's +Z and her screen-left is the root's -X in the head's own axes`, () => {
    try {
      family.root.updateMatrixWorld(true); family.head.updateWorldMatrix(true, false);
      const frame = faceFrame(family.head, family.root);
      assert.ok(frame, 'the root frame is readable');
      const forward = directionInHead(family.root, family.head, new Vector3(0, 0, 1));
      const right = directionInHead(family.root, family.head, new Vector3(1, 0, 0));
      assert.ok(frame!.forward.distanceTo(forward) < 1e-9, `forward ${JSON.stringify(frame!.forward.toArray())} is root +Z`);
      assert.ok(frame!.right.distanceTo(right) < 1e-9, `right ${JSON.stringify(frame!.right.toArray())} is root +X`);

      // The eye pair really lies along her root's X, and orderEyes puts the screen-left eye (root -X) first.
      assert.equal(family.eyes.length, 2, 'two eyes');
      const headLocal = family.eyes.map(eye => eye.getWorldPosition(new Vector3()).applyMatrix4(family.head.matrixWorld.clone().invert()));
      const ordered = orderEyes(headLocal, frame);
      const orderedRootX = ordered.map(point => inRoot(family.root, point.clone().applyMatrix4(family.head.matrixWorld)).x);
      assert.ok(orderedRootX[0] < 0 && orderedRootX[1] > 0, `left eye at root x ${orderedRootX[0].toFixed(3)}, right at ${orderedRootX[1].toFixed(3)}`);

      // Her eyes are in front of the head bone's pivot on every bundled/synthetic model (the old "eye depth" guess happened to work here,
      // and the frame must agree with where the face really is).
      const headRoot = inRoot(family.root, family.head.getWorldPosition(new Vector3()));
      const eyeMidRoot = inRoot(family.root, ordered[0].clone().add(ordered[1]).multiplyScalar(0.5).applyMatrix4(family.head.matrixWorld));
      assert.ok(eyeMidRoot.z > headRoot.z, `eyes at root z ${eyeMidRoot.z.toFixed(3)} are in front of the head pivot ${headRoot.z.toFixed(3)}`);
    } finally { family.dispose(); }
  });
}

function transformedHead() {
  const root = new Group(); root.position.set(1, 2, 3); root.rotation.set(0.2, -0.7, 0.1); root.scale.set(2, 3, 0.5);
  const neck = new Bone(); neck.position.set(0, 1.3, 0); root.add(neck);
  const head = new Bone(); head.position.set(0, 0.15, 0.02); head.rotation.set(0.3, 1.2, -0.4); neck.add(head);
  root.updateMatrixWorld(true);
  return { root, neck, head };
}

test('C-482 face frame · a turned head bone under a rotated, non-uniformly scaled root reads the root axes, not the head\'s own', () => {
  const { root, head } = transformedHead();
  const frame = faceFrame(head, root);
  assert.ok(frame);
  // The yardstick is built from the same matrices but independently of faceFrame's inverse/transform order.
  assert.ok(frame!.forward.distanceTo(directionInHead(root, head, new Vector3(0, 0, 1))) < 1e-9);
  assert.ok(frame!.right.distanceTo(directionInHead(root, head, new Vector3(1, 0, 0))) < 1e-9);
  assert.ok(Math.abs(frame!.right.length() - 1) < 1e-9 && Math.abs(frame!.forward.length() - 1) < 1e-9, 'unit directions');
});

test('C-482 face frame · a uniformly scaled root gives the same directions; a negative-scale root still maps the root axes (the mirror is the model\'s, see the report)', () => {
  const { root, head } = transformedHead();
  const plain = faceFrame(head, root)!;
  root.scale.set(7, 7, 7); root.updateMatrixWorld(true);
  const uniform = faceFrame(head, root)!;
  assert.ok(uniform.forward.distanceTo(plain.forward) < 1e-9 && uniform.right.distanceTo(plain.right) < 1e-9, 'uniform scale changes no direction');

  // A mirror flips the root's handedness; the direction math still carries the root's own +X/+Z into the head. (The stage's "screen-left is
  // root -X" is a right-handed convention; a mirrored whole model shows root -X on the screen's right. No app path sets a negative root scale.)
  root.scale.set(-7, 7, 7); root.updateMatrixWorld(true);
  const mirrored = faceFrame(head, root)!;
  assert.ok(mirrored.forward.distanceTo(directionInHead(root, head, new Vector3(0, 0, 1))) < 1e-9);
  assert.ok(mirrored.right.distanceTo(directionInHead(root, head, new Vector3(1, 0, 0))) < 1e-9);
});

test('C-482 face frame · a degenerate head is refused (null), not guessed', () => {
  const { root, head } = transformedHead();
  head.scale.set(0, 0, 0); root.updateMatrixWorld(true);
  assert.equal(faceFrame(head, root), null);
});
