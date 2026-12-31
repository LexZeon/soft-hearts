// 2026-12-20, round 3 (docs/claude/2026-12-20-face-skin-anchors.md "第三轮"): structural rules in place of shares at the margins. DeepSeek
// c607 items 2, 4, 5 and Codex T-1757 / T-1779 / T-1783 / T-1784 / T-1789 / T-1790 (research on the bridge, read only), rewritten with
// neutral names:
//  - a still chin strap or side fringe a millimetre outside her face was taken as a piece continuing it (the anchors 1-1.5 mm off her face);
//  - a long tail stretched the head's box, so real eye bones sat "near its edge" and the tail became her face (115 mm off);
//  - a blink moving 95 % of her face's skin voided its vote (a 90 % share), and the anchors sank 10 mm onto a body hidden inside it;
//  - morphs moving only a flat sheet inside her face made the sheet her face up to 172 of its 192 points moved, not from 173 on;
//  - eye bones placed ahead of her face merged both cheeks into one point 3.9 mm off her face;
//  - with neither eye bones nor morphs, a tall hat, a long tail or a long tail behind the head made a wig or the tail her face (80-271 mm).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Float32BufferAttribute, type BufferGeometry, type SkinnedMesh } from 'three';
import { MM, ballHead, faceAnchors, gapsTo, type Ball, type HeadRig } from './helpers/head-balls';
import { measureHead, type HeadShape } from '../src/unbound/arm-reach-head';
import { layered, movesWhole } from '../src/unbound/face-pieces';
import { detachedPieces } from '../src/unbound/head-body';
import { headSkin } from '../src/unbound/head-skin';

const R = 90;
const skin: Ball = { radius: R };
const mask: Ball = { radius: R, keep: (_x, _y, z) => z > 0.8 * R };
const wig = (r: number): Ball => ({ radius: r });
const hat = (y: number): Ball => ({ radius: 50, at: [0, y, 0], grid: [24, 16] });
const tail = (length: number, z = -20): Ball => ({ radius: 30, at: [0, -R - length, z], grid: [24, 16] });
const behind: Ball = { radius: 30, at: [0, -135, -130], stretch: [1, 5, 1], grid: [24, 16] };
const morph = (b: Ball): Ball => ({ ...b, morph: 'face' });
type Edit = (g: BufferGeometry, mesh: SkinnedMesh) => void;

interface Measured { mesh: SkinnedMesh; shape: HeadShape }
function measure(balls: Ball[], rig: HeadRig = {}, edit?: Edit): Measured {
  const { mesh, head } = ballHead(balls, rig);
  edit?.(mesh.geometry, mesh);
  return { mesh, shape: measureHead(mesh, head)! };
}
const apart = (shape: HeadShape) => (shape.cheek.left.x - shape.cheek.right.x) / MM;
function sits(what: string, m: Measured, face: number[], path?: HeadShape['facePath']) {
  if (path) assert.equal(m.shape.facePath, path, `${what}: path`);
  for (const [name, gap] of Object.entries(gapsTo(m.mesh, m.shape, face))) assert.ok(gap < 0.5, `${what}: ${name} ${gap.toFixed(2)} mm off her face`);
  assert.ok(apart(m.shape) > 60, `${what}: cheeks ${apart(m.shape).toFixed(1)} mm apart`);
  m.mesh.geometry.dispose();
}

test('a still strap or fringe lying a millimetre outside her face is not her face (DeepSeek c607 #2)', () => {
  for (const off of [1, 1.5, 2]) {
    sits(`chin strap ${off} mm out`, measure([morph(skin), { radius: R + off, keep: (x, y, z) => y < -50 && Math.abs(x) < 60 && z > -30, grid: [48, 32] }], { eyes: true }), [0], 'anatomy');
    sits(`side fringe ${off} mm out`, measure([morph(skin), { radius: R + off, keep: (x, y, z) => x > 60 && y > -40 && y < 30 && z > 40 }], { eyes: true }), [0], 'anatomy');
  }
  // layered on a 6 × 3 grid of directions (around wraps), all in front; her face covers columns 0-1 of every row.
  const bins = (rows: (number | null)[][]) => { const v = rows.flat(); return { min: Float32Array.from(v, x => x ?? Infinity), max: Float32Array.from(v, x => x ?? -Infinity) }; };
  const face = bins([[90, 90, null, null, null, null], [90, 90, null, null, null, null], [90, 90, null, null, null, null]]), fronts = Array.from({ length: 18 }, (_, b) => b);
  assert.equal(layered(bins([[null, 91, null, null, null, null], [null, 91, null, null, null, null], [null, 91, null, null, null, null]]), [face], fronts, 6, 3), true, 'over her face only');
  assert.equal(layered(bins([[null, 90, 90, 90, null, null], [null, 90, 90, 90, null, null], [null, 90, 90, 90, null, null]]), [face], fronts, 6, 3), false, 'sharing only the seam');
  assert.equal(layered(bins([[90, 90, 90, null, null, null], [90, 90, 90, null, null, null], [null, null, null, null, null, null]]), [face], fronts, 6, 3), true, 'reaching on, but lying over her face beyond the seam too');
});

