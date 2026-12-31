// 2026-12-20, round 2 (docs/claude/2026-12-20-face-skin-anchors.md "第二轮"): which pieces her face's own morphs name. DeepSeek c606
// section 3 and Codex T-1753 / T-1756 / T-1757 / T-1760 / T-1761 (research on the bridge, read only), rewritten with neutral names:
//  - morphs that also move a wig, or move the whole head, made the wig her face (89 mm off);
//  - a mouth's inside that a blink also moves became her face (42 mm inside);
//  - a face split top and bottom lost its unmoved lower half: the chin sat on the seam (y 0 instead of about -54 mm);
//  - eye bones near the top or the bottom of the head's box gave a head 30-48 mm high, and a wig or a tail became her face;
//  - three mouth-moved points on an open shell gave the shell the chin (61 mm off) and moved the mouth 7 mm off her face;
//  - taking only pieces both families move, or asking for a shared edge, drops a real chin (100 mm) when a face is split or its halves
//    are 0.01 mm apart: the anchors of a split face must stay where the whole face has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, Float32BufferAttribute, type BufferGeometry, type SkinnedMesh } from 'three';
import { MM, ballHead, faceAnchors, gapsTo, type Ball, type HeadRig } from './helpers/head-balls';
import { measureHead, type HeadShape } from '../src/unbound/arm-reach-head';
import { eyeLineFrame, eyesOnFace } from '../src/unbound/face-evidence';
import { anatomyOf, meetsFace } from '../src/unbound/face-pieces';

const R = 90;
const skin: Ball = { radius: R };
const mask: Ball = { radius: R, keep: (_x, _y, z) => z > 0.8 * R };
const wig = (at: number): Ball => ({ radius: R * at });
const hat: Ball = { radius: 50, at: [0, 150, 0], grid: [24, 16] };
const tail: Ball = { radius: 30, at: [0, -R - 200, -20], grid: [24, 16] };
const half = (keep: (x: number, y: number) => boolean): Ball => ({ radius: R, keep: (x, y, z) => z > 0.8 * R && keep(x, y) });
const morph = (b: Ball, as: 'face' | 'mouth' = 'face'): Ball => ({ ...b, morph: as });
const EYES: HeadRig = { eyes: true };

interface Measured { mesh: SkinnedMesh; shape: HeadShape }
function measure(balls: Ball[], rig: HeadRig = {}, edit?: (g: BufferGeometry, mesh: SkinnedMesh) => void): Measured {
  const { mesh, head } = ballHead(balls, rig);
  edit?.(mesh.geometry, mesh);
  return { mesh, shape: measureHead(mesh, head)! };
}
/** The four face points' largest distance (mm) to the pieces `face` (by place). */
const worst = ({ mesh, shape }: Measured, face: number[]) => Math.max(...Object.values(gapsTo(mesh, shape, face)));
/** The largest distance (mm) between the same named face points of two measurements. */
const drift = (a: HeadShape, b: HeadShape) => {
  const pa = faceAnchors(a), pb = faceAnchors(b);
  return Math.max(...Object.keys(pa).map(k => pa[k as keyof typeof pa].distanceTo(pb[k as keyof typeof pb]) / MM));
};
/** Codex T-1757: her two cheeks never collapse into one point. */
const apart = (shape: HeadShape) => (shape.cheek.left.x - shape.cheek.right.x) / MM;
function sits(what: string, m: Measured, face: number[], path: HeadShape['facePath']) {
  assert.equal(m.shape.facePath, path, `${what}: path`);
  for (const [name, gap] of Object.entries(gapsTo(m.mesh, m.shape, face))) assert.ok(gap < 0.5, `${what}: ${name} ${gap.toFixed(1)} mm off her face`);
  assert.ok(apart(m.shape) > 60, `${what}: cheeks ${apart(m.shape).toFixed(1)} mm apart`);
  m.mesh.geometry.dispose();
}

