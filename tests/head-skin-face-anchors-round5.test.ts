// 2026-12-20, round 5 (docs/claude/2026-12-20-face-skin-anchors.md "第五轮"): DeepSeek c609 1.1-1.3 and Codex T-1846 / T-1852 / T-1897
// (research on the bridge, read only), rewritten with neutral names:
//  - a 100,800-triangle head with a small closed ring took 4-5.7 s to measure (every corner against every triangle);
//  - two closed boxes sharing a volume along the same planes were judged apart (every corner on the other's surface);
//  - a hood around a front mask became her face (the mask backed only the hood's rim);
//  - a long tail missing one triangle at its far end was open, stayed in her head and took her face points (35-89 mm off), and the same
//    hole with an edge split in two could not be told by counting its edges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Float32BufferAttribute, Uint32BufferAttribute, Vector3, type SkinnedMesh } from 'three';
import { MM, ballHead, both, faceAnchors, farHole, finer, gapsTo, type Ball, type Edit, type HeadRig } from './helpers/head-balls';
import { measureHead, type HeadShape } from '../src/unbound/arm-reach-head';
import { passesInto, pieceSurfaces, sealedAway } from '../src/unbound/head-apart';
import { alongRay, mayTouch, nearBox, triTree } from '../src/unbound/tri-tree';

const R = 90;
const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
const apart = (shape: HeadShape) => (shape.cheek.left.x - shape.cheek.right.x) / MM;
function measure(balls: Ball[], rig: HeadRig = {}, edit?: Edit) {
  const { mesh, head } = ballHead(balls, rig);
  edit?.(mesh.geometry, mesh);
  return { mesh, shape: measureHead(mesh, head)! };
}
function sits(what: string, m: ReturnType<typeof measure>, face: number[], path?: HeadShape['facePath']) {
  if (path) assert.equal(m.shape.facePath, path, `${what}: path`);
  for (const [name, gap] of Object.entries(gapsTo(m.mesh, m.shape, face))) assert.ok(gap < 0.5, `${what}: ${name} ${gap.toFixed(2)} mm off her face`);
  assert.ok(apart(m.shape) > 60, `${what}: cheeks ${apart(m.shape).toFixed(1)} mm apart`);
}

type P = { x: number; y: number; z: number };
type Tri = [P, P, P];
function box(lo: number[], hi: number[]): Tri[] {
  const at = (x: number, y: number, z: number) => ({ x: [lo[0], hi[0]][x], y: [lo[1], hi[1]][y], z: [lo[2], hi[2]][z] });
  const v = [at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1), at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)];
  const tris: Tri[] = [];
  for (const [a, b, c, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) tris.push([v[a], v[b], v[c]], [v[a], v[c], v[d]]);
  return tris;
}

test('closed boxes sharing a volume along the same planes pass into each other; touching ones do not (DeepSeek c609 1.1)', () => {
  const a = box([0, 0, 0], [2, 2, 2]);
  assert.equal(passesInto(a, box([1, 0, 0], [3, 2, 2])), true, 'sliding along x, sharing the y and z planes');
  assert.equal(passesInto(a, box([1, 1, 0], [3, 3, 2])), true, 'sliding along x and y, sharing the z planes');
  assert.equal(passesInto(box([1, 0, 0], [3, 2, 2]), a), true, 'either way round');
  assert.equal(passesInto(a, box([0, 0, 0], [1, 2, 2])), true, 'one inside the other, sharing five faces');
  assert.equal(passesInto(a, box([2, 0, 0], [4, 2, 2])), false, 'touching across a whole face');
  assert.equal(passesInto(a, box([2, 2, 0], [4, 4, 2])), false, 'touching along an edge');
  assert.equal(passesInto(a, box([2, 2, 2], [4, 4, 4])), false, 'touching at a corner');
  assert.equal(passesInto(a, box([2.5, 0, 0], [4, 2, 2])), false, 'apart');
  // A closed piece made of two boxes passing through each other (every edge still shared by two triangles that run it opposite ways): where
  // they overlap it winds twice round, and a small box there lies inside it (a ray's parity would say outside).
  const twice = [...a, ...box([1, 0.5, 0.5], [3, 1.5, 1.5])];
  assert.equal(passesInto(twice, box([1.2, 0.8, 0.8], [1.8, 1.2, 1.2])), true, 'inside where the piece winds twice');
  assert.equal(passesInto(twice, box([5, 5, 5], [6, 6, 6])), false);
  // pieceSurfaces sees those boxes as closed, with no rim.
  const pts = a.flat(), s = pieceSurfaces(pts, pts.map((_, i) => i), () => 0).get(0)!;
  assert.equal(s.closed, true);
});

