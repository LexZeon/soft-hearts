// 2026-12-20, round 6 (docs/claude/2026-12-20-face-skin-anchors.md "第六轮"): Codex T-1934 / T-1935 / T-1936 and T-1942 (research on the
// bridge, read only), rewritten with neutral names (tests/helpers/head-side-pieces.ts):
//  - a hood whose opening is shifted 40 mm moved the frame's middle past the halfway mark between two points of the same height under the
//    mask's chin, and the chin (and the chin rest's goal with it) moved 6.53 mm along the mask;
//  - a closed piece hanging 13 mm beside her head, which her head's frame had already left out, still widened her side hair: the palm on
//    her cheek went 49.9 mm farther out;
//  - the same piece passing into her head stretched her frame until its middle fell below her chin, and her face points left her face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leastOnFace, measureHead } from '../src/unbound/arm-reach-head';
import { MM, ballHead, faceAnchors, gapsTo } from './helpers/head-balls';
import { PATCH_IN_BALL, handBesidePieces, handGoals, hoodedMask, sidePiece, sideTube } from './helpers/head-side-pieces';

const mm = (v: { x: number; y: number; z: number }) => [v.x / MM, v.y / MM, v.z / MM].map(n => +n.toFixed(3) || 0);
function read(made: ReturnType<typeof hoodedMask>) {
  const shape = measureHead(made.mesh, made.head)!;
  return { shape, made, goals: handGoals(shape, made.head, made.mesh), gaps: gapsTo(made.mesh, shape, [0]) };
}
const apartMm = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('the chin under a hooded mask stays put when the hood\'s opening moves, and so does the chin rest (Codex T-1934, T-1936)', () => {
  for (const eyes of [true, false]) {
    const centred = read(hoodedMask(0, { eyes }));
    assert.deepEqual(mm(centred.shape.chin), [0, -50.001, 74.832], `eyes ${eyes}: the centred chin`);
    for (const dx of [15, 30, 40, -40]) {
      const r = read(hoodedMask(dx, { eyes }));
      assert.deepEqual(mm(r.shape.chin), mm(centred.shape.chin), `eyes ${eyes}, opening ${dx} mm: chin`);
      for (const [name, gap] of Object.entries(r.gaps)) assert.ok(gap < 1e-6, `eyes ${eyes}, opening ${dx} mm: ${name} ${gap} mm off the mask`);
      for (const side of ['left', 'right']) {
        const moved = apartMm(r.goals[`${side} chin`], centred.goals[`${side} chin`]);
        assert.ok(moved < 1e-6, `eyes ${eyes}, opening ${dx} mm: ${side} chin rest moved ${moved.toFixed(3)} mm`);
      }
    }
  }
});

test('the chin holds where the face itself or the eyes would mislead a midline (Codex T-1935\'s counter-cases)', () => {
  for (const eyes of [true, false]) {
    const at = mm(read(hoodedMask(0, { eyes })).shape.chin);
    const cases: [string, ReturnType<typeof hoodedMask>][] = [
      ['opening 40, mirrored', hoodedMask(40, { eyes, mirror: true })],
      ...[46, 44, 40].map(clip => [`one side of the mask cut at x ${clip}`, hoodedMask(0, { eyes, clip })] as [string, ReturnType<typeof hoodedMask>]),
      ['cut at 40, mirrored', hoodedMask(0, { eyes, clip: 40, mirror: true })],
      ...(eyes ? [3, 4, -4, 24].map(d => [`eyes moved ${d} mm`, hoodedMask(0, { eyeShift: d })] as [string, ReturnType<typeof hoodedMask>]) : []),
    ];
    for (const [what, made] of cases) {
      const chin = mm(read(made).shape.chin);
      assert.deepEqual(chin.map(Math.abs), at.map(Math.abs), `eyes ${eyes}, ${what}: chin ${chin}`);
      assert.equal(chin[0], 0, `eyes ${eyes}, ${what}: chin on the midline`);
    }
  }
});

test('a long tail behind her head that moves the frame sideways leaves the chin on her midline (Codex T-1942)', () => {
  for (const x of [96, -96]) for (const z of [-104.8, -90]) {
    const r = read(sidePiece(x, z, 'near'));
    assert.equal(mm(r.shape.chin)[0], 0, `tail at ${x}/${z}: chin x`);
  }
});

