import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry } from 'three';
import { measureArmHead } from '../src/unbound/measured-arm-head';

// Two glTF primitives may share all the attributes but have separate indices.
// Count the rest-pose reads directly so the regression does not depend on a wall-clock timeout.
function fixture() {
  const head = new Bone(), body = new SkinnedMesh();
  body.add(head);
  body.bind(new Skeleton([head]));
  const sphere = new SphereGeometry(1, 36, 24);
  const n = sphere.getAttribute('position').count;
  sphere.setAttribute('skinIndex', new Float32BufferAttribute(new Float32Array(4 * n), 4));
  sphere.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
  const indices = Array.from(sphere.getIndex()!.array);
  function part(used: number[] | null) {
    const geometry = sphere.clone();
    for (const [name, attr] of Object.entries(sphere.attributes)) geometry.setAttribute(name, attr);
    geometry.setIndex(used);
    const mesh = new SkinnedMesh(geometry);
    mesh.bind(body.skeleton, body.bindMatrix);
    const read = mesh.getVertexPosition.bind(mesh);
    const reads: number[] = [];
    mesh.getVertexPosition = (i, at) => { reads.push(i); return read(i, at); };
    return { mesh, reads };
  }
  return { head, body, part, indices, n };
}

test('VRM head: a part sharing a position block measures only its indexed vertices, once each', () => {
  const { head, body, part, indices } = fixture();
  const split = 3 * Math.floor(indices.length / 6);
  const halves = [indices.slice(0, split), indices.slice(split)];
  const parts = halves.map(part);
  const shape = measureArmHead(body, head, { meshes: parts.map(p => p.mesh), bone: slot => slot === 'head' ? head : null });
  for (const [i, { reads }] of parts.entries()) {
    const used = new Set(halves[i]);
    assert.equal(reads.length, used.size);
    assert.equal(new Set(reads).size, used.size);
    assert.ok(reads.every(v => used.has(v)));
  }
  assert.ok(shape && shape.surface.points.length >= 150);
});

test('VRM head: keep non-indexed points, but an empty index contributes no phantom vertices', () => {
  const { head, body, part, n } = fixture();
  const all = part(null), empty = part([]);
  measureArmHead(body, head, { meshes: [all.mesh, empty.mesh], bone: slot => slot === 'head' ? head : null });
  assert.equal(all.reads.length, n);
  assert.equal(empty.reads.length, 0);
});
