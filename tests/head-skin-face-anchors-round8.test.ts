// 2026-12-21, face anchors round 8 (docs/claude/2026-12-20-face-skin-anchors.md "第八轮"; DeepSeek c613 §4 and §5, Codex T-1897 before
// them): where her head's frame sits is no longer what says which pieces are her face, and a coarse face's middle is read from its shape.
//  - §4: a long piece passing into her head (a lock she wears there) stretched the frame read from every piece; its middle fell below her head
//    and, without eye bones, the reading from there took the wrong piece for her face: her chin at the bottom of her head, her mouth 118 mm
//    below her face. Passing in from right below, the piece was read as her skin and took her chin and her middle with eye bones too.
//  - §5: a coarse row's front was its nearest point: with no point on her middle and one side cut away, her middle moved half a step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measureHead } from '../src/unbound/arm-reach-head';
import { faceMiddle, type P3 } from '../src/unbound/head-face-anchor';
import { frameCore } from '../src/unbound/head-body';
import { headSkin } from '../src/unbound/head-skin';
import { eyeLineFrame } from '../src/unbound/face-evidence';
import { MM, ballHead, faceAnchors, type Ball } from './helpers/head-balls';
import { PATCH_IN_BALL, sideTube } from './helpers/head-side-pieces';
import { ballRig, runReach } from './helpers/wrist3a-run';

const mm = (v: P3) => [v.x / MM, v.y / MM, v.z / MM].map(n => +n.toFixed(3) || 0);
function measured(balls: Ball[], eyes: boolean) {
  const { mesh, head } = ballHead(balls, { eyes }), shape = measureHead(mesh, head)!;
  return { shape, anchors: Object.fromEntries(Object.entries(faceAnchors(shape)).map(([k, p]) => [k, mm(p)])) };
}
const tube = (x: number, z: number, keep?: Ball['keep']): Ball => ({ ...sideTube(x, z), ...(keep ? { keep } : {}) });
/** The piece's end nearest her head opened (DeepSeek c613's and round 7's), so it passes into her head. */
const topIn: Ball['keep'] = (x, y) => !(x < -20 && y > 20);

test('§4: without eye bones, a piece passing into her head beside her face moves none of her face points, nor her frame', () => {
  const plain = measured(PATCH_IN_BALL, false);
  assert.deepEqual(plain.anchors.chin, [0, -50.001, 74.832]);
  assert.deepEqual(plain.anchors.mouth, [0, -28.93, 85.224]);
  // DeepSeek c613 §4: chin [0,-99,0] and mouth [0,-118.301,89.411] on main, the frame's middle 175 mm below her head.
  const piece = measured([...PATCH_IN_BALL, tube(110, 45, topIn)], false);
  assert.deepEqual(piece.anchors, plain.anchors, 'DeepSeek c613 §4');
  assert.equal(piece.shape.facePath, 'geometry');
  assert.deepEqual(mm(piece.shape.center), mm(plain.shape.center), 'her frame is her head\'s, not the piece\'s');
  // Round 7's sweep without eye bones: 485 of its 1040 cases moved 123-151 mm on main. A share of them, both sides.
  for (const x of [80, 92, 110, 128]) for (const s of [1, -1]) for (const z of [-90, 0, 45]) for (const keep of [undefined, topIn]) {
    const r = measured([...PATCH_IN_BALL, tube(s * x, z, keep)], false);
    assert.deepEqual(r.anchors, plain.anchors, `piece at ${s * x}/${z}${keep ? ', open' : ''}`);
  }
});

