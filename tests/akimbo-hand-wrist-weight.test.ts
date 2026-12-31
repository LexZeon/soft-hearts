// AKIMBO7 F37 (updated for AKIMBO8): src/initiative/hand-thickness.ts read only vertices whose *heaviest* bone was the wrist, so a
// palm/glove vertex weighted 0.5 to the wrist and 0.5 to a finger was read or skipped by the order of its skinIndex entries. The config
// says `carried: 0.5`, so both orders count now; 0.45 to the wrist is still below the line (the task asks for "at least 0.5", not 0.4).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { handReach } from '../src/initiative/hand-thickness';

/** A forearm, a wrist and one finger; `vertices` are [x, y, z, wristWeight, fingerWeight, wristFirst] in the bind pose. */
function hand(vertices: readonly (readonly [number, number, number, number, number, boolean])[]) {
  const forearm = new Bone(), wrist = new Bone(), finger = new Bone();
  forearm.add(wrist); finger.position.set(1, 0, 0); wrist.add(finger);
  const points: number[] = [], index: number[] = [], weight: number[] = [];
  for (const [x, y, z, ww, fw, wristFirst] of vertices) {
    points.push(x, y, z);
    // skeleton order: 0 forearm, 1 wrist, 2 finger. The first entry is the heaviest only if it is >= the other.
    if (wristFirst) { index.push(1, 2, 0, 0); weight.push(ww, fw, 0, 0); }
    else { index.push(2, 1, 0, 0); weight.push(fw, ww, 0, 0); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  const mesh = new SkinnedMesh(g, new MeshBasicMaterial());
  mesh.add(forearm);
  mesh.bind(new Skeleton([forearm, wrist, finger]));
  mesh.updateMatrixWorld(true);
  const read = () => handReach({ meshes: [mesh], drawn: wrist, figure: mesh, wrist, hand: new Vector3(1, 0, 0), palm: new Vector3(0, -1, 0), length: 1, centre: 0.5 });
  return { read };
}

test('a 50/50 palm vertex is read whichever bone its skinIndex lists first', () => {
  const wristFirst = hand(Array.from({ length: 12 }, () => [0.5, -0.3, 0, 0.5, 0.5, true] as const)).read()!;
  const fingerFirst = hand(Array.from({ length: 12 }, () => [0.5, -0.3, 0, 0.5, 0.5, false] as const)).read()!;
  assert.equal(wristFirst.count, 12, 'the wrist listed first is read');
  assert.equal(fingerFirst.count, 12, 'the finger listed first is read too: the wrist carries half of it');
  assert.ok(Math.abs(fingerFirst.at(0, 0) - 0.3) < 1e-6, `the palm still reads its half thickness (${fingerFirst.at(0, 0)})`);
});

test('a palm mostly on the finger (0.55) with 0.45 on the wrist is below the 0.5 line and not read', () => {
  const read = hand(Array.from({ length: 12 }, () => [0.5, -0.3, 0, 0.45, 0.55, false] as const)).read()!;
  assert.equal(read.count, 0, '0.45 is below carried: 0.5; this is the boundary the task set, not the 0.4 the old note suggested');
});

test('a 0.6 wrist / 0.4 finger palm is read whichever bone comes first (it was read before, and stays read)', () => {
  const read = hand(Array.from({ length: 12 }, () => [0.5, -0.3, 0, 0.6, 0.4, false] as const)).read()!;
  assert.equal(read.count, 12);
});