test('points tied on the key go by the middle of their own row, never by a middle from outside it (arm-reach-head.ts leastOnFace)', () => {
  const p = (x: number, y: number, z = 0) => ({ x, y, z });
  const low = (q: { y: number }) => q.y, never = () => false;
  // No tie: the least key, wherever it lies.
  assert.deepEqual(leastOnFace([p(9, -1), p(0, 0), p(-9, -2)], low, never), p(-9, -2));
  // A row of five centred on x 5: its middle, in any order.
  const row = [p(-5, -1), p(0, -1), p(5, -1), p(10, -1), p(15, -1), p(5, 0)];
  for (const order of [row, [...row].reverse()]) assert.deepEqual(leastOnFace(order, low, never), p(5, -1));
  // The row cut at one end in `list`: read across `among`, its middle still.
  assert.deepEqual(leastOnFace(row.slice(0, 4), low, never, row), p(5, -1));
  // A mirrored pair: the frontmost, then the one on her left (+x).
  assert.deepEqual(leastOnFace([p(-2, -1, 3), p(2, -1, 3)], low, never), p(2, -1, 3));
  assert.deepEqual(leastOnFace([p(-2, -1, 4), p(2, -1, 3)], low, never), p(-2, -1, 4));
  // Floating points neither win nor count toward the row's middle.
  const floats = (q: { x: number }) => q.x >= 10;
  assert.deepEqual(leastOnFace(row, low, floats), p(0, -1));
  assert.equal(leastOnFace([p(12, 0)], low, floats), null);
});

/** The head without any piece beside it: what every goal should stay at. */
const plain = () => read(ballHead(PATCH_IN_BALL, { eyes: true }));
function sameGoals(what: string, r: ReturnType<typeof read>, base: ReturnType<typeof read>, keys = Object.keys(base.goals)) {
  for (const k of keys) { const d = apartMm(r.goals[k], base.goals[k]); assert.ok(d < 1e-6, `${what}: ${k} goal moved ${d.toFixed(3)} mm`); }
}

test('a closed piece hanging beside her head, apart from it, does not widen her side hair (Codex T-1942)', () => {
  const base = plain();
  for (const s of [1, -1]) {
    const r = read(sidePiece(125 * s, 45));
    assert.deepEqual([r.shape.hairSide.left, r.shape.hairSide.right].map(v => +(v / MM).toFixed(3)), [base.shape.hairSide.left, base.shape.hairSide.right].map(v => +(v / MM).toFixed(3)), `piece at ${125 * s}: side widths`);
    sameGoals(`piece at ${125 * s}`, r, base);
    for (const [name, p] of Object.entries(faceAnchors(r.shape))) assert.deepEqual(mm(p), mm(faceAnchors(base.shape)[name as 'chin']), `piece at ${125 * s}: ${name}`);
  }
});

test('the hand on her cheek keeps off that piece with it left out of the side hair, and nearer her head (real ArmReach, 60 and 30 fps)', { timeout: 120_000 }, () => {
  for (const fps of [60, 30]) {
    const balls = [...PATCH_IN_BALL, sideTube(125, 45)];
    const now = handBesidePieces(balls, 'left', fps), wide = handBesidePieces(balls, 'left', fps, 140);
    assert.ok(now.width < 91, `${fps} fps: side width ${now.width.toFixed(2)} mm`);
    assert.equal(now.crossing[2], 0, `${fps} fps: frames through the piece`);
    assert.ok(now.nearest[2] > 15, `${fps} fps: nearest to the piece ${now.nearest[2].toFixed(1)} mm`);
    assert.ok(now.nearest[1] < wide.nearest[1] - 10, `${fps} fps: nearest to her head ${now.nearest[1].toFixed(1)} mm, ${wide.nearest[1].toFixed(1)} mm with the piece's width`);
  }
});

test('the same piece passing into her head: her face points stay on her face, and the hand goes round it as hair (Codex T-1942, T-1897)', () => {
  const base = plain();
  for (const s of [1, -1]) {
    const r = read(sidePiece(85 * s, 45)), side = s > 0 ? 'left' : 'right', other = s > 0 ? 'right' : 'left';
    assert.equal(r.shape.facePath, 'eyes', `piece at ${85 * s}: path`);
    for (const [name, gap] of Object.entries(r.gaps)) assert.ok(gap < 1e-6, `piece at ${85 * s}: ${name} ${gap.toFixed(3)} mm off her face`);
    for (const [name, p] of Object.entries(faceAnchors(r.shape))) assert.deepEqual(mm(p), mm(faceAnchors(base.shape)[name as 'chin']), `piece at ${85 * s}: ${name}`);
    // It passes into her head: hair she wears beside her cheek, which the hand goes round on that side only.
    const width = r.shape.hairSide[side] / MM, plainWidth = base.shape.hairSide[side] / MM;
    assert.ok(width > plainWidth + 10, `piece at ${85 * s}: ${side} width ${width.toFixed(2)} mm (plain ${plainWidth.toFixed(2)})`);
    sameGoals(`piece at ${85 * s}`, r, base, [`${other} cheek`, 'left mouth', 'right mouth', 'left chin', 'right chin']);
  }
});
