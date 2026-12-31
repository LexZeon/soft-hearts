// 2026-12-20 (docs/claude/2026-12-20-face-skin-anchors.md): which piece of a head is her face, from what the rig itself carries first.
// DeepSeek c605 section 2 and Codex T-1725 / T-1731 / T-1732 (research on the bridge, read only), rewritten with neutral names:
//  - a shallow open cup behind the mouth and a flat sheet hidden inside a full face passed as "shaped like a face", so the whole face read
//    as a shell and the face points sank 13–60 mm onto the cup, the sheet or a lock below;
//  - a face in two pieces under a wig backed under a quarter of the wig's front each, so the wig became her face (9–30 mm out);
//  - a tall hat or a long ponytail moved the head's middle and height, and the wig or the tail became her face (80–270 mm off);
//  - an even number of directions asked for more than half of them to be shallow.
// Her face's own morphs (lips and lids) now say which pieces are her face ('anatomy'); without them the shapes decide, read also from the eye
// line when the rig has eye bones ('eyes'), else alone ('geometry'). Each case checks the path taken and where the face points sit.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { BufferGeometry } from 'three';
import { MM, ballHead, gapsTo, type Ball, type HeadRig } from './helpers/head-balls';
import { measureHead, type HeadShape } from '../src/unbound/arm-reach-head';
import { faceShaped, headSkin, SHEET_HEAD } from '../src/unbound/head-skin';
import { eyeLineFrame, movedPoints, MOVED_LIDS, MOVED_LIPS } from '../src/unbound/face-evidence';

const R = 90;
const skin: Ball = { radius: R };
const mask: Ball = { radius: R, keep: (_x, _y, z) => z > 0.8 * R };
const wig = (at: number): Ball => ({ radius: R * at });
const cup = (down: number, deep: number): Ball => ({ radius: 30, at: [0, -down, 48], grid: [24, 16], keep: (_x, _y, z) => z < 0, stretch: [1, 1, deep / 30] });
const sheet = (r: number): Ball => ({ radius: r, at: [0, -16, 48], keep: (_x, _y, z) => z > 0, grid: [24, 16] });
const flatten = (g: BufferGeometry) => { const a = g.groups[1], pos = g.getAttribute('position'); for (let i = a.start; i < a.start + a.count; i++) pos.setZ(g.index!.getX(i), 48 * MM); };
const lockLow: Ball = { radius: 40, at: [0, -110, 0], grid: [24, 16] };
const hat = (y: number): Ball => ({ radius: 50, at: [0, y, 0], grid: [24, 16] });
const tail = (length: number): Ball => ({ radius: 30, at: [0, -R - length, -20], grid: [24, 16] });
const half = (keep: (x: number, y: number) => boolean): Ball => ({ radius: R, keep: (x, y, z) => z > 0.8 * R && keep(x, y) });
const morph = (b: Ball, as: 'face' | 'mouth' = 'face'): Ball => ({ ...b, morph: as });
const EYES: HeadRig = { eyes: true };

/** Measures the head and asserts every face point sits on the pieces `face` (by place) and the path taken. */
function sits(what: string, balls: Ball[], face: number[], path: HeadShape['facePath'], rig: HeadRig = {}, edit?: (g: BufferGeometry) => void) {
  const { mesh, head } = ballHead(balls, rig);
  edit?.(mesh.geometry);
  const shape = measureHead(mesh, head)!;
  assert.equal(shape.facePath, path, `${what}: path`);
  for (const [name, gap] of Object.entries(gapsTo(mesh, shape, face))) assert.ok(gap < 0.5, `${what}: ${name} ${gap.toFixed(1)} mm off her face`);
  mesh.geometry.dispose();
}

test('a shallow open cup behind the mouth (3–6 mm deep) never takes her face (DeepSeek c605 2.1)', () => {
  for (const deep of [3, 6]) for (const down of [10, 20, 30]) {
    sits(`cup ${deep} mm deep, ${down} mm down`, [skin, cup(down, deep)], [0], 'geometry');
    sits(`cup ${deep} mm deep, ${down} mm down, with morphs`, [morph(skin), morph(cup(down, deep), 'mouth')], [0], 'anatomy', EYES);
  }
});

