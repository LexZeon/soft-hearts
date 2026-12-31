// Face anchors round 6, DeepSeek c611 §1 and §2 (docs/claude/2026-12-20-face-skin-anchors.md "第六轮"): an open piece is closed only when
// every corner of its rim lies beyond the other's box, and two sheets in parallel tilted planes are told apart without reading every pair
// of their triangles. The second is counted (triangle pairs read), not timed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { passesInto, pieceSurfaces, sealedAway } from '../src/unbound/head-apart';
import { mayTouch, triTree, type TriTree } from '../src/unbound/tri-tree';

type P = { x: number; y: number; z: number };
type Tri = [P, P, P];
function box(lo: number[], hi: number[]): Tri[] {
  const at = (x: number, y: number, z: number) => ({ x: [lo[0], hi[0]][x], y: [lo[1], hi[1]][y], z: [lo[2], hi[2]][z] });
  const v = [at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1), at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)];
  const tris: Tri[] = [];
  for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) tris.push([v[a], v[b], v[c]], [v[a], v[c], v[d]]);
  return tris;
}
const surface = (tris: Tri[]) => { const pts = tris.flat(); return pieceSurfaces(pts, pts.map((_, i) => i), () => 0).get(0)!; };

test('a strip whose rim corner only ends edges is not closed when that corner lies in the other box (DeepSeek c611 §1)', () => {
  // T1 (A, B, C) and T2 (A, D, C) share C-A the same way round: the rim is A-B, B-C, A-D, D-C, and C starts none of them.
  const A = { x: 0, y: 0, z: 0 }, B = { x: 1, y: 0, z: 0 }, C = { x: 0, y: 0, z: 1 }, D = { x: -1, y: 0, z: 0 };
  const s = pieceSurfaces([A, B, C, D], [0, 1, 2, 0, 3, 2], () => 0).get(0)!;
  assert.equal(s.rim?.length, 4);
  assert.ok(!s.rim!.some(([u]) => u === C) && s.rim!.some(([, v]) => v === C), 'fixture: C only ends rim edges');
  assert.equal(sealedAway(s, { min: { x: -1, y: -1, z: 0.2 }, max: { x: 2, y: 1, z: 2 } }), null, 'C lies in the other box');
  // With the other box above all four corners, it is closed, and its cap meets at the middle of all four.
  const sealed = sealedAway(s, { min: { x: -1, y: -1, z: 1.5 }, max: { x: 2, y: 1, z: 2 } });
  assert.ok(sealed);
  assert.deepEqual(sealed!.at(-1)![2], { x: 0, y: 0, z: 0.25 }, 'the cap meets at the middle of A, B, C and D');
});

test('an open piece whose triangles do not all turn one way is still read right once closed: by crossings, not by turning', () => {
  // A box open at its bottom, read as one around a small box wholly inside it (touching none of its faces): its triangles turn one way,
  // or one of them is turned over. The closed piece then turns no one way either, and inside is read by counting crossings (closed-solid.ts),
  // which does not ask which way a triangle or the cap faces.
  const inner = box([0.5, 0.5, 0.5], [1.5, 1.5, 1.5]), innerBox = { min: { x: 0.5, y: 0.5, z: 0.5 }, max: { x: 1.5, y: 1.5, z: 1.5 } };
  const open = box([0, 0, 0], [2, 2, 2]).filter(t => !t.every(p => p.y === 0));
  const turned = open.map((t, i): Tri => (i === 3 ? [t[0], t[2], t[1]] : t));
  for (const [name, tris] of [['one way', open], ['one turned over', turned]] as const) {
    const sealed = sealedAway(surface(tris), innerBox);
    assert.ok(sealed, `${name}: the rim (at y 0) lies below the small box`);
    assert.equal(passesInto(sealed!, inner), true, `${name}: the small box lies inside it`);
    assert.equal(passesInto(sealed!, box([0.5, -3, 0.5], [1.5, -2, 1.5])), false, `${name}: a box below it does not`);
  }
});

/** n triangles in the plane through `offset`·normal with normal `n` (unit), each spanning about [-1, 1] across it. */
function sheet(count: number, n: readonly number[], offset: number, lift = 1e-7): number[] {
  // Two directions across the plane.
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]], lu = Math.hypot(u[0], u[1], u[2]);
  for (let k = 0; k < 3; k++) u[k] /= lu;
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const h = offset + (i * 0.61803398875) % 1 * lift;
    for (const [s, t] of [[1, -1], [-1, 1], [1, 1]] as const) for (let k = 0; k < 3; k++) out.push(s * u[k] + t * v[k] + h * n[k]);
  }
  return out;
}
const unit = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const pairsRead = (a: TriTree, b: TriTree, margin: number) => {
  const tally = { nodes: 0, pairs: 0 }, touch = mayTouch(a, b, margin, tally);
  assert.ok(tally.nodes > 0, 'mayTouch counts what it reads');
  return { touch, pairs: tally.pairs };
};