test('the triangle tree finds what lies near a box or along a ray, and nothing else (tri-tree.ts)', () => {
  // A 40 x 40 sheet of triangles in z = 0, 1 apart.
  const flat: number[] = [];
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) flat.push(i, j, 0, i + 1, j, 0, i, j + 1, 0, i + 1, j, 0, i + 1, j + 1, 0, i, j + 1, 0);
  const tree = triTree(flat), n = flat.length / 9;
  assert.ok(tree.nodes < n, `${tree.nodes} nodes for ${n} triangles`);
  const hits = (lo: number[], hi: number[]) => { const out = new Set<number>(); nearBox(tree, lo, hi, i => { const o = 9 * i, c = tree.corners; if (Math.min(c[o], c[o + 3], c[o + 6]) <= hi[0] && Math.max(c[o], c[o + 3], c[o + 6]) >= lo[0] && Math.min(c[o + 1], c[o + 4], c[o + 7]) <= hi[1] && Math.max(c[o + 1], c[o + 4], c[o + 7]) >= lo[1]) out.add(tree.order[i]); return false; }); return out; };
  // Every triangle whose own box meets the query is visited (the leaves may add more, never fewer).
  for (const [lo, hi] of [[[3.5, 7.5, -1], [3.6, 7.6, 1]], [[0, 0, -1], [40, 40, 1]], [[50, 50, -1], [60, 60, 1]]] as const) {
    let want = 0;
    for (let t = 0; t < n; t++) { const xs = [flat[9 * t], flat[9 * t + 3], flat[9 * t + 6]], ys = [flat[9 * t + 1], flat[9 * t + 4], flat[9 * t + 7]]; if (Math.min(...xs) <= hi[0] && Math.max(...xs) >= lo[0] && Math.min(...ys) <= hi[1] && Math.max(...ys) >= lo[1]) want++; }
    assert.equal(hits([...lo], [...hi]).size, want);
  }
  // A ray straight down through the sheet reads the few leaves around (3.3, 7.6); pointing away, none.
  // (3.3, 7.6) lies in the lower triangle of cell (3, 7): input triangle 2 * (3 * 40 + 7).
  const seen: number[] = [];
  alongRay(tree, [3.3, 7.6, 5], [0, 0, -1], 0, i => { seen.push(tree.order[i]); return false; });
  assert.ok(seen.includes(2 * (3 * 40 + 7)), 'the triangle it passes through is among those read');
  assert.ok(seen.length < 64, `${seen.length} of ${n} triangles read along the ray`);
  let met = 0;
  alongRay(tree, [3.3, 7.6, 5], [0, 0, 1], 0, () => { met++; return false; });
  assert.equal(met, 0, 'pointing away');
  // Another sheet 1 above it: within a margin of 1 of the first, not within 0.99; tilted down to touch it, they meet.
  const above = flat.map((v, i) => (i % 3 === 2 ? v + 1 : v)), tilted = flat.map((v, i) => (i % 3 === 2 ? v + 1 - flat[i - 2] / 40 : v));
  assert.equal(mayTouch(tree, triTree(above), 0.99), false);
  assert.equal(mayTouch(tree, triTree(above), 1), true);
  assert.equal(mayTouch(triTree(above), tree, 1), true, 'either way round');
  assert.equal(mayTouch(tree, triTree(tilted), 0), true);
  // Two parallel slopes 0.354 apart: their triangles' boxes overlap, their planes keep them apart.
  const slope = (lift: number) => triTree(flat.map((v, i) => (i % 3 === 2 ? flat[i - 2] + lift : v)));
  assert.equal(mayTouch(slope(0), slope(0.5), 0.3), false, 'boxes meet, the planes are 0.354 apart');
  assert.equal(mayTouch(slope(0), slope(0.5), 0.4), true);
});