test('morphs that also move a wig, or move the whole head, never make the wig her face (DeepSeek c606 3.1)', () => {
  // The wig carries her face's morphs as well: it is worn over her mask, which is shaped like a face (89.4 mm off before).
  sits('mask and wig both moved, hat, eye bones', measure([morph(mask), morph(wig(1.1)), hat], EYES), [0], 'anatomy');
  sits('mask and wig both moved, no eye bones', measure([morph(mask), morph(wig(1.1))]), [0], 'anatomy');
  sits('mask and wig 1.3 both moved, hat', measure([morph(mask), morph(wig(1.3)), hat]), [0], 'anatomy');
  // Every vertex moved by both families: a whole-head move, no face evidence; the eye line and the shapes decide (89.4 mm off before).
  const everything = (g: BufferGeometry) => { for (const t of g.morphAttributes.position!) for (let i = 0; i < t.count; i++) t.setY(i, -2 * MM); };
  sits('both families move every vertex', measure([morph(mask), wig(1.1), hat], EYES, everything), [0], 'eyes');
});

test('the mouth\'s inside never becomes her face, whether a blink moves all of it or part of it (DeepSeek c606 3.2)', () => {
  const inner: Ball = { radius: 25, at: [0, -10, 35], grid: [24, 16] };
  // The repro: the lips move all of it (the mouth's shape) and a blink all of it too: moved whole, no vote (42.5 mm inside before).
  const blinkAll = (g: BufferGeometry) => { const lids = g.morphAttributes.position![1], o = g.groups[1]; for (let t = o.start; t < o.start + o.count; t++) lids.setY(g.index!.getX(t), -MM); };
  sits('inside moved whole by the lips and a blink', measure([morph(mask), morph(inner, 'mouth'), wig(1.1)], EYES, blinkAll), [0], 'anatomy');
  // Both families move part of it: it votes, but it lies inside her face, which both move too: her face is the one in front.
  const partly = (g: BufferGeometry) => {
    const [lips, lids] = g.morphAttributes.position!, pos = g.getAttribute('position'), o = g.groups[1];
    for (let t = o.start; t < o.start + o.count; t++) {
      const i = g.index!.getX(t);
      lips.setY(i, pos.getZ(i) / MM > 45 ? -2 * MM : 0);
      lids.setY(i, pos.getY(i) / MM > 0 ? -MM : 0);
    }
  };
  sits('inside moved in part by the lips and a blink', measure([morph(mask), morph(inner), wig(1.1)], EYES, partly), [0], 'anatomy');
});

/**
 * Splits group 0 of a ball head: the triangles whose middle `takes` (mm) become a new last piece (material 9), with their own copies of the
 * vertices the two share, moved down by `drop` mm (a cut that does not close). Every triangle keeps its corners' positions otherwise.
 */
function split(takes: (x: number, y: number, z: number) => boolean, drop = 0) {
  return (g: BufferGeometry, mesh: SkinnedMesh) => {
    const index = Array.from(g.index!.array), pos = g.getAttribute('position'), first = g.groups[0];
    const keep: number[] = [], moved: number[] = [];
    for (let k = first.start; k < first.start + first.count; k += 3) {
      const tri = index.slice(k, k + 3), mid = (f: (i: number) => number) => tri.reduce((s, i) => s + f(i), 0) / 3 / MM;
      (takes(mid(i => pos.getX(i)), mid(i => pos.getY(i)), mid(i => pos.getZ(i))) ? moved : keep).push(...tri);
    }
    const kept = new Set(keep), count = pos.count, copy = new Map<number, number>();
    for (const i of moved) if (kept.has(i) && !copy.has(i)) copy.set(i, count + copy.size);
    const own = new Set(moved.filter(i => !kept.has(i)));
    const grow = (a: BufferAttribute, shift: boolean) => {
      const v = Array.from(a.array as ArrayLike<number>), s = a.itemSize;
      if (shift) for (const i of own) v[i * s + 1] -= drop * MM;
      for (const i of copy.keys()) { const p = v.slice(i * s, i * s + s); if (shift) p[1] -= drop * MM; v.push(...p); }
      const out = new Float32BufferAttribute(v, s); out.name = a.name; return out;
    };
    for (const [name, a] of Object.entries(g.attributes)) g.setAttribute(name, grow(a as BufferAttribute, name === 'position'));
    if (g.morphAttributes.position) g.morphAttributes.position = g.morphAttributes.position.map(a => grow(a as BufferAttribute, false));
    const rest = index.slice(first.start + first.count), shiftBy = keep.length - first.count;
    first.count = keep.length;
    for (const o of g.groups.slice(1)) o.start += shiftBy;
    g.setIndex([...index.slice(0, first.start), ...keep, ...rest, ...moved.map(i => copy.get(i) ?? i)]);
    g.addGroup(first.start + keep.length + rest.length, moved.length, 9);
    mesh.updateMorphTargets();
  };
}

