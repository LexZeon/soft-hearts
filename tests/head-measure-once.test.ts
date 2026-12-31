import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { probeHeadContact } from '../src/stage/head-contact';
import { measureFace } from '../src/unbound/model/face-measure';

/** A head with two eye bones and `count` vertices around it, under a chain of parents as on a real model. */
function figure(count: number) {
  const root = new Bone(), neck = new Bone(), head = new Bone(), left = new Bone(), right = new Bone();
  root.add(neck); neck.add(head); head.add(left, right);
  head.position.y = 10; left.position.set(-0.5, 0.5, 0.8); right.position.set(0.5, 0.5, 0.8);
  const bones = [root, neck, head, left, right], geometry = new BufferGeometry();
  const points = Array.from({ length: count }, (_, i) => [Math.sin(i) * 0.7, 10.6 + (i % 17) * 0.08, Math.cos(i) * 0.7]).flat();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, (_, i) => [i % 5 === 0 ? 3 : i % 7 === 0 ? 4 : 2, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(root); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return { mesh, head, eyes: [left, right] };
}

test('measuring the head walks the bone chain a few times, not once or twice for every vertex', t => {
  const walks = t.mock.method(Object3D.prototype, 'updateWorldMatrix');
  const { mesh, head, eyes } = figure(2000);
  walks.mock.resetCalls();
  assert.equal(probeHeadContact(mesh, head, eyes, 12).source, 'eyes-and-scalp');
  assert.ok(walks.mock.callCount() < 200, `head contact: ${walks.mock.callCount()}`);
  walks.mock.resetCalls();
  measureFace(mesh, head, eyes, 0.08);
  assert.ok(walks.mock.callCount() < 200, `face: ${walks.mock.callCount()}`);
});