/** The c609 1.3 head: a 100,800-triangle ball, with a closed ring (1,536 triangles, its own material) around it or not. */
function denseHead(ring: boolean) {
  const { mesh, head } = ballHead([{ radius: 90, at: [0, 45, 0], grid: [252, 200] }], { eyes: [30, 65, 45] });
  if (!ring) return { mesh, head };
  const g = mesh.geometry, n = g.getAttribute('position').count, coords: number[] = [], tris: number[] = [], nu = 48, nv = 16;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = 2 * Math.PI * i / nu, v = 2 * Math.PI * j / nv;
    coords.push((105 + 10 * Math.cos(v)) * Math.cos(u) * MM, (45 + 10 * Math.sin(v)) * MM, (105 + 10 * Math.cos(v)) * Math.sin(u) * MM);
  }
  const id = (i: number, j: number) => (i % nu) * nv + j % nv;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) tris.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1));
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, values = Array.from(a.array as ArrayLike<number>);
    for (let k = 0; k < coords.length / 3; k++) for (let d = 0; d < s; d++) values.push(name === 'position' ? coords[3 * k + d] : name === 'skinWeight' ? 1 : 0);
    g.setAttribute(name, new Float32BufferAttribute(values, s));
  }
  const index = Array.from(g.index!.array), at = index.length;
  g.setIndex(new Uint32BufferAttribute([...index, ...tris.map(i => i + n)], 1));
  g.clearGroups(); g.addGroup(0, at, 0); g.addGroup(at, tris.length, 1);
  return { mesh, head };
}

test('a dense head with a small closed ring measures about as fast as the head alone (DeepSeek c609 1.3)', { timeout: 300_000 }, () => {
  const time = (ring: boolean) => {
    const { mesh, head } = denseHead(ring), started = performance.now(), shape = measureHead(mesh, head)!, ms = performance.now() - started;
    mesh.geometry.dispose();
    return { ms, shape };
  };
  time(false);
  // The quickest of three runs each, taken in turns so a burst of load from the parallel suite falls on both sides: a busy machine
  // slows a run, never speeds one up.
  const aloneRuns: number[] = [], runs: ReturnType<typeof time>[] = [];
  for (let i = 0; i < 3; i++) { aloneRuns.push(time(false).ms); runs.push(time(true)); }
  const alone = Math.min(...aloneRuns), ringed = Math.min(...runs.map(r => r.ms));
  assert.equal(runs[0].shape.facePath, 'eyes', 'the ring is not her face');
  // Measured: 1.1-1.3 times the head alone, 1.5 on a busy machine and once 2.0 inside the full suite (899 against 448 ms, two runs each,
  // not in turns). The fault this guards against was 10-14 times, so 3 still catches it with room to spare and does not flake.
  assert.ok(ringed < 3 * alone, `${ringed.toFixed(0)} ms with the ring, ${alone.toFixed(0)} ms alone`);
});

test('a hood around a front mask leaves the face points on the mask (DeepSeek c609 1.2)', () => {
  const mask: Ball = { radius: R, keep: (_x, _y, z) => z > 0.8 * R };
  for (const [name, hood] of [
    ['hood 100, window 60 x 50', { radius: 100, keep: (x, y, z) => !(z > 0 && Math.abs(x) < 60 && Math.abs(y) < 50) }],
    ['hood 110, window 55 x 45', { radius: 110, keep: (x, y, z) => !(z > 0 && Math.abs(x) < 55 && Math.abs(y) < 45) }],
  ] as [string, Ball][]) for (const eyes of [true, false]) {
    const m = measure([mask, hood], { eyes });
    sits(`${name}, eyes ${eyes}`, m, [0], eyes ? 'eyes' : 'geometry');
    m.mesh.geometry.dispose();
  }
});

test('a long tail open at its far end is not her head, however its hole is cut (Codex T-1846, T-1852, T-1897)', () => {
  const longTail = (z: number): Ball => ({ radius: 30, at: [0, -235, z], stretch: [1, 215 / 30, 1], grid: [24, 16] });
  for (const z of [-128.9, -116]) for (const eyes of [true, false]) {
    const rig: HeadRig = { eyes }, path = eyes ? 'eyes' : 'geometry';
    const whole = measure([cap(R), { radius: 99 }, longTail(z)], rig, finer(2, 90));
    sits(`closed tail at z ${z}, eyes ${eyes}`, whole, [0], path);
    for (const [name, hole] of [['one far triangle out', farHole(2)], ['its edge split in 2', farHole(2, 2)], ['split in 4', farHole(2, 4)], ['split in 16', farHole(2, 16)], ['two triangles out', farHole(2, 1, true)]] as [string, Edit][]) {
      const m = measure([cap(R), { radius: 99 }, longTail(z)], rig, both(finer(2, 90), hole));
      sits(`tail at z ${z} with ${name}, eyes ${eyes}`, m, [0], path);
      const a = faceAnchors(whole.shape), b = faceAnchors(m.shape);
      for (const k of Object.keys(a) as (keyof typeof a)[]) assert.equal(a[k].distanceTo(b[k]), 0, `tail at z ${z} with ${name}: ${k} as with the closed tail`);
      m.mesh.geometry.dispose();
    }
    whole.mesh.geometry.dispose();
  }
});