test('a long tail does not stretch the head\'s frame: real eye bones stay an eye line (DeepSeek c607 #4, Codex T-1790)', () => {
  for (const length of [200, 300, 350, 400]) sits(`tail ${length}, eye bones`, measure([mask, wig(99), tail(length)], { eyes: true }), [0], 'eyes');
  sits('tail end 400, eye bones at the eye line', measure([mask, wig(99), { radius: 30, at: [0, -400, -20], grid: [24, 16] }], { eyes: [30, 20, 45] }), [0], 'eyes');
  // Wherever the rig puts the head bone in her head (Codex T-1794: 70-300 mm lower, 25 mm behind), the tail stays out of the frame.
  const shift = (b: Ball, d: number[]): Ball => ({ ...b, at: [(b.at?.[0] ?? 0) + d[0], (b.at?.[1] ?? 0) + d[1], (b.at?.[2] ?? 0) + d[2]] });
  for (const d of [[0, 70, 0], [0, 300, 0], [0, 0, 25]]) for (const t of [tail(310), behind]) {
    sits(`bone moved by ${d.map(v => -v).join(', ')} mm`, measure([mask, wig(99), t].map(b => shift(b, d)), { eyes: [30, 20 + d[1], 45 + d[2]] }), [0], 'eyes');
  }
  // Eyes near the bottom of her head's own box are still no eye line (DeepSeek c606 3.4), with a tail or without.
  assert.equal(measure([mask, wig(99)], { eyes: [30, -75, 45] }).shape.facePath, 'geometry');
  assert.equal(measure([mask, wig(99), tail(200)], { eyes: [30, 75, 45] }).shape.facePath, 'geometry');
});

test('a blink that moves most of her face\'s skin still names it (DeepSeek c607 #5)', () => {
  const bigBlink = (share: number): Edit => (g, mesh) => {
    const lids = g.morphAttributes.position![1], pos = g.getAttribute('position'), o = g.groups[0], seen = new Set<number>();
    for (let t = o.start; t < o.start + o.count; t++) seen.add(g.index!.getX(t));
    const list = [...seen].sort((i, j) => pos.getY(i) - pos.getY(j));
    for (const i of list.slice(0, Math.floor(list.length * share))) lids.setY(i, -2 * MM);
    mesh.updateMorphTargets();
  };
  for (const share of [0.85, 0.95, 0.99]) for (const eyes of [true, false]) {
    sits(`blink over ${share * 100} %, ${eyes ? 'eye bones' : 'no eye bones'}`, measure([morph(skin), { radius: 80 }], { eyes }, bigBlink(share)), [0], 'anatomy');
  }
  assert.equal(movesWhole(192, 192), true);
  assert.equal(movesWhole(191, 192), false, 'one point left where it was: a part of the piece, not the whole of it');
});

/** Lips / lids also move points of piece `k` (lips: `lips` of all its points from the first; lids: `lids` front points by height at 65 %). */
function onPiece(k: number, lips: number, lids: number): Edit {
  return (g, mesh) => {
    const pos = g.getAttribute('position'), o = g.groups[k], seen = new Set<number>();
    for (let i = o.start; i < o.start + o.count; i++) seen.add(g.index!.getX(i));
    const all = [...seen], front = all.filter(i => pos.getZ(i) > 0).sort((i, j) => pos.getY(i) - pos.getY(j)), from = Math.floor(front.length * 0.65);
    const had = g.morphAttributes.position;
    const make = (name: string, k: number, list: number[]) => { const a = had?.[k] ?? new Float32BufferAttribute(new Float32Array(pos.count * 3), 3); a.name = name; for (const i of list) a.setY(i, -2 * MM); return a; };
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [make('あ', 0, all.slice(0, lips)), make('まばたき', 1, front.slice(from, from + lids))]; // ui-zh-ok: MMD morph names inside a model
    mesh.updateMorphTargets();
  };
}

test('morphs that move only a flat sheet inside her face never make it her face, however many of its points (Codex T-1779 D27, T-1789)', () => {
  const sheet: Ball = { radius: 27, at: [0, -16, 48], keep: (_x, _y, z) => z > 0, grid: [24, 16] };
  const flatten: Edit = g => { const a = g.groups[1], pos = g.getAttribute('position'); for (let i = a.start; i < a.start + a.count; i++) pos.setZ(g.index!.getX(i), 48 * MM); };
  for (const lips of [8, 172, 173, 174]) for (const eyes of [[28, 4, 68] as [number, number, number], false] as const) {
    const m = measure([skin, sheet], { eyes }, (g, mesh) => { flatten(g, mesh); onPiece(1, lips, 8)(g, mesh); });
    assert.notEqual(m.shape.facePath, 'anatomy', `lips ${lips}: the morphs give up`);
    sits(`sheet moved by the lips at ${lips} of its 192 points, eyes ${eyes ? 'on' : 'off'}`, m, [0]);
  }
  // Her face moved too: the morphs decide, and her face is the outer one.
  sits('her face and the sheet both moved', measure([morph(skin), sheet], { eyes: [28, 4, 68] }, (g, mesh) => { flatten(g, mesh); onPiece(1, 8, 8)(g, mesh); }), [0]);
});