test('§4: a long piece passing into her head from below, above or behind moves none of her face points, with or without eye bones', () => {
  for (const eyes of [false, true]) {
    const plain = measured(PATCH_IN_BALL, eyes);
    const pieces: [string, Ball][] = [];
    // Below her head (a lock or a tail straight down): main moved her face points 70-407 mm, with eye bones 82-407 mm.
    for (const x of [0, 20, 40, 60]) for (const z of [-60, 0]) {
      pieces.push([`below ${x}/${z}`, tube(x, z)], [`below ${x}/${z} open`, tube(x, z, (_x, y) => y < 28)]);
    }
    // A tall piece on top, open at its foot (a hat passing into her hair), and one going back (a ponytail): main 89-134 mm.
    for (const x of [0, 60, 110]) pieces.push([`top ${x}`, { radius: 30, at: [x, 235, 0], stretch: [1, 215 / 30, 1], grid: [24, 16], keep: (_x, y) => y > -28 }]);
    for (const y of [0, -60]) pieces.push([`back ${y}`, { radius: 30, at: [0, y, -235], stretch: [1, 1, 215 / 30], grid: [24, 16], keep: (_x, _y, z) => z < 28 }]);
    for (const [name, piece] of pieces) assert.deepEqual(measured([...PATCH_IN_BALL, piece], eyes).anchors, plain.anchors, `eyes ${eyes}, ${name}`);
  }
});

test('§4: her head\'s frame is read from the pieces around her head bone only when the frame of all of them lies outside those', () => {
  const box = (min: [number, number, number], max: [number, number, number]) => ({ min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] } });
  // 1: a ball round the bone; 2: a face inside it; 3: a long piece passing in from below; 4: a small charm.
  const boxes = new Map([[1, box([-99, -99, -99], [99, 99, 99])], [2, box([-54, -54, 72], [54, 54, 90])], [3, box([80, -450, 15], [140, -20, 75])], [4, box([0, 0, 95], [5, 5, 100])]]);
  const body = new Set([1, 2, 3, 4]);
  assert.equal(frameCore(boxes, body, { x: 0, y: 0, z: 0 }, 50), null, 'a frame inside her head stays');
  assert.equal(frameCore(boxes, body, { x: 20, y: 90, z: 0 }, 50), null, 'anywhere inside');
  assert.deepEqual([...frameCore(boxes, body, { x: 20, y: -175, z: 0 }, 50)!].sort(), [1, 2, 4], 'outside: her head\'s pieces, not the long one');
  assert.deepEqual([...frameCore(boxes, body, { x: 0, y: -175, z: 0 }, 50)!].sort(), [1, 2, 4], 'outside her head even when inside the long piece\'s box');
  // No large piece holds the bone (a face that is only a mask in front of it): the nearest one stands for her head.
  const mask = new Map([[2, box([-54, -54, 72], [54, 54, 90])], [3, box([80, -450, 15], [140, -20, 75])]]);
  assert.deepEqual([...frameCore(mask, new Set([2, 3]), { x: 40, y: -200, z: 50 }, 50)!], [2]);
  assert.equal(frameCore(mask, new Set([2, 3]), { x: 0, y: 0, z: 80 }, 50), null);
  // c603: a mask's cap with a ball behind its mouth, nearer the bone than the cap. The frame lies in the cap: it stays (taken from the
  // nearest piece, it would be the ball's alone and the ball would read as her face).
  const cap = new Map([[2, box([-72, -72, 54], [72, 72, 90])], [5, box([-20, -50, 28], [20, -10, 68])]]);
  assert.equal(frameCore(cap, new Set([2, 5]), { x: 0, y: -5, z: 59 }, 30), null);
});

test('§4: the chin rest, the hand over her mouth and the cheek rest stay where they are without the piece, no eye line (real ArmReach, 60 and 30 fps)', { timeout: 300_000 }, () => {
  // Eye bones 400 mm up lie on no face and in no frame: the rig reads her head as one without eye bones.
  const noEyes: [number, number, number] = [30, 400, 45], piece = tube(110, 45, topIn);
  for (const fps of [60, 30]) for (const pose of ['chin', 'mouth', 'cheek'] as const) {
    const run = (balls: Ball[]) => runReach(ballRig(balls, noEyes), 'right', fps, 4.5, { target: t => (t <= 3 ? { pose, weight: 1, wave: 0 } : null) });
    const without = run(PATCH_IN_BALL), withIt = run([...PATCH_IN_BALL, piece]);
    let apart = 0;
    withIt.frames.forEach((f, i) => { apart = Math.max(apart, Math.hypot(...f.wrist.map((v, k) => v - without.frames[i].wrist[k]))); });
    assert.ok(apart < 1e-6, `${fps} fps, ${pose}: the wrist ${apart.toFixed(3)} mm from where it is without the piece`);
    assert.equal(withIt.frames.filter(f => f.crossing).length, 0, `${fps} fps, ${pose}: no frame through her head`);
  }
});