test('a flat sheet hidden inside a full face, with or without a lock below, never takes her face (Codex T-1725 D, P)', () => {
  for (const r of [27, 29]) sits(`flat sheet ${r} mm`, [skin, sheet(r)], [0], 'geometry', {}, flatten);
  for (const r of [25.9, 28]) sits(`flat sheet ${r} mm + lock below`, [skin, sheet(r), lockLow], [0], 'geometry', {}, flatten);
  sits('flat sheet 27 mm, with morphs', [morph(skin), morph(sheet(27), 'mouth')], [0], 'anatomy', EYES, flatten);
});

test('a face in two pieces under a wig or in an open shell is still her face (DeepSeek c605 2.2)', () => {
  const openShell: Ball = { radius: 125, keep: (x, y, z) => !(z > 105 && Math.abs(x) < 30 && Math.abs(y + 24) < 34) };
  for (const [split, a, b] of [['left/right', (x: number) => x < 0, (x: number) => x >= 0], ['top/bottom', (_x: number, y: number) => y > 0, (_x: number, y: number) => y <= 0]] as const) {
    for (const at of [1.1, 1.3]) sits(`${split} under wig ${at}`, [half(a), half(b), wig(at)], [0, 1], 'geometry');
    sits(`${split} in an open shell`, [half(a), half(b), openShell], [0, 1], 'geometry');
  }
  // With morphs: left and right halves each carry lips and lids (the morphs decide); top and bottom do not (the lids on one, the lips on the
  // other: the morphs give up and the shapes, read also from the eyes, decide).
  sits('left/right under wig 1.1, with morphs', [morph(half(x => x < 0)), morph(half(x => x >= 0)), wig(1.1)], [0, 1], 'anatomy', EYES);
  sits('top/bottom under wig 1.1, with morphs', [morph(half((_x, y) => y > 0)), morph(half((_x, y) => y <= 0)), wig(1.1)], [0, 1], 'eyes', EYES);
});

test('a tall hat or a long ponytail does not make a wig her face where the rig has eyes or face morphs (DeepSeek c605 2.3)', () => {
  for (const [name, extra] of [['hat 150', hat(150)], ['hat 240', hat(240)], ['tail 100', tail(100)], ['tail 200', tail(200)]] as const) {
    sits(`${name}, eye bones`, [mask, wig(1.1), extra], [0], 'eyes', EYES);
    sits(`${name}, face morphs (no eye bones)`, [morph(mask), wig(1.1), extra], [0], 'anatomy');
  }
  // The guards that held before still hold on the shapes alone (hat 240 and tail 200 there: see the record's "not solved").
  sits('hat 150, shapes alone', [mask, wig(1.1), hat(150)], [0], 'geometry');
  sits('tail 100, shapes alone', [mask, wig(1.1), tail(100)], [0], 'geometry');
});

test('eyes are only a second reading: eyes placed off the face do not move a face the shapes read right (Codex T-1731)', () => {
  const lowMask = (down: number): Ball => ({ radius: R, at: [0, -down, 0], keep: (_x, _y, z) => z > 72 });
  const openShell: Ball = { radius: 125, keep: (x, y, z) => !(z > 105 && Math.abs(x) < 30 && Math.abs(y + 24) < 34) };
  const lockLower: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] };
  // The eyes sit 34–36 mm above where this lowered face's eyes would be: read from them alone, the shell became her face (51–85 mm off).
  // Round 4 (Codex T-1815 / T-1820): the face lowered 32-36 mm reaches 18-14 mm up, the eyes sit at 20: above her face, they are not read at all.
  for (const down of [32, 34, 36]) sits(`mask ${down} mm down in an open shell, eyes left high`, [lowMask(down), openShell, lockLower], [0], 'geometry', EYES);
  for (const w of [99, 117]) sits(`mask in a ${w} mm wig, eyes`, [lowMask(0), { radius: w }, lockLower], [0], 'eyes', EYES);
});

