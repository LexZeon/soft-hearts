// 2026-12-21, face anchors round 7 (docs/claude/2026-12-20-face-skin-anchors.md "第七轮"; DeepSeek c612 §5): "near her middle" read from
// her face, not from the frame's middle.
//  - a piece passing into her head beside her face widened the frame 16.9 mm sideways; the band around the frame's middle lost the middle of
//    her chin's row (chin 6.522 mm off her midline) and her mouth (7.577 mm off), and the chin rest and the hand over her mouth followed;
//  - a round head with no point in the mouth's band put the mouth at the frame's middle, 1.06 mm off her midline on a symmetric head;
//  - the same kind of piece, read from a frame that fell below her head, took the eye line's reading away (the eyes were asked whether they lie
//    on the face that reading found): her mouth sat 62 mm below her face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measureHead } from '../src/unbound/arm-reach-head';
import { faceMiddle, type P3 } from '../src/unbound/head-face-anchor';
import { MM, ballHead, faceAnchors, type Ball } from './helpers/head-balls';
import { PATCH_IN_BALL, handGoals, hoodedMask, sidePiece, sideTube } from './helpers/head-side-pieces';
import { mouthRig, RIG_A, RIG_B } from './helpers/mouth-cover-rig';
import { ballRig, runReach } from './helpers/wrist3a-run';

const mm = (v: P3) => [v.x / MM, v.y / MM, v.z / MM].map(n => +n.toFixed(3) || 0);
function anchorsOf(made: { mesh: Parameters<typeof measureHead>[0]; head: Parameters<typeof measureHead>[1] }) {
  const shape = measureHead(made.mesh, made.head)!;
  return { shape, anchors: Object.fromEntries(Object.entries(faceAnchors(shape)).map(([k, p]) => [k, mm(p)])), goals: handGoals(shape, made.head, made.mesh) };
}
const plain = () => anchorsOf(ballHead(PATCH_IN_BALL, { eyes: true }));
/** A long piece beside her head whose end near her head is open (so it passes into her head, as hair she wears there would). */
const openTube = (x: number, z: number, keep: Ball['keep']): Ball => ({ ...sideTube(x, z), keep });

test('a piece passing into her head beside her face moves neither her chin nor her mouth (DeepSeek c612 §5)', () => {
  const base = plain();
  assert.deepEqual(base.anchors.chin, [0, -50.001, 74.832]);
  assert.deepEqual(base.anchors.mouth, [0, -23.294, 86.933]);
  for (const x of [105, 110, 115, -105, -110, -115]) for (const z of [0, 45, -90]) {
    const r = anchorsOf(sidePiece(x, z, 'near'));
    assert.deepEqual(r.anchors, base.anchors, `piece at ${x}/${z}: her face points`);
    // The cheek goals go round the piece where it reaches her side: hair she wears there (round 6).
    for (const k of Object.keys(base.goals).filter(g => /chin|mouth/.test(g))) {
      const d = Math.hypot(...r.goals[k].map((v, i) => v - base.goals[k][i]));
      assert.ok(d < 1e-6, `piece at ${x}/${z}: ${k} goal moved ${d.toFixed(3)} mm`);
    }
  }
});

test('a round head with no point in the mouth\'s band puts the mouth on her midline, not at the frame\'s middle', () => {
  for (const [name, rig] of [['A', RIG_A], ['B', RIG_B]] as const) {
    const { mesh, bone } = mouthRig(rig), shape = measureHead(mesh, bone.head)!;
    assert.ok(Math.abs(shape.mouth.x / MM) < 1e-6, `rig ${name}: mouth ${(shape.mouth.x / MM).toFixed(3)} mm off her midline (frame middle ${(shape.center.x / MM).toFixed(3)})`);
    assert.ok(Math.abs(shape.chin.x / MM) < 1e-6, `rig ${name}: chin x`);
  }
});

test('read from a frame that fell below her head, the eye line still reads her face (the eyes are not asked about that frame\'s face)', () => {
  const base = plain();
  for (const [x, keep] of [[100, (px: number, py: number) => !(px < -10 && py > 10)], [102, (px: number, py: number) => !(px < -20 && py > 20)], [104, (_px: number, py: number) => py < 28]] as const) for (const s of [1, -1]) {
    const r = anchorsOf(ballHead([...PATCH_IN_BALL, openTube(s * x, 45, keep)], { eyes: true }));
    assert.equal(r.shape.facePath, 'eyes', `piece at ${s * x}: read by the eye line`);
    assert.deepEqual(r.anchors, base.anchors, `piece at ${s * x}: her face points`);
  }
});

