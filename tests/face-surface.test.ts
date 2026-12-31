// The head's triangles as the arm layer measures a hand against them (src/unbound/face-surface.ts; wrist round 3, Codex T-1828 / T-1829 /
// T-1830). Exact against measuring every triangle; the same for any order of the same triangles; a segment whose two ends are outside but
// which passes through a triangle reads 0; a limit only says "nothing nearer", never changes a reading inside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Line3, Triangle, Vector3 } from 'three';
import { FaceSurface, segmentSegment } from '../src/unbound/face-surface';

/** A latitude-longitude sphere (radius r, nx × ny cells) as triangles and outward corner normals. */
function sphere(r: number, nx: number, ny: number, keep: (p: Vector3) => boolean = () => true): { corners: number[]; normals: number[] } {
  const p = (i: number, j: number) => { const phi = Math.PI * j / ny, th = 2 * Math.PI * i / nx; return new Vector3(r * Math.sin(phi) * Math.sin(th), r * Math.cos(phi), r * Math.sin(phi) * Math.cos(th)); };
  const corners: number[] = [], normals: number[] = [];
  const push = (...v: Vector3[]) => { if (!v.every(keep) || new Triangle(...v as [Vector3, Vector3, Vector3]).getArea() < 1e-12) return; for (const x of v) { corners.push(x.x, x.y, x.z); const n = x.clone().normalize(); normals.push(n.x, n.y, n.z); } };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { push(p(i, j), p(i, j + 1), p(i + 1, j + 1)); push(p(i, j), p(i + 1, j + 1), p(i + 1, j)); }
  return { corners, normals };
}
const tris = (corners: number[]) => Array.from({ length: corners.length / 9 }, (_, t) => new Triangle(...[0, 1, 2].map(k => new Vector3().fromArray(corners, 9 * t + 3 * k)) as [Vector3, Vector3, Vector3]));
function brutePoint(all: Triangle[], p: Vector3): number { let best = Infinity; const q = new Vector3(); for (const t of all) best = Math.min(best, t.closestPointToPoint(p, q).distanceTo(p)); return best; }
function bruteSegment(all: Triangle[], a: Vector3, b: Vector3): number {
  // Dense sampling of the segment (an upper bound) is compared within its step; crossing is checked exactly by the ray test below.
  let best = Infinity;
  const line = new Line3(a, b), q = new Vector3(), x = new Vector3();
  for (let k = 0; k <= 400; k++) { line.at(k / 400, x); for (const t of all) best = Math.min(best, t.closestPointToPoint(x, q).distanceTo(x)); }
  return best;
}
let seed = 11;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('point and segment queries match measuring every triangle', () => {
  const { corners, normals } = sphere(90, 36, 24);
  const surface = new FaceSurface(corners, normals), all = tris(corners);
  for (let k = 0; k < 60; k++) {
    const dir = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), p = dir.clone().multiplyScalar(40 + 100 * rand());
    const hit = surface.point(p.x, p.y, p.z);
    assert.ok(Math.abs(hit.distance - brutePoint(all, p)) < 1e-9, `point ${k}`);
    assert.equal(Math.sign(hit.along), p.length() > 90 ? 1 : -1, `facing ${k}`);
    const q = p.clone().add(new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(60));
    const d = surface.segment(p.x, p.y, p.z, q.x, q.y, q.z), brute = bruteSegment(all, p, q);
    assert.ok(d <= brute + 1e-9 && d >= brute - 60 / 400, `segment ${k}: ${d} vs sampled ${brute}`);
  }
});

test('a segment with both ends outside that passes through a triangle reads 0 (Codex T-1830)', () => {
  const { corners, normals } = sphere(90, 36, 24), surface = new FaceSurface(corners, normals);
  // A chord under the surface at the equator: both ends about 9 mm outside, its middle about 2 mm inside.
  const a = new Vector3(-45, 0, 88), b = new Vector3(45, 0, 88);
  assert.ok(surface.point(a.x, a.y, a.z).distance > 2 && surface.point(b.x, b.y, b.z).distance > 2, 'both ends outside');
  assert.equal(surface.segment(a.x, a.y, a.z, b.x, b.y, b.z), 0);
});

test('the reading the samples missed: 25.9 mm off a 90 mm sphere is 25.9, whatever the order (Codex T-1828: 19.900 read as 20.102)', () => {
  const { corners, normals } = sphere(90, 120, 100), surface = new FaceSurface(corners, normals);
  // Straight out from a vertex (a corner of the mesh): the nearest point is that vertex.
  const v = new Vector3().fromArray(corners, 9 * 5892).normalize(), p = v.clone().multiplyScalar(90 + 25.9);
  assert.ok(Math.abs(surface.point(p.x, p.y, p.z).distance - 25.9) < 1e-9);
  // Reversed and shuffled triangle lists: the same answers, bit for bit.
  const n = corners.length / 9, order = Array.from({ length: n }, (_, i) => i).sort(() => rand() - 0.5);
  const shuffled = order.flatMap(t => corners.slice(9 * t, 9 * t + 9)), shuffledN = order.flatMap(t => normals.slice(9 * t, 9 * t + 9));
  const other = new FaceSurface(shuffled, shuffledN);
  for (let k = 0; k < 40; k++) {
    const q = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(60 + 60 * rand()), r = q.clone().addScalar(15);
    assert.equal(other.point(q.x, q.y, q.z).distance, surface.point(q.x, q.y, q.z).distance);
    assert.equal(other.segment(q.x, q.y, q.z, r.x, r.y, r.z), surface.segment(q.x, q.y, q.z, r.x, r.y, r.z));
  }
});

test('a limit answers "nothing nearer" with Infinity and never changes a reading within it; far queries open only the root box (Codex T-1858)', () => {
  const { corners, normals } = sphere(90, 72, 48), surface = new FaceSurface(corners, normals);
  for (let k = 0; k < 50; k++) {
    const p = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(91 + 60 * rand()), q = p.clone().addScalar(10);
    const exact = surface.segment(p.x, p.y, p.z, q.x, q.y, q.z), limited = surface.segment(p.x, p.y, p.z, q.x, q.y, q.z, 36);
    assert.equal(limited, exact < 36 ? exact : Infinity);
    const pe = surface.point(p.x, p.y, p.z).distance, pl = surface.point(p.x, p.y, p.z, 36).distance;
    assert.equal(pl, pe < 36 ? pe : Infinity);
  }
  surface.stats.boxes = surface.stats.triangles = 0;
  assert.equal(surface.segment(300, 0, 0, 310, 0, 0, 36), Infinity);
  assert.deepEqual(surface.stats, { boxes: 1, triangles: 0 }, 'a hand far from her face: one box, no triangle');
});

test('an open sheet: off its edge the distance is to the edge; segment-to-segment distances', () => {
  const surface = new FaceSurface([0, 0, 0, 10, 0, 0, 0, 10, 0], []);
  assert.ok(Math.abs(surface.point(-1, -1, 1).distance - Math.sqrt(3)) < 1e-12);
  assert.ok(Math.abs(surface.segment(-5, -1, 1, 15, -1, 1) - Math.SQRT2) < 1e-12);
  assert.equal(segmentSegment(0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0), 1);
  assert.equal(segmentSegment(0, 0, 0, 0, 0, 0, 3, 4, 0, 3, 4, 0), 25);
  assert.equal(new FaceSurface([], []).segment(0, 0, 0, 1, 1, 1), Infinity);
});
