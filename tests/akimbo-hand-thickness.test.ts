// 叉腰 round six (src/initiative/hand-thickness.ts): what the hand's own mesh reaches toward her keeps its bones off her, spot by spot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { HAND_THICKNESS, clearedSamples, handReach, reachOf, type HandReach } from '../src/initiative/hand-thickness';
import type { SideSample } from '../src/initiative/waist-measure';

test('a spot takes a high share of its vertices, not the farthest one; too few keep the fixed clearance', () => {
  const xs = Array.from({ length: 20 }, (_, i) => i / 100);
  assert.equal(reachOf(xs), 0.18, 'the 90th share of 0 … 0.19');
  assert.equal(reachOf([...xs, 5]), xs[Math.floor(0.9 * 21)], 'one stray vertex far out does not set it');
  assert.equal(reachOf(xs.slice(0, HAND_THICKNESS.min - 1)), 0, 'too few vertices: unread');
  assert.equal(reachOf(Array(20).fill(-0.1)), 0, 'all on the back of the hand: nothing reaches toward her');
});

const sample = (part: SideSample['part'], s: number, u: number, clear: number): SideSample =>
  ({ s, u, clear, row: 0, part, p: new Vector3(), pl: null, w: 0 });

test('each wrist, palm and knuckle hit keeps the larger of its clearance and what the hand reaches there; digits keep their own', () => {
  const reach: HandReach = { at: (s, u) => (s < 0 && Math.abs(u) < 0.2 ? 0.5 : 0.1), count: 100 };
  const length = 2;
  const out = clearedSamples([sample('palm', -0.5, 0, 0.44), sample('palm', 0.5, 0, 0.44), sample('wrist', -1, 1, 0.48), sample('finger', -0.5, 0, 0.28)], reach, length);
  assert.equal(out[0].clear, 1, 'a thick spot (0.5 palm lengths) raises it');
  assert.equal(out[1].clear, 0.44, 'a thin spot keeps the fixed clearance');
  assert.equal(out[2].clear, 0.48, 'read at its own place across the hand');
  assert.equal(out[3].clear, 0.28, 'a finger hit is the digits\' (their points carry their own)');
});

test('the reach is read in the wrist\'s own frame, whatever way the hand is turned now', () => {
  // A wrist with one finger bone; the palm's normal toward the pads is −y at rest, the hand along +x. Twelve vertices hang 0.3 below
  // the wrist's line under the palm's centre, twelve on the back of the hand.
  const wrist = new Bone(), finger = new Bone();
  finger.position.set(1, 0, 0); wrist.add(finger);
  const points: number[] = [], index: number[] = [], weight: number[] = [];
  for (let i = 0; i < 12; i++) { points.push(0.5 + (i % 3) * 0.02, -0.3, (i % 4 - 1.5) * 0.02); index.push(0, 0, 0, 0); weight.push(1, 0, 0, 0); }
  for (let i = 0; i < 12; i++) { points.push(0.5, 0.2, 0); index.push(0, 0, 0, 0); weight.push(1, 0, 0, 0); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  const mesh = new SkinnedMesh(g, new MeshBasicMaterial());
  mesh.add(wrist);
  mesh.bind(new Skeleton([wrist, finger]));
  // Turned now: the wrist rolled a quarter about the hand.
  wrist.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  mesh.updateMatrixWorld(true);
  const reach = handReach({ meshes: [mesh], drawn: wrist, figure: mesh, wrist, hand: new Vector3(1, 0, 0), palm: new Vector3(0, -1, 0), length: 1, centre: 0.5 });
  assert.ok(reach);
  assert.ok(Math.abs(reach.at(0, 0) - 0.3) < 1e-6, `the pads' side 0.3 below (${reach.at(0, 0)})`);
  assert.equal(reach.at(0.45, 0), 0, 'nothing read past the spot');
});