test('eye bones ahead of her face and a piece passing into her head: her cheeks are read on the front of her face around her own middle', () => {
  // Round 3's front patch under a 99 mm wig, a lock below, eye pivots 87 mm forward (ahead of her face: the cheeks come from her front).
  const lock: Ball = { radius: 40, at: [0, -170, 0], grid: [24, 16] }, head: Ball[] = [{ radius: 90, keep: (_x, _y, z) => z > 72 }, { radius: 99 }, lock];
  const base = anchorsOf(ballHead(head, { eyes: [28, 4, 87] }));
  assert.deepEqual(base.anchors['right cheek'], [-50.63, -17.558, 72.307]);
  for (const x of [125, 128, -125, -128]) {
    const r = anchorsOf(ballHead([...head, openTube(x, 45, (px, py) => !(px * Math.sign(x) < -10 && py > 10))], { eyes: [28, 4, 87] }));
    // Round 8 (head-body.ts frameCore): this long piece pulled the frame's middle out of her head (22-25 mm sideways, 100 mm down); the frame
    // is read again from her head's own pieces and no longer moves.
    assert.ok(Math.abs(r.shape.center.x / MM) < 1e-6, `piece at ${x}: the frame's middle moved ${(r.shape.center.x / MM).toFixed(2)} mm`);
    assert.deepEqual(r.anchors, base.anchors, `piece at ${x}: her face points`);
  }
  // A large piece passing into the back of her head still widens the frame within her head (22-33 mm sideways): her middle is read from her
  // face (round 7), and her face points stay (read around the frame's middle, they moved).
  for (const [x, y, z, radius] of [[125, 0, -45, 70], [120, 20, -60, 60]] as const) for (const s of [1, -1]) {
    const r = anchorsOf(ballHead([...head, { radius, at: [s * x, y, z], grid: [24, 16], keep: px => !(px * s < -radius * 0.6) }], { eyes: [28, 4, 87] }));
    assert.ok(Math.abs(r.shape.center.x / MM) > 22, `piece behind at ${s * x}: the frame's middle moved ${(r.shape.center.x / MM).toFixed(2)} mm`);
    assert.deepEqual(r.anchors, base.anchors, `piece behind at ${s * x}: her face points`);
  }
});

test('ties under her chin still go by the middle of its own row across her whole face (round 6), now that the band sits on her middle', () => {
  // A mask cut close to its middle: what is left of the row under its chin runs from -19.6 to 6.5 mm; its own middle picks -6.522 (as before
  // round 7). The band around her middle alone (-13.0 to 6.5 mm) would pick 0. Her mouth stays on her middle either way.
  for (const eyes of [true, false]) for (const clip of [8, 10, 12]) for (const mirror of [false, true]) {
    const r = anchorsOf(hoodedMask(0, { eyes, clip, mirror }));
    assert.deepEqual(r.anchors.chin, [mirror ? 6.522 : -6.522, -50.001, 74.548], `eyes ${eyes}, cut at ${clip}${mirror ? ', mirrored' : ''}: chin`);
    assert.equal(r.anchors.mouth[0], 0, `eyes ${eyes}, cut at ${clip}: mouth x`);
  }
});

test('her face\'s middle is the middle of her front: a mirrored face\'s mirror plane, held when one side is cut away or meshed finer, and a flat face\'s rows', () => {
  const patch = (keep: (x: number) => boolean, around = 72, shift = 0): P3[] => {
    const out: P3[] = [];
    for (let j = 0; j <= 48; j++) for (let i = 0; i < around; i++) {
      const phi = Math.PI * j / 48, th = 2 * Math.PI * i / around, x = 90 * Math.sin(phi) * Math.sin(th), y = 90 * Math.cos(phi), z = 90 * Math.sin(phi) * Math.cos(th);
      if (z > 72 && keep(x)) out.push({ x: x + shift, y, z });
    }
    return out;
  };
  assert.ok(Math.abs(faceMiddle(patch(() => true), 2)!) < 1e-9, 'whole');
  assert.ok(Math.abs(faceMiddle(patch(() => true, 72, 7), 2)! - 7) < 1e-9, 'moved 7 mm: its own middle');
  for (const clip of [46, 44, 40]) {
    const cut = patch(x => x < clip), lo = Math.min(...cut.map(p => p.x)), hi = Math.max(...cut.map(p => p.x));
    assert.ok(Math.abs((lo + hi) / 2) > 3, `cut at ${clip}: the extent's middle would mislead (${((lo + hi) / 2).toFixed(2)})`);
    assert.ok(Math.abs(faceMiddle(cut, 2)!) < 0.5, `cut at ${clip}: ${faceMiddle(cut, 2)!.toFixed(3)}`);
  }
  // One side meshed twice as finely: a plain median of x would lean to it; the slices do not.
  const dense = [...patch(x => x <= 0), ...patch(x => x > 0, 144)];
  assert.ok(Math.abs(faceMiddle(dense, 2)!) < 0.5, `denser on one side: ${faceMiddle(dense, 2)!.toFixed(3)}`);
  // A flat face (a mask's front plane) with its exported depths a little uneven (3 micrometres): the middle of each row.
  const flat: P3[] = [];
  for (let y = -40; y <= 40; y += 4) for (let x = -30; x <= 30; x += 3) flat.push({ x: x + 5, y, z: 80 + 0.003 * Math.sin(x * 7 + y * 3) });
  assert.ok(Math.abs(faceMiddle(flat, 2)! - 5) < 1e-9, 'flat: ' + faceMiddle(flat, 2));
  assert.equal(faceMiddle([], 2), null);
});

test('the chin rest and the hand over her mouth stay where they are without the piece (real ArmReach, 60 and 30 fps)', { timeout: 180_000 }, () => {
  const tube = openTube(110, 45, (x, y) => !(x < -20 && y > 20));
  for (const fps of [60, 30]) for (const pose of ['chin', 'mouth'] as const) {
    const run = (balls: Ball[]) => runReach(ballRig(balls, [30, 20, 45]), 'right', fps, 4.5, { target: t => (t <= 3 ? { pose, weight: 1, wave: 0 } : null) });
    const without = run(PATCH_IN_BALL), withIt = run([...PATCH_IN_BALL, tube]);
    let apart = 0;
    withIt.frames.forEach((f, i) => { apart = Math.max(apart, Math.hypot(...f.wrist.map((v, k) => v - without.frames[i].wrist[k]))); });
    assert.ok(apart < 1e-6, `${fps} fps, ${pose}: the wrist ${apart.toFixed(3)} mm from where it is without the piece`);
    assert.equal(withIt.frames.filter(f => f.crossing).length, 0, `${fps} fps, ${pose}: no frame through her head`);
  }
});