test('eye bones placed ahead of her face no longer merge her cheeks (Codex T-1757 W99, T-1783)', () => {
  const lowLock: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] };
  for (const z of [85, 86, 87]) sits(`eyes ${z} mm forward`, measure([{ radius: R, keep: (_x, _y, zz) => zz > 72 }, wig(99), lowLock], { eyes: [28, 4, z] }), [0], 'eyes');
  // Eyes where real rigs place them: the same cheeks as before (behind her face, the band in front of them has both sides).
  const normal = measure([{ radius: R, keep: (_x, _y, zz) => zz > 72 }, wig(99), lowLock], { eyes: [28, 4, 68] });
  assert.ok(Math.abs(apart(normal.shape) - 101.3) < 0.1, `cheeks ${apart(normal.shape).toFixed(1)} mm apart`);
  sits('eyes 68 mm forward', normal, [0], 'eyes');
});

test('with neither eye bones nor morphs, a hat, a tail or a tail behind the head detached from it is not her head (Codex T-1784, T-1787)', () => {
  for (const [name, extra] of [['hat 210', hat(210)], ['hat 240', hat(240)], ['tail 150', tail(150)], ['tail 200', tail(200)], ['tail 200 behind', tail(200, -65)], ['long tail behind', behind]] as const) {
    sits(`mask, wig 99, ${name}`, measure([mask, wig(99), extra]), [0], 'geometry');
  }
  const cut = R * Math.cos(Math.PI * 34 / 48), split: Ball[] = [1, -1].map(s => ({ radius: R, keep: (_x: number, y: number) => s * (y - cut) >= -1e-7 }));
  const whole = measure([skin]), parts = measure([...split, hat(240)]);
  const a = faceAnchors(whole.shape), b = faceAnchors(parts.shape);
  for (const k of Object.keys(a) as (keyof typeof a)[]) assert.ok(a[k].distanceTo(b[k]) / MM < 0.01, `split face under a hat: ${k} ${(a[k].distanceTo(b[k]) / MM).toFixed(2)} mm from the whole face's`);
  sits('split face, hat 240', parts, [0, 1], 'geometry');
  sits('whole face, tail 200', measure([skin, tail(200)]), [0], 'geometry');
  whole.mesh.geometry.dispose();
  // detachedPieces: boxes that meet, one after another, from the one the head bone is in.
  const box = (lo: number[], hi: number[]) => ({ min: { x: lo[0], y: lo[1], z: lo[2] }, max: { x: hi[0], y: hi[1], z: hi[2] } });
  const pieces = new Map([[1, box([-9, -9, -9], [9, 9, 9])], [2, box([-5, 8, -5], [5, 20, 5])], [3, box([-5, 19, -5], [5, 30, 5])], [4, box([-3, -40, -3], [3, -10, 3])], [5, box([0, 0, 0], [1, 1, 1])]]);
  assert.deepEqual([...detachedPieces(pieces)], [4], 'the hat on the hat stays, the tail below does not, a small piece inside stays');
  assert.deepEqual([...detachedPieces(new Map([[1, box([-9, -9, -9], [9, 9, 9])], [2, box([-5, 8, -5], [5, 20, 5])]]))], []);
  // The bone in no box (a face that is only a mask in front of it, a ball behind its mouth nearer the bone): the largest group is her head.
  assert.deepEqual([...detachedPieces(new Map([[1, box([-50, -50, 72], [50, 50, 90])], [2, box([-20, -50, 28], [20, -10, 68])]]))], [2]);
});

test('a piece detached from her head is never her skin, on the shapes\' paths (head-body.ts)', () => {
  const { mesh } = ballHead([mask, { radius: 30, at: [0, 0, -170], grid: [24, 16] }]);
  const g = mesh.geometry, pos = g.getAttribute('position'), index = Array.from(g.index!.array), side = g.groups[1];
  const points = Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }));
  const ball = new Set(index.slice(side.start, side.start + side.count));
  const materials = Array.from({ length: index.length / 3 }, (_, t) => (3 * t >= side.start ? 1 : 0));
  const input = { points, triangles: index, materials, headHeight: 180 * MM, center: { x: 0, y: 0, z: 0 }, moved: null, eyeFrame: null };
  const read = (apart: boolean[] | null) => headSkin({ ...input, apart }).skin;
  assert.ok([...ball].every(i => read(null)[i]), 'behind a face that is only a mask, over nothing: skin to the shapes when nothing says it hangs apart');
  const apart = points.map((_, i) => ball.has(i)), skinned = read(apart);
  assert.ok([...ball].every(i => !skinned[i]) && skinned.some(Boolean), 'apart from her head: not her skin');
  g.dispose();
});