test('a face split into pieces keeps the chin, the mouth and the cheeks where the whole face has them (DeepSeek c606 3.3, Codex T-1756, T-1760)', () => {
  const rig: HeadRig = { eyes: [28, 15, 55] }, balls = [morph(skin), wig(1.1)];
  const whole = measure(balls, rig);
  assert.equal(whole.shape.facePath, 'anatomy');
  // [what, which triangles the new piece takes, its path]: the new piece is the wig's place + 1 (2).
  const cuts: [string, (x: number, y: number, z: number) => boolean, HeadShape['facePath']][] = [
    ['eyes above, mouth below (no piece carries both)', (_x, y) => y < 0, 'eyes'],
    ['cut through the mouth (the lower piece only the lips move)', (_x, y) => y < -25, 'anatomy'],
    ['cut below the mouth (the chin unmoved)', (_x, y) => y < -55, 'anatomy'],
    ['a side piece only the lids move', x => x > 35, 'anatomy'],
  ];
  for (const [what, takes, path] of cuts) for (const drop of [0, 0.01, 0.5]) {
    const part = measure(balls, rig, split(takes, drop)), name = `${what}, ${drop} mm apart`;
    assert.equal(part.shape.facePath, path, `${name}: path`);
    assert.ok(worst(part, [0, 2]) < 0.5, `${name}: ${worst(part, [0, 2]).toFixed(1)} mm off her face`);
    assert.ok(drift(part.shape, whole.shape) < drop + 0.5, `${name}: ${drift(part.shape, whole.shape).toFixed(2)} mm from the whole face's points`);
    part.mesh.geometry.dispose();
  }
  whole.mesh.geometry.dispose();
  // The repro: a mask cut at y = 0, the top moved by both families (all of it by the lips), the bottom by none: the chin stays low.
  const top = half((_x, y) => y > 0), bottom = half((_x, y) => y <= 0);
  const lipsAll = (g: BufferGeometry) => { const lips = g.morphAttributes.position![0], o = g.groups[0]; for (let t = o.start; t < o.start + o.count; t++) lips.setY(g.index!.getX(t), -2 * MM); };
  const repro = measure([morph(top), bottom, wig(1.1)], EYES, lipsAll);
  assert.ok(repro.shape.chin.y / MM < -40, `chin at y ${(repro.shape.chin.y / MM).toFixed(1)} mm (0 before)`);
  sits('mask cut at y 0, only the top moved', repro, [0, 1], 'eyes');
  // Moved in part, as a face's skin: the top votes, the unmoved bottom (the chin) continues it (the chin at the cut, y -28 mm, before).
  const partTop = (g: BufferGeometry) => { const lips = g.morphAttributes.position![0], pos = g.getAttribute('position'), o = g.groups[0]; for (let t = o.start; t < o.start + o.count; t++) { const i = g.index!.getX(t); if (pos.getY(i) / MM < 12) lips.setY(i, -2 * MM); } };
  const cut = measure([morph(half((_x, y) => y > -30)), half((_x, y) => y <= -30), wig(1.1)], EYES, partTop);
  assert.ok(cut.shape.chin.y / MM < -45, `chin at y ${(cut.shape.chin.y / MM).toFixed(1)} mm`);
  sits('mask cut below the mouth, the top moved in part', cut, [0, 1], 'anatomy');
});