test('a visor, goggles or a beard in front of her face never takes the face points (DeepSeek c605 2.5)', () => {
  const visor: Ball = { radius: 100, keep: (_x, y, z) => z > 70 && y > 5 && y < 45 };
  const beard: Ball = { radius: 96, keep: (_x, y, z) => z > 30 && y < -35 };
  const inner: Ball = { radius: 80, keep: (_x, y, z) => z > 60 && y > 0 && y < 40 };
  for (const [name, balls] of [['visor', [skin, visor]], ['beard', [skin, beard]], ['sheet inside at the eyes', [skin, inner]], ['visor inside a wig', [mask, wig(1.1), { ...visor, radius: 95 }]]] as [string, Ball[]][]) {
    sits(name, balls, [0], 'geometry');
    sits(`${name}, with morphs`, balls.map((b, i) => (i === 0 ? morph(b) : b)), [0], 'anatomy', EYES);
  }
  // Shape alone cannot tell a visor from a face: both are thin and bulge out (the repro asked faceShaped to say no; it cannot, and need not).
  const H = 180, visorSheet = Array.from({ length: 27 }, (_, i) => { const x = (i % 9) - 4, y = Math.floor(i / 9) - 1; return [x * 10, 60 + y * 10, 85 - 0.3 * x * x] as [number, number, number]; });
  assert.equal(faceShaped(visorSheet, visorSheet.map(() => 1), H), true);
});

test('"at least half" shallow admits exactly half on an even count (DeepSeek c605 2.4)', () => {
  const H = 180, n = 80, shallow = 0.03 * H, deep = 0.3 * H;
  const outer = Array.from({ length: n }, (_, i) => { const x = (i % 10) - 4.5, y = Math.floor(i / 10) - 3.5; return [x * 10, y * 10, 80 - 0.3 * (x * x + y * y)] as [number, number, number]; });
  assert.equal(faceShaped(outer, outer.map((_, i) => (i < n / 2 ? shallow : deep)), H), true);
  assert.equal(faceShaped(outer, outer.map((_, i) => (i < n / 2 ? deep : shallow)), H), true);
  assert.equal(faceShaped(outer, outer.map((_, i) => (i < n / 2 - 1 ? shallow : deep)), H), false);
  assert.ok(SHEET_HEAD > 0);
});

test('the morphs vote only through a piece both the lips and the lids move; what moves most is not her face (Codex T-1732)', () => {
  // The mouth's inside moves ten times as far as her lips (Gene's lower teeth: 32.4 mm against 14.6 mm): her face is still her face.
  sits('mouth inside moving 20 mm, lips 2 mm', [morph(skin), { ...morph(cup(20, 6), 'mouth'), move: 20 }], [0], 'anatomy');
  // Only the mouth's inside moves (her face's skin carries no morph): no piece carries both, the shapes decide; never the inside.
  sits('only the mouth inside moves', [skin, morph(cup(20, 6), 'mouth')], [0], 'geometry');
  // Her face's skin wrapping a whole hidden body (a head base under the skin): by shape alone that is hair over a scalp; her morphs say the
  // outer one is her face, and it is never worn.
  sits('face skin over a hidden body', [morph(skin), { radius: 80 }], [0], 'anatomy');
  // movedPoints: every vertex a family moves above the floor, however far the largest move.
  const lips = new Float32Array([32.4, 14.6, 0.1, 0]), lids = new Float32Array([0, 1, 0, 0]);
  assert.deepEqual([...movedPoints({ lips, lids }, [0, 1, 2, 3], 200)!], [MOVED_LIPS, MOVED_LIPS | MOVED_LIDS, 0, 0]);
  assert.equal(movedPoints({ lips: null, lids: null }, [0, 1], 200), null);
});

test('the eye line frame is given up for one eye, eyes that disagree, or eyes outside the head (Codex T-1731)', () => {
  const low = { x: -90, y: -90, z: -90 }, high = { x: 90, y: 90, z: 90 }, center = { x: 0, y: 0, z: 0 };
  const both = eyeLineFrame([{ x: 30, y: 20, z: 45 }, { x: -30, y: 20, z: 45 }], low, high, center)!;
  assert.deepEqual(both.center, { x: 0, y: 20, z: 0 });
  assert.equal(both.headHeight, 140);
  assert.equal(eyeLineFrame([{ x: 30, y: 20, z: 45 }], low, high, center), null, 'one eye');
  assert.equal(eyeLineFrame([{ x: 30, y: 20, z: 45 }, { x: -30, y: 40, z: 45 }], low, high, center), null, 'at different heights');
  assert.equal(eyeLineFrame([{ x: 30, y: 20, z: 45 }, { x: -30, y: 20, z: 70 }], low, high, center), null, 'at different depths');
  assert.equal(eyeLineFrame([{ x: 30, y: 20, z: 95 }, { x: -30, y: 20, z: 95 }], low, high, center), null, 'in front of the head');
});

