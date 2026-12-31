// The hand's clearance from her face, measured segment by segment against her own triangles (src/unbound/arm-reach-clearance.ts; wrist round
// 3, Codex T-1821, T-1828, T-1829, T-1830, T-1853, T-1858, T-1301). Synthetic ball heads (tests/helpers/head-balls.ts); neutral names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Vector3 } from 'three';
import { ballHead, MM, type Ball } from './helpers/head-balls';
import { measureHead } from '../src/unbound/arm-reach-head';
import { FINGER_HALF_M, HeadClearance, handSegments, TIP_SHARE } from '../src/unbound/arm-reach-clearance';
import { FAR_M } from '../src/unbound/arm-reach-push';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { ballRig, faceMorphs, runReach } from './helpers/wrist3a-run';
import { ArmReach } from '../src/unbound/arm-reach';

const M = 1 / MMD_UNIT_M;
/** A ball head (radius mm) and its clearance, with a free-standing "hand" of bones placed in the head's frame (mm). */
function head(balls: Ball[]) {
  const { mesh, head } = ballHead(balls);
  mesh.updateMatrixWorld(true);
  const shape = measureHead(mesh, head)!;
  return { mesh, head, shape, clear: new HeadClearance(shape) };
}
/** A chain of bones at the given places (mm, head frame), each a child of the scene (world = given). */
function bones(...at: [number, number, number][]): Bone[] {
  return at.map(p => { const b = new Bone(); b.position.set(...p).multiplyScalar(MM); b.updateMatrixWorld(true); return b; });
}
const mm = (m: number | null) => (m === null ? NaN : m * 1000);

test('a finger segment through her with both joints outside reads inside (Codex T-1830); the joints alone read clear', () => {
  const { head: h, clear, mesh } = head([{ radius: 90 }]);
  // Wrist far out; one finger: root, then two joints whose chord dips 2 mm under the surface at the equator.
  const [wrist, root, j2, j3] = bones([0, 0, 200], [0, 0, 150], [-45, 0, 88], [45, 0, 88]);
  const hand = handSegments(wrist, [[root, j2, j3]], [null], []);
  const tip = j3.position.clone().sub(j2.position).multiplyScalar(TIP_SHARE).add(j3.position); // the carried tip: farther out still
  assert.ok(tip.length() / MM > 90, 'the carried tip is outside too');
  const joints = handSegments(wrist, [[root, j2, j3]], [null], []);
  joints.segments = []; joints.carried = [];
  assert.ok(mm(clear.measure(h, joints)) > 2, `joints alone: clear (${mm(clear.measure(h, joints)).toFixed(2)} mm)`);
  assert.equal(mm(clear.measure(h, hand)), -FINGER_HALF_M * 1000, 'the segment passes through: 0 less half a finger');
  mesh.geometry.dispose();
});

test('25.9 mm straight out from the surface reads 25.9 less half a finger, exactly; the same whatever order the vertices come in (Codex T-1828, T-1853)', () => {
  const ball: Ball = { radius: 90, grid: [120, 100] };
  const a = head([ball]);
  const n = new Vector3(0.3, 0.2, 1).normalize();
  // The nearest point of a faceted sphere along n is a little inside 90 mm: take it from the surface itself, then go 25.9 mm out along its facing.
  const probe = n.clone().multiplyScalar(90 * MM), hit = { distance: 0, along: 0 };
  const surface = a.clear.triangles!;
  const near = (p: Vector3) => { surface.point(p.x, p.y, p.z, Infinity, hit); return hit.distance; };
  const inward = near(probe); // how far the facets sit inside the true sphere here
  const tipAt = n.clone().multiplyScalar(90 * MM + 25.9 * MM - inward);
  const [wrist, root, tip] = bones([0, 0, 400], [0, 0, 300], [tipAt.x / MM, tipAt.y / MM, tipAt.z / MM]);
  const reading = a.clear.measure(a.head, handSegments(wrist, [[root]], [tip], []))!;
  assert.ok(Math.abs(reading - (0.0259 - FINGER_HALF_M)) < 2e-5, `${mm(reading).toFixed(4)} mm`);
  // The same head with its vertices in reverse order (indices remapped): the same reading, bit for bit.
  const b = ballHead([ball]);
  const g = b.mesh.geometry, pos = g.getAttribute('position'), count = pos.count;
  for (const name of Object.keys(g.attributes)) { const at = g.getAttribute(name), s = at.itemSize, src = Float32Array.from(at.array as ArrayLike<number>); for (let i = 0; i < count; i++) for (let k = 0; k < s; k++) (at.array as Float32Array)[i * s + k] = src[(count - 1 - i) * s + k]; at.needsUpdate = true; }
  const idx = g.getIndex()!; for (let i = 0; i < idx.count; i++) idx.setX(i, count - 1 - idx.getX(i));
  b.mesh.updateMatrixWorld(true);
  const other = new HeadClearance(measureHead(b.mesh, b.head)!);
  assert.equal(other.measure(b.head, handSegments(wrist, [[root]], [tip], [])), reading);
  a.mesh.geometry.dispose(); g.dispose();
});