/** A 90 mm ball's front (z > `front` mm), `around` columns turned `turn` of a step, the points `keep` accepts, with the ball's normals. */
function coarse(around: number, keep: (x: number) => boolean, turn: number, front = 72): { points: P3[]; normals: P3[] } {
  const points: P3[] = [], normals: P3[] = [];
  for (let j = 0; j <= 48; j++) for (let i = 0; i < around; i++) {
    const phi = Math.PI * j / 48, th = 2 * Math.PI * (i + turn) / around;
    const x = 90 * Math.sin(phi) * Math.sin(th), y = 90 * Math.cos(phi), z = 90 * Math.sin(phi) * Math.cos(th);
    if (z > front && keep(x)) { points.push({ x, y, z }); normals.push({ x: x / 90, y: y / 90, z: z / 90 }); }
  }
  return { points, normals };
}

test('§5: a coarse face\'s middle comes from the shape of its rows, not their nearest point', () => {
  // DeepSeek c613 §5: 18 columns, none on her middle, the +x side cut away. Main: -14.799 mm. Each row keeps two points on one side; their
  // normals say where it faces straight ahead.
  const half = coarse(18, x => x < 0, 0.5);
  assert.ok(Math.abs(faceMiddle(half.points, 2, half.normals)!) < 1e-6, `cut at her middle: ${faceMiddle(half.points, 2, half.normals)}`);
  const other = coarse(18, x => x > 0, 0.5);
  assert.ok(Math.abs(faceMiddle(other.points, 2, other.normals)!) < 1e-6, 'the other side');
  // Meshed out of step (a column 6 degrees off her middle): main 8.908 mm, whole or cut 20 mm out on one side. Rows with a point on each
  // side of the front read the curve's top; a row cut there reads its normals.
  const step = coarse(18, () => true, 0.3), stepCut = coarse(18, x => x < 20, 0.3);
  assert.ok(Math.abs(faceMiddle(step.points, 2)!) < 0.2, `out of step: ${faceMiddle(step.points, 2)}`);
  assert.ok(Math.abs(faceMiddle(stepCut.points, 2, stepCut.normals)!) < 0.2, `out of step, cut at 20: ${faceMiddle(stepCut.points, 2, stepCut.normals)}`);
  // Rows of one point say nothing about where her middle is when other rows can (main -20.617 mm).
  const lone = coarse(18, x => x < 0, 0.3);
  assert.ok(Math.abs(faceMiddle(lone.points, 2, lone.normals)!) < 1e-6, `rows of one point left out: ${faceMiddle(lone.points, 2, lone.normals)}`);
  // A fine face cut just past her middle (main -7.428 mm).
  const fine = coarse(72, x => x < -1, 0);
  assert.ok(Math.abs(faceMiddle(fine.points, 2, fine.normals)!) < 1e-6, `fine, cut 1 mm past her middle: ${faceMiddle(fine.points, 2, fine.normals)}`);
  // Normals that do not face forward are not read: the row's front point, as before.
  const back = half.normals.map(n => ({ x: n.x, y: n.y, z: -n.z }));
  assert.ok(Math.abs(faceMiddle(half.points, 2, back)! + 14.799) < 1e-3, 'normals facing back: not read');
  // One row, its front at its edge: normals turning so little that they would place it 100 mm out (past the 10 mm the row reaches), or past
  // the next point instead of past the front: not read either.
  const row = [{ x: -10, y: 0, z: 80 }, { x: -20, y: 0, z: 79.9 }];
  assert.equal(faceMiddle(row, 2, [{ x: -0.001, y: 0, z: 1 }, { x: -0.0011, y: 0, z: 1 }]), -10, 'flattening out past its reach');
  assert.equal(faceMiddle(row, 2, [{ x: -0.3, y: 0, z: 0.95 }, { x: -0.1, y: 0, z: 0.99 }]), -10, 'turning the wrong way');
  assert.ok(Math.abs(faceMiddle(row, 2, [{ x: -0.1, y: 0, z: 0.99 }, { x: -0.2, y: 0, z: 0.98 }])! - 0) < 1e-9, 'read: 10 mm on, within its reach');
});