test('her face\'s own pieces are never worn: her skin over a hidden body stays her skin', () => {
  const { mesh } = ballHead([skin, { radius: 80 }]), g = mesh.geometry, pos = g.getAttribute('position');
  const points = Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }));
  const triangles = Array.from(g.index!.array), materials = new Array(triangles.length / 3).fill(0), outer = new Uint8Array(pos.count);
  for (const [k, o] of g.groups.entries()) for (let i = o.start; i < o.start + o.count; i++) { materials[Math.floor(i / 3)] = k; if (k === 0) outer[g.index!.getX(i)] = 1; }
  const at = { points, triangles, materials, headHeight: 2 * R * MM, center: { x: 0, y: 0, z: 0 } };
  // Her lips move the lower front of the outer piece, her lids its upper front (round 2: a family moving all of a piece moves it whole, no
  // face evidence; this test moved every outer point with both until then).
  const part = (i: number) => (points[i].z > 0 ? (points[i].y < 0 ? MOVED_LIPS : MOVED_LIDS) : 0);
  const shapes = headSkin(at), rig = headSkin({ ...at, moved: outer.map((v, i) => (v ? part(i) : 0)) });
  assert.equal(shapes.path, 'geometry');
  assert.equal(shapes.skin.some((v, i) => v && outer[i]), false, 'by shape alone the outer piece is worn over the inner one (hair over a scalp)');
  assert.equal(rig.path, 'anatomy');
  assert.equal(rig.skin.every((v, i) => !outer[i] || v), true, 'her morphs move the outer piece: it is her skin');
  g.dispose();
});

test('a small charm beside a coarse face is not her skin (T-1283 size rule, after the anchor paths came in)', () => {
  // A coarse head whose cheek rows are empty falls back to the skin's ellipsoid; a 28 mm charm beside the left cheek must not be in it.
  const { mesh, head } = ballHead([{ radius: R, grid: [6, 4] }, { radius: 14, at: [80, -10, 60], grid: [8, 6] }]);
  const { cheek } = measureHead(mesh, head)!;
  assert.ok(Math.abs(cheek.left.x + cheek.right.x) / MM < 1, `the cheeks mirror each other: left ${(cheek.left.x / MM).toFixed(1)}, right ${(cheek.right.x / MM).toFixed(1)} mm`);
  mesh.geometry.dispose();
});

test('headSkin says which path it took; no triangles: none', () => {
  const pts = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }];
  assert.equal(headSkin({ points: pts, triangles: null, headHeight: 1, center: { x: 0, y: 0, z: 0 } }).path, 'none');
});

test('which path each model takes: the bundled models by their morphs, a rig with eyes and no morphs by its eye line too', async () => {
  const { loadPublicGeneForTargets } = await import('./public-gene-fixture');
  const { syntheticStandardBody } = await import('./helpers/unbound-vrm');
  const { measureArmHead } = await import('../src/unbound/measured-arm-head');
  const { softModelOf } = await import('../src/stage');
  const { mouthRig, RIG_A } = await import('./helpers/mouth-cover-rig');
  const { readFile } = await import('node:fs/promises');
  const headOf = (bones: readonly { name: string }[]) => bones.find(b => b.name === '頭')!; // ui-zh-ok: MMD bone name
  const gene = await loadPublicGeneForTargets();
  assert.equal(measureHead(gene.mesh, headOf(gene.mesh.skeleton.bones) as never)!.facePath, 'anatomy', 'Gene: あ and まばたき move her face'); // ui-zh-ok: MMD morph names
  gene.close();
  const one = await syntheticStandardBody('1.0', new Uint8Array(await readFile('assets/bundled/one/one.vrm')));
  assert.equal(measureArmHead(one.mesh, headOf(one.mesh.skeleton.bones) as never, softModelOf(one.mesh)!)!.facePath, 'anatomy', 'One: Fcl_MTH_A and Fcl_EYE_Close on her face part');
  const rig = mouthRig(RIG_A);
  assert.equal(measureHead(rig.mesh, rig.bone.head)!.facePath, 'eyes', 'a synthetic rig with eye bones, no morphs');
});