/** Codex T-1725 / T-1753: thickens group 0 backwards by `t` mm and closes its rim (a face 30 mm thick). */
function slab(t: number) {
  return (g: BufferGeometry) => {
    const index = Array.from(g.index!.array), orig = index.slice(0, g.groups[0].count), ids = new Map<number, number>(), edges = new Map<string, number[][]>();
    const count = g.getAttribute('position').count;
    for (const i of orig) if (!ids.has(i)) ids.set(i, count + ids.size);
    for (const [name, a] of Object.entries(g.attributes)) {
      const v = Array.from(a.array as ArrayLike<number>), s = a.itemSize;
      for (const i of ids.keys()) { const p = v.slice(i * s, i * s + s); if (name === 'position') p[2] -= t * MM; if (name === 'normal') p.forEach((x, k) => (p[k] = -x)); v.push(...p); }
      g.setAttribute(name, new BufferAttribute(new Float32Array(v), s));
    }
    for (let i = 0; i < orig.length; i += 3) for (let j = 0; j < 3; j++) {
      const x = orig[i + j], y = orig[i + (j + 1) % 3], k = `${Math.min(x, y)}:${Math.max(x, y)}`;
      if (!edges.has(k)) edges.set(k, []);
      edges.get(k)!.push([x, y]);
    }
    const extra = orig.map(i => ids.get(i)!).reverse();
    for (const e of edges.values()) if (e.length === 1) { const [[a, b]] = e, A = ids.get(a)!, B = ids.get(b)!; extra.push(b, a, A, b, A, B); }
    index.splice(orig.length, 0, ...extra);
    g.groups[0].count += extra.length;
    for (const o of g.groups.slice(1)) o.start += extra.length;
    g.setIndex(index);
  };
}
/**
 * Codex T-1753: a mouth shape and a blink that each move a handful of a piece's front points (a slice of them by height: the mouth's at
 * 35 %, the blink's at 65 %), `lips[k]` / `lids[k]` points of piece k.
 */
function handful(lips: Record<number, number>, lids: Record<number, number>) {
  return (g: BufferGeometry, mesh: SkinnedMesh) => {
    const pos = g.getAttribute('position');
    const make = (name: string, counts: Record<number, number>, at: number) => {
      const a = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3); a.name = name;
      for (const [k, n] of Object.entries(counts)) {
        const o = g.groups[Number(k)], seen = new Set<number>();
        for (let i = o.start; i < o.start + o.count; i++) seen.add(g.index!.getX(i));
        const list = [...seen].filter(i => pos.getZ(i) > 0).sort((i, j) => pos.getY(i) - pos.getY(j)), from = Math.floor(list.length * at);
        for (const i of list.slice(from, from + n)) a.setY(i, -2 * MM);
      }
      return a;
    };
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [make('あ', lips, 0.35), make('まばたき', lids, 0.65)]; // ui-zh-ok: MMD morph names inside a model
    mesh.updateMorphTargets();
  };
}

test('a few mouth-moved points on an open shell do not give it the chin (Codex T-1753, T-1761)', () => {
  const lowMask: Ball = { radius: R, at: [0, -34, 0], keep: (_x, _y, z) => z > 72 };
  const openShell: Ball = { radius: 125, keep: (x, y, z) => !(z > 105 && Math.abs(x) < 30 && Math.abs(y + 24) < 34) };
  const lockLower: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] };
  const rig: HeadRig = { eyes: [38, -20, 69] }, balls = [lowMask, openShell, lockLower];
  const thick = (lips: Record<number, number>) => (g: BufferGeometry, mesh: SkinnedMesh) => { slab(30)(g); handful(lips, { 0: 8 })(g, mesh); };
  // Round 3: the lock below hangs apart from her head and leaves its frame; read from her head's own middle, her 30 mm face is no sheet,
  // but it is seen through the shell's opening: the shell is worn over it (it took all four, 44-69 mm off, before).
  sits('shapes only, no lock below', measure([lowMask, openShell], {}, g => slab(30)(g)), [0], 'geometry');
  sits('shapes only, the lock below', measure(balls, {}, g => slab(30)(g)), [0], 'geometry');
  const own = measure(balls, rig, thick({ 0: 8 }));
  sits('only her face moved', own, [0], 'anatomy');
  // Two, three or eight of the shell's points move with the mouth (three: the chin 60.7 mm off, the mouth 7.1 mm, before).
  for (const n of [2, 3, 8]) {
    const m = measure(balls, rig, thick({ 0: 8, 1: n }));
    assert.ok(drift(m.shape, own.shape) < 0.01, `shell ${n}: ${drift(m.shape, own.shape).toFixed(2)} mm from where her face alone puts them`);
    sits(`shell moved ${n} points with the mouth`, m, [0], 'anatomy');
  }
  // The mouth moves only the shell, the blink only her face: no piece carries both, the shapes decide (and still find her face).
  sits('mouth on the shell, blink on her face', measure(balls, rig, (g, mesh) => { slab(30)(g); handful({ 1: 8 }, { 0: 8 })(g, mesh); }), [0], 'eyes');
  // Both families move eight points of each: the shell is worn over her face, which is shaped like a face (the shell took all four, 60.7 mm
  // off, before).
  sits('both families on both', measure(balls, rig, (g, mesh) => { slab(30)(g); handful({ 0: 8, 1: 8 }, { 0: 8, 1: 8 })(g, mesh); }), [0], 'anatomy');
});