test('§5: her mouth sits on her middle on a coarse face cut away on one side (her morphs say which piece is her face)', () => {
  for (const eyes of [false, true]) for (const [side, keep] of [['+x cut away', (x: number) => x < 0], ['-x cut away', (x: number) => x > 0]] as const) {
    const face: Ball = { radius: 90, keep: (x, _y, z) => z > 72 && keep(x), grid: [18, 48], turn: 0.5, morph: 'face' };
    const r = measured([face, { radius: 99 }], eyes);
    assert.equal(r.shape.facePath, 'anatomy');
    // Main: 15.328 / 15.495 mm off, on the last column before the cut.
    assert.ok(Math.abs(r.anchors.mouth[0]) < 1e-3, `eyes ${eyes}, ${side}: mouth x ${r.anchors.mouth[0]}`);
  }
});

test('headSkin handed a frame from outside her head (a caller\'s, not measureHead\'s) still reads her face by the eye line (rounds 6 and 7)', () => {
  // measureHead no longer gives headSkin such a frame (frameCore); headSkin keeps its own guard for any other caller: the frame of every
  // piece, 157 mm below her head, would read the long piece as her face.
  const q = (v: number[], f: number) => v[Math.min(v.length - 1, Math.floor(f * v.length))];
  for (const [x, keep] of [[100, (px: number, py: number) => !(px < -10 && py > 10)], [104, (_px: number, py: number) => py < 28]] as const) for (const s of [1, -1]) {
    const { mesh } = ballHead([...PATCH_IN_BALL, { ...sideTube(s * x, 45), keep }]);
    const g = mesh.geometry, pos = g.getAttribute('position'), index = Array.from(g.index!.array);
    const points = Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }));
    const materials = Array.from({ length: index.length / 3 }, (_, t) => g.groups.findIndex(o => 3 * t >= o.start && 3 * t < o.start + o.count));
    const axis = (k: 'x' | 'y' | 'z') => points.map(p => p[k]).sort((a, b) => a - b);
    const low = { x: q(axis('x'), 0.02), y: q(axis('y'), 0.02), z: q(axis('z'), 0.02) }, high = { x: q(axis('x'), 0.98), y: q(axis('y'), 0.98), z: q(axis('z'), 0.98) };
    const center = { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2, z: (low.z + high.z) / 2 };
    assert.ok(center.y / MM < -100, `piece at ${s * x}: the frame lies below her head`);
    const eyes = [{ x: 30 * MM, y: 20 * MM, z: 45 * MM }, { x: -30 * MM, y: 20 * MM, z: 45 * MM }];
    const read = headSkin({ points, triangles: index, materials, headHeight: high.y - low.y, center, eyeFrame: eyeLineFrame(eyes, low, high, center), eyes });
    const piece = g.groups[2], onPiece = new Set(index.slice(piece.start, piece.start + piece.count));
    assert.equal(read.path, 'eyes', `piece at ${s * x}: read by the eye line`);
    assert.equal([...onPiece].filter(i => read.face[i]).length, 0, `piece at ${s * x}: none of the long piece is her face`);
    assert.ok(read.face.some(Boolean), `piece at ${s * x}: her face found`);
    g.dispose();
  }
});