test('a finger with no tip bone is measured on past its last joint by its own last segment (T-1301)', () => {
  const { head: h, clear, mesh } = head([{ radius: 90 }]);
  // The last joint 20 mm out, the one before 40 mm out: the carried tip sits on the surface.
  const [wrist, root, j2, j3] = bones([0, 0, 200], [0, 0, 150], [0, 0, 130], [0, 0, 110]);
  const without = clear.measure(h, handSegments(wrist, [[root, j2, j3]], [null], []))!;
  const [tip] = bones([0, 0, 100]); // a real tip bone half as far on: it ends there
  const withTip = clear.measure(h, handSegments(wrist, [[root, j2, j3]], [tip], []))!;
  assert.ok(mm(without) < 1 - FINGER_HALF_M * 1000, `carried on to the surface (${mm(without).toFixed(2)} mm)`);
  assert.ok(Math.abs(mm(withTip) - (10 - FINGER_HALF_M * 1000)) < 0.6, `a tip bone ends it where it is (${mm(withTip).toFixed(2)} mm)`);
  mesh.geometry.dispose();
});

test('far from her face only the root box is opened, and the reading past FAR_M changes nothing the push does (Codex T-1858)', () => {
  const { head: h, clear, mesh } = head([{ radius: 90 }]);
  const [wrist, root, j2, j3] = bones([0, 0, 500], [0, 0, 450], [0, 0, 430], [0, 0, 410]);
  const hand = handSegments(wrist, [[root, j2, j3]], [null], []);
  const s = clear.triangles!;
  s.stats.boxes = s.stats.triangles = 0;
  assert.equal(clear.measure(h, hand, FAR_M), FAR_M);
  assert.equal(s.stats.triangles, 0, 'no triangle measured');
  assert.ok(mm(clear.measure(h, hand)) > 280, 'unlimited: the exact reading');
  mesh.geometry.dispose();
});

test('the real arm at her cheek: the limited reading moves the wrist exactly as the full one, 60 and 30 fps (Codex T-1858)', { timeout: 120_000 }, () => {
  const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
  const hole = (x: number, y: number, z: number) => !(x > 20 && y > -55 && y < -30 && z > 42);
  for (const fps of [60, 30]) {
    const run = (limited: boolean) => {
      const mesh = ballRig(faceMorphs([cap(90), { radius: 94, keep: hole }], 1), [28, 4, 87]), arm = new ArmReach(mesh);
      if (!limited) {
        const inner = arm as unknown as { sideClearance(side: unknown, beyond?: number): number | null };
        const full = inner.sideClearance.bind(arm);
        inner.sideClearance = side => full(side);
      }
      const r = runReach(mesh, 'left', fps, 4, { target: t => (t <= 3 ? { pose: 'cheek', weight: 1, wave: 0 } : null) }, arm);
      mesh.geometry.dispose();
      return r.frames.map(f => [...f.wrist, f.push]);
    };
    const a = run(true), b = run(false);
    assert.deepEqual(a, b, `${fps} fps: the same frames`);
    assert.ok(Math.max(...a.map(x => x[3])) > 1, `${fps} fps: the push did work here`);
  }
  void M;
});