test('eye bones near the top or the bottom of the head\'s box are no eye line (DeepSeek c606 3.4)', () => {
  const low = { x: -99, y: -99, z: -99 }, high = { x: 99, y: 99, z: 99 }, center = { x: 0, y: 0, z: 0 };
  const at = (y: number) => eyeLineFrame([{ x: 30, y, z: 45 }, { x: -30, y, z: 45 }], low, high, center);
  assert.equal(at(20)!.headHeight, 158);
  // Round 4 (Codex T-1815 / T-1820): no longer how near the box's edge they sit (a tail stretching the box moved that), but whether they lie
  // on her face: the mask under the wig reaches 54 mm up and down.
  const face = { low: { x: -54, y: -54, z: 72 }, high: { x: 54, y: 54, z: 90 } };
  const on = (y: number) => eyesOnFace([{ x: 30, y, z: 45 }, { x: -30, y, z: 45 }], face.low, face.high);
  assert.equal(on(-75), false, 'eyes 21 mm below her face');
  assert.equal(on(75), false, 'eyes 21 mm above it');
  assert.equal(on(20), true);
  assert.equal(on(53.9), true);
  assert.equal(on(54.1), false);
  // End to end: the eye line is given up, and the shapes read the mask under the wig right (13.8 mm off on the wig before).
  sits('eyes near the bottom', measure([mask, wig(1.1)], { eyes: [30, -75, 45] }), [0], 'geometry');
  // A long tail with eyes near the top: the eye line is given up too (271.4 mm off on the tail before, path 'eyes'). The shapes alone still
  // read the tail for her face here (DeepSeek c605 2.3, not solved): see the record.
  const tailed = measure([mask, wig(1.1), tail], { eyes: [30, 75, 45] });
  assert.equal(tailed.shape.facePath, 'geometry');
  tailed.mesh.geometry.dispose();
});

test('a family that moves all of a piece casts no vote; a piece beside her face continues it, one over it does not', () => {
  // Pieces 0 (20 points) and 1 (10 points), one root each. Lips move 15 of piece 0 (75 %) and all of piece 1; lids 4 of piece 0 and all of 1.
  const root = (i: number) => (i < 20 ? 0 : 1), big = new Set([0, 1]);
  const moved = Array.from({ length: 30 }, (_, i) => (i < 20 ? (i < 15 ? 1 : 0) | (i >= 16 ? 2 : 0) : 3));
  const found = anatomyOf(moved, 30, big, root)!;
  assert.deepEqual([...found.both], [0], 'piece 1, moved whole by both, does not vote');
  assert.deepEqual([...found.pieces].sort(), [0, 1]);
  assert.equal(anatomyOf(moved.map((v, i) => (i < 20 ? (i < 19 ? 1 : 2) : v)), 30, big, root), null, 'lips moving 19 of 20 and lids 1: the lids are too few to vote');
  // meetsFace on a 6 × 2 grid of directions (around wraps), all in front; her face covers the first two columns.
  const bins = (row: (number | null)[]) => ({ min: Float32Array.from([...row, ...row], v => v ?? Infinity), max: Float32Array.from([...row, ...row], v => v ?? -Infinity) });
  const face = bins([90, 90, null, null, null, null]), fronts = Array.from({ length: 12 }, (_, b) => b);
  assert.equal(meetsFace(bins([null, null, 90.4, 90, null, null]), [face], fronts, 6, 2, 1), true, 'beside it, 0.4 mm apart');
  assert.equal(meetsFace(bins([null, null, null, 90, null, null]), [face], fronts, 6, 2, 1), false, 'not next to it');
  assert.equal(meetsFace(bins([null, null, 80, 80, null, null]), [face], fronts, 6, 2, 1), false, 'far behind it');
  assert.equal(meetsFace(bins([90.5, 99, 90, null, null, null]), [face], fronts, 6, 2, 1), false, 'over all of it');
  assert.equal(meetsFace(bins([null, 99, 90, null, null, null]), [face], fronts, 6, 2, 1), false, 'over half of its directions is not beside it');
});