test('an open piece is closed only on its side away from the other (head-apart.ts sealedAway)', () => {
  // A box open at its bottom (the two triangles of its y = 0 face taken out).
  const open = box([0, 0, 0], [2, 2, 2]).filter(t => !t.every(p => p.y === 0)), pts = open.flat();
  const s = pieceSurfaces(pts, pts.map((_, i) => i), () => 0).get(0)!;
  assert.equal(s.closed, false);
  assert.equal(s.rim?.length, 4, 'its rim: the four edges of the missing face');
  const sealed = sealedAway(s, { min: { x: -1, y: 3, z: -1 }, max: { x: 3, y: 4, z: 3 } });
  assert.ok(sealed, 'the other lies above: the whole rim (at y 0) lies below its box');
  const again = pieceSurfaces(sealed!.flat(), sealed!.flat().map((_, i) => i), () => 0).get(0)!;
  assert.equal(again.closed, true, 'closed once sealed');
  assert.equal(sealedAway(s, { min: { x: -1, y: -1, z: -1 }, max: { x: 3, y: 1, z: 3 } }), null, 'the other reaches across the rim: the box rule stays');
  assert.equal(sealed!.length, open.length + 4, 'one triangle a rim edge');
});

test('the cheeks mirror on the bundled models; Gene\'s side hair does not, and the hand\'s outer edge follows her hair (Codex T-1880)', { timeout: 120_000 }, async () => {
  const { readFileSync } = await import('node:fs');
  const { loadPmxForTargets, loadPublicGeneForTargets } = await import('./public-gene-fixture');
  const { syntheticStandardBody } = await import('./helpers/unbound-vrm');
  const { measureArmHead } = await import('../src/unbound/measured-arm-head');
  const { softModelOf } = await import('../src/stage');
  const headOf = (mesh: SkinnedMesh) => mesh.skeleton.bones.find(b => b.name === '頭')!; // ui-zh-ok: MMD bone name
  const gene = await loadPublicGeneForTargets(), mumi = await loadPmxForTargets(new URL('../assets/bundled/mumi/model.pmx', import.meta.url));
  const one = await syntheticStandardBody('1.0', new Uint8Array(readFileSync(new URL('../assets/bundled/one/one.vrm', import.meta.url))));
  const shapes: [string, HeadShape][] = [['Gene', measureHead(gene.mesh, headOf(gene.mesh))!], ['Mumi', measureHead(mumi.mesh, headOf(mumi.mesh))!],
    ['One', measureArmHead(one.mesh, headOf(one.mesh), softModelOf(one.mesh)!)!]];
  for (const [name, shape] of shapes) {
    // Each cheek mirrored onto the other across the head bone's own midline (x = 0, where a rig puts the head bone): the face pieces are
    // symmetric, and so are the points read off them. (The head's middle is not that line on Gene: her hair moves it 0.29 mm.)
    const mirrored = new Vector3(-shape.cheek.left.x, shape.cheek.left.y, shape.cheek.left.z);
    assert.ok(mirrored.distanceTo(shape.cheek.right) / MM < 0.01, `${name}: cheeks ${(mirrored.distanceTo(shape.cheek.right) / MM).toFixed(3)} mm off mirroring`);
  }
  // Gene's outer edge differs (left 64.0, right 105.0 mm): her right side lock hangs forward of the cheek window's back (z 0.4 mm) and the
  // left one 3-11 mm behind it. Her hair, not the sampling: kept, so the hand stays outside the lock that is there (not symmetrised).
  const geneShape = shapes[0][1];
  assert.ok(Math.abs(geneShape.hairSide.left - geneShape.cheek.left.x) / MM < 0.01, 'Gene: nothing beside her left cheek beyond it');
  assert.ok((geneShape.hairSide.right + geneShape.cheek.right.x) / MM > 30, 'Gene: her right side lock reaches well beyond her right cheek');
  assert.ok(Math.abs(shapes[1][1].hairSide.left - shapes[1][1].hairSide.right) / MM < 0.01, 'Mumi: her symmetric hair gives the same edge both sides');
});
