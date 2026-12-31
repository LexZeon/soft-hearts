// 叉腰 round 7 (docs/claude/2026-12-09-akimbo-round7.md): the palm's thickness read on any hand (src/initiative/hand-thickness.ts).
// The first two cases are DeepSeek's (AKIMBO6 F32): with 8–10 vertices the 90 % share was the farthest one, so one stray frill vertex
// lifted the whole hand on One and Mumi, where most spots hold 8–10. The rest are F36: a palm skinned smoothly onto the forearm and the
// fingers, a sparse palm, a flared cuff.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { HAND_THICKNESS, handReach, reachOf, spotReach } from '../src/initiative/hand-thickness';

test('a spot with 8, 9 or 10 vertices leaves its farthest one out', () => {
  for (const n of [8, 9, 10]) {
    const xs = [...Array(n - 1).fill(0.1), 0.9];
    assert.equal(reachOf(xs), 0.1, `${n} vertices: one stray vertex must not set the thickness (${reachOf(xs)})`);
  }
  // The 20-vertex case the round-six test pins stays as it was.
  assert.equal(reachOf(Array.from({ length: 20 }, (_, i) => i / 100)), 0.18);
});

/** A forearm, a wrist on it and one finger; vertices [x, y, z, weight on the wrist (the rest on the forearm)] in the bind pose. */
function hand(vertices: readonly (readonly [number, number, number, number])[]) {
  const forearm = new Bone(), wrist = new Bone(), finger = new Bone();
  forearm.add(wrist); finger.position.set(1, 0, 0); wrist.add(finger);
  const points: number[] = [], index: number[] = [], weight: number[] = [];
  for (const [x, y, z, w] of vertices) { points.push(x, y, z); index.push(1, 0, 0, 0); weight.push(w, 1 - w, 0, 0); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  const mesh = new SkinnedMesh(g, new MeshBasicMaterial());
  mesh.add(forearm);
  mesh.bind(new Skeleton([forearm, wrist, finger]));
  mesh.updateMatrixWorld(true);
  const read = () => handReach({ meshes: [mesh], drawn: wrist, figure: mesh, wrist, hand: new Vector3(1, 0, 0), palm: new Vector3(0, -1, 0), length: 1, centre: 0.5 });
  return { mesh, forearm, wrist, read };
}

test('handReach on a sparse palm (8 rigid vertices, one stray) reads the palm, not the stray', () => {
  const { read } = hand(Array.from({ length: 8 }, (_, i) => [0.5 + (i % 2) * 0.01, i === 7 ? -0.9 : -0.3, (i % 3 - 1) * 0.01, 1] as const));
  const reach = read();
  assert.ok(reach);
  assert.ok(Math.abs(reach.at(0, 0) - 0.3) < 1e-6, `the palm reads 0.3, the stray 0.9 (${reach.at(0, 0)})`);
});

test('a palm skinned smoothly onto the forearm is read whole, as the wrist alone carries it, whatever the forearm does', () => {
  // Twelve vertices 0.3 under the palm's centre, the wrist carrying 0.6 of each and the forearm 0.4 (round six read none of them).
  const { forearm, mesh, read } = hand(Array.from({ length: 12 }, (_, i) => [0.5 + (i % 3) * 0.02, -0.3, (i % 4 - 1.5) * 0.02, 0.6] as const));
  const still = read()!;
  assert.equal(still.count, 12);
  assert.ok(Math.abs(still.at(0, 0) - 0.3) < 1e-6, `${still.at(0, 0)}`);
  // The forearm bent alone (the wrist counter-turned, so the hand lies as it did): the drawn vertices move, the reading does not.
  forearm.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.6);
  forearm.children[0].quaternion.setFromAxisAngle(new Vector3(0, 0, 1), -0.6);
  mesh.updateMatrixWorld(true);
  const bent = read()!;
  assert.ok(Math.abs(bent.at(0, 0) - 0.3) < 1e-6, `the forearm's pose does not move it (${bent.at(0, 0)})`);
  // A vertex the wrist carries less than HAND_THICKNESS.carried of belongs to the forearm.
  assert.equal(hand([[0.5, -0.3, 0, HAND_THICKNESS.carried - 0.05]]).read()!.count, 0);
});

test('a sparse palm reads its nearest vertices where its little window holds too few', () => {
  // Five vertices round the palm's centre, none within 0.15 of it, the nearest 0.2 off: the window is empty, the nearest twelve read.
  const spots = [0, 1, 2, 3, 4].map(i => ({ s: 0.2 * Math.cos(i * 1.2566), u: 0.2 * Math.sin(i * 1.2566), reach: 0.3 }))
    .concat([5, 6, 7, 8].map(i => ({ s: 0.3 * Math.cos(i), u: 0.3 * Math.sin(i), reach: 0.4 })));
  assert.equal(spotReach(spots, 0, 0), 0.4, 'nine within reach: a high share of them, the farthest left out');
  assert.equal(spotReach(spots.slice(0, 5), 0, 0), 0, 'too few even round it: the fixed clearance');
  // Far from every vertex, nothing is read.
  assert.equal(spotReach(spots, 2, 0), 0);
});

test('a flared cuff behind the heel of the palm keeps the wrist off her, not the palm', () => {
  // As a flared cuff (0.8 palm lengths toward her) round the wrist, behind a palm 0.2 thick (AKIMBO6 F36).
  const cuff = Array.from({ length: 12 }, (_, i) => ({ s: -0.42 - (i % 3) * 0.04, u: (i % 4 - 1.5) * 0.03, reach: 0.8 }));
  const palm = Array.from({ length: 12 }, (_, i) => ({ s: -0.3 - (i % 3) * 0.03, u: (i % 4 - 1.5) * 0.03, reach: 0.2 }));
  assert.ok(Math.max(...cuff.map(x => x.s)) < HAND_THICKNESS.cuff && Math.min(...palm.map(x => x.s)) >= HAND_THICKNESS.cuff);
  // A wrist hit reads the cuff; a palm hit next to it, its window over both, reads only the palm.
  assert.equal(spotReach([...cuff, ...palm], -0.45, 0, true), 0.8);
  assert.equal(spotReach([...cuff, ...palm], -0.3, 0), 0.2);
  assert.equal(spotReach([...cuff, ...palm], -0.3, 0, true), 0.8, 'the same window with the cuff');
});