test('two sheets in parallel tilted planes are told apart without reading every pair of their triangles (DeepSeek c611 §2)', () => {
  // DeepSeek's sheets (normal along a diagonal) and one tilted along no particular axis. Before: 800 triangles each read 640,000 pairs,
  // 3,200 each 10,240,000 (sixteen times).
  for (const n of [unit(-1, -1, 1), unit(0.3, -0.5, 0.81)]) {
    const small = pairsRead(triTree(sheet(800, n, 0)), triTree(sheet(800, n, 0.0058)), 1e-6);
    const large = pairsRead(triTree(sheet(3200, n, 0)), triTree(sheet(3200, n, 0.0058)), 1e-6);
    assert.equal(small.touch, false); assert.equal(large.touch, false);
    assert.ok(large.pairs <= 8 * small.pairs + 64 && large.pairs < 3200, `normal ${n.map(v => v.toFixed(2))}: ${small.pairs} pairs read at 800 triangles, ${large.pairs} at 3200`);
  }
});

test('sheets closer than the margin, or crossing, still may touch (the slabs never part what is near)', () => {
  for (const n of [unit(-1, -1, 1), unit(0.3, -0.5, 0.81), unit(0, 0, 1)]) {
    const a = triTree(sheet(400, n, 0, 0));
    assert.equal(mayTouch(a, triTree(sheet(400, n, 0.009, 0)), 0.01), true, 'within the margin');
    assert.equal(mayTouch(a, triTree(sheet(400, n, 0.011, 0)), 0.01), false, 'just beyond it');
    // A sheet turned a little about an axis across it crosses the first one.
    const m = unit(n[0] + 0.05, n[1] - 0.05, n[2] + 0.02);
    assert.equal(mayTouch(a, triTree(sheet(400, m, 0, 0)), 1e-6), true, 'crossing at a small angle');
  }
});

/** Every corner under each node lies within its slab along its axis (so a slab apart is apart), on shapes that face many ways. */
test('each node\'s slab holds every corner under it, on a ball, a folded sheet and a heap of triangles turned every way', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ball: number[] = [];
  for (let i = 0; i < 24; i++) for (let j = 0; j < 48; j++) {
    const at = (a: number, b: number) => { const t = Math.PI * a / 24, p = 2 * Math.PI * b / 48, r = 1 + 0.05 * random(); return [r * Math.sin(t) * Math.cos(p), r * Math.cos(t), r * Math.sin(t) * Math.sin(p)]; };
    ball.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
  }
  const folded = [...sheet(300, unit(0, 0, 1), 0, 0.01), ...sheet(300, unit(0, 0.2, -1), 0.3, 0.01)];
  const heap: number[] = [];
  for (let i = 0; i < 900; i++) { const c = [random() * 4, random() * 4, random() * 4]; for (let k = 0; k < 9; k++) heap.push(c[k % 3] + (random() - 0.5) * 0.6); }
  for (const [name, corners] of [['ball', ball], ['folded sheet', folded], ['heap', heap]] as const) {
    const tree = triTree(corners);
    const under = (node: number): number[] => (tree.count[node] >= 0 ? Array.from({ length: tree.count[node] }, (_, k) => tree.first[node] + k) : [...under(-1 - tree.first[node]), ...under(-tree.first[node])]);
    let held = 0;
    for (let node = 0; node < tree.nodes; node++) {
      const n = [tree.axes[3 * node], tree.axes[3 * node + 1], tree.axes[3 * node + 2]], lo = tree.slabs[2 * node], hi = tree.slabs[2 * node + 1];
      if (!(hi - lo < Infinity)) continue;
      for (const t of under(node)) for (let k = 9 * t; k < 9 * t + 9; k += 3) {
        const d = n[0] * tree.corners[k] + n[1] * tree.corners[k + 1] + n[2] * tree.corners[k + 2];
        assert.ok(d >= lo - 1e-12 && d <= hi + 1e-12, `${name}: node ${node}'s corner at ${d} outside its slab [${lo}, ${hi}]`);
        held++;
      }
    }
    assert.ok(held > tree.corners.length / 3, `${name}: the slabs were read (${held} corners)`);
  }
});
