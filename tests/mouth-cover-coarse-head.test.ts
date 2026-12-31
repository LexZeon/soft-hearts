// Codex T-1278 / T-1282 / T-1283 / T-1301 / T-1302 (docs/claude/2026-12-15-arm-finger-root-mouth-cover.md): a hand over the mouth on a coarse
// head. The mouth was the frontmost head vertex in a thin band; an empty band (no vertex there on a coarse mesh) fell back to the chin's depth,
// the bottom of a round head, so the hand aimed at a point inside it and a finger went 12.2 mm into a big coarse head at 60 fps (16.8 mm at
// 30 fps). The cheek fell back to the head's centre the same way. Now the face is the head's own skin (its large pieces; a small accessory is
// not face), an empty band reads the skin's rows above and below it, else the head's size (src/unbound/head-face-anchor.ts). Measured against
// the analytic sphere (conservative) and the mesh's own triangles, through the real showcase path, at 60 and 30 fps. Neutral synthetic rigs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { mouthRig, runMouthCover, worst, RIG_A, RIG_B, RIG_C, type MouthRig } from './helpers/mouth-cover-rig';
import { measureHead } from '../src/unbound/arm-reach-head';
import { measureArmHead } from '../src/unbound/measured-arm-head';
import { ArmReach } from '../src/unbound/arm-reach';
import { UNITS_PER_M } from '../src/unbound/figure';
import { ellipsoidFront, headEllipsoid, rowDepth } from '../src/unbound/head-face-anchor';
import { headSkin } from '../src/unbound/head-skin';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { MMD_UNIT_M } from '../shared/unbound/world';

const ACCESSORY_B = { half: 7.9, ahead: 0.8 * 120 + 32 }; // T-1283: four corners bound to the head, centred in front of the mouth

/** Every frame's fingers stay outside the head: the analytic sphere and the mesh's own surface; the hand really performs and comes close. */
function outside(name: string, rig: MouthRig, fps: number, where: 'mouth' | 'cheek' = 'mouth') {
  const run = runMouthCover(rig, fps, where), w = worst(run);
  assert.ok(run.able && run.peak > 0 && run.wrote, `${name}: the right hand performs`);
  assert.ok(w.sphere.sphere < rig.R, `${name}: the hand comes to her face`);
  assert.ok(w.sphere.sphere >= 0, `${name} @${fps}: F${w.sphere.f} finger ${w.sphere.finger} segment ${w.sphere.segment} ${w.sphere.sphere.toFixed(2)} mm (${(w.sphere.sphere / rig.R).toFixed(3)} R) into the head's sphere`);
  assert.ok(w.solid.solid >= 0, `${name} @${fps}: F${w.solid.f} ${w.solid.solid.toFixed(2)} mm into the mesh's own surface`);
  return w.sphere.sphere / rig.R;
}

test('T-1278: a big coarse head with no vertex in the mouth band keeps the fingers out of it (60 and 30 fps)', () => {
  for (const fps of [60, 30]) {
    const coarse = outside('B coarse', RIG_B, fps), dense = outside('B dense', { ...RIG_B, dense: true }, fps);
    assert.ok(Math.abs(coarse - dense) < 0.05, `@${fps}: coarse ${coarse.toFixed(3)} R reads like dense ${dense.toFixed(3)} R`);
    outside('A coarse', RIG_A, fps);
  }
});

test('T-1278: other shapes and namings hold too (small head long fingers, English finger names, vertices only, no face near the mouth)', () => {
  outside('C coarse', RIG_C, 60);
  outside('B coarse, English fingers', { ...RIG_B, english: true }, 30);
  outside('B coarse, vertices only', { ...RIG_B, pointsOnly: true }, 60);
  outside('B coarse, no face vertex within 30 mm of the mouth', { ...RIG_B, hollowMouth: 30 }, 30);
});

test('the cheek: a head with no vertex at the cheek\'s height no longer puts the palm inside it', () => {
  for (const fps of [60, 30]) { outside('B 16×10 cheek', { ...RIG_B, grid: [16, 10] }, fps, 'cheek'); outside('A 16×10 cheek', { ...RIG_A, grid: [16, 10] }, fps, 'cheek'); }
});

test('T-1283: an accessory bound to the head in front of the mouth is not taken as the face (in the band or as rows beside it)', () => {
  const mouthOf = (rig: MouthRig) => { const { mesh, bone } = mouthRig(rig); return measureHead(mesh, bone.head)!.mouth; };
  for (const [rig, accessory] of [[{ ...RIG_A, dense: true }, { half: 3, ahead: 0.8 * 90 + 32 }], [RIG_B, ACCESSORY_B]] as const) {
    // Its four points shift the head's 2–98 % extents a little (so the band's height moves about a millimetre), but the mouth stays on the skin.
    const plain = mouthOf(rig), dressed = mouthOf({ ...rig, accessory }), forwardMm = (dressed.z - plain.z) * MMD_UNIT_M * 1000;
    assert.ok(Math.abs(forwardMm) < 0.02 * rig.R, `the mouth stays where the skin is (${forwardMm.toFixed(1)} mm forward; the accessory is ${(accessory.ahead - plain.z * MMD_UNIT_M * 1000).toFixed(0)} mm ahead)`);
  }
  // The VRM path (measured-arm-head.ts: the head's vertices gathered from the model's own meshes) keeps each part's triangles, so the same holds.
  const viaParts = (rig: MouthRig) => { const { mesh, bone } = mouthRig(rig); return measureArmHead(mesh, bone.head, { meshes: [mesh], bone: () => bone.head })!.mouth; };
  const plainA = viaParts({ ...RIG_A, dense: true }), dressedA = viaParts({ ...RIG_A, dense: true, accessory: { half: 3, ahead: 0.8 * 90 + 32 } });
  assert.ok(Math.abs(dressedA.z - plainA.z) * MMD_UNIT_M * 1000 < 0.02 * RIG_A.R, 'the measured (VRM) path keeps the mouth on the skin too');
  outside('B coarse with the accessory', { ...RIG_B, accessory: ACCESSORY_B }, 60);
  // Without triangles nothing tells the accessory from skin (docs: what cannot be done): it is read as face, on the safe side (outward).
  outside('B coarse, vertices only, with the accessory', { ...RIG_B, pointsOnly: true, accessory: ACCESSORY_B }, 60);
});

test('a dense mesh keeps its face points: Gene\'s mouth, chin and cheeks as the code before this fix measured them', async () => {
  // Read with the code before this change (c174649f0's arm-reach-head.ts) on the bundled Gene: her band has skin, so nothing moves.
  const before = { mouth: [0, -0.185347, 1.187098], chin: [0, -0.668957, 0.883722], left: [0.799545, 0.000912, 0.529056], right: [-0.799544, 0.000912, 0.529056] };
  const gene = await loadPublicGeneForTargets();
  try {
    const shape = measureHead(gene.mesh, gene.mesh.skeleton.bones.find(b => b.name === '頭')!)!; // ui-zh-ok: MMD bone name
    const now = { mouth: shape.mouth, chin: shape.chin, left: shape.cheek.left, right: shape.cheek.right };
    for (const [key, at] of Object.entries(before)) assert.ok(now[key as keyof typeof now].distanceTo(new Vector3(...at)) < 2e-6, `${key}`);
    assert.equal(shape.surface.points.length, 23955);
  } finally { gene.close(); }
});

test('T-1301: a hand with no tip bones is measured at each finger\'s last joint (not only two knuckles)', () => {
  const { mesh, bone } = mouthRig(RIG_B), reach = new ArmReach(mesh);
  reach.set({ left: null, right: { pose: 'mouth', wave: 0, weight: 1 } });
  for (let i = 0; i < 30; i++) reach.advance(1 / 60);
  mesh.updateMatrixWorld(true);
  const before = reach.clearance();
  assert.ok(before !== null && before > 0.02, 'the resting fingers are far from her face');
  // The little finger's last joint 1 cm inside the front of the head (the knuckles the old list measured stay where they are).
  // The body is not moved (no figure): the bind pose is the world, the head's sphere centred at (0, 1520, 20) mm.
  const inside = new Vector3(0, 1520 - 50, 20 + RIG_B.R - 10).multiplyScalar(UNITS_PER_M / 1000);
  const last = bone['finger-1小2'];
  last.position.copy(last.parent!.worldToLocal(inside));
  mesh.updateMatrixWorld(true);
  const after = reach.clearance();
  assert.ok(after !== null && after < 0, `the last joint inside her reads inside (${after})`);
});

test('head-face-anchor: skin pieces, rows above and below, the ellipsoid', () => {
  const pts = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }, { x: 0, y: 5, z: 1 }, { x: 50, y: 50, z: 50 }, { x: 51, y: 50, z: 50 }, { x: 50, y: 51, z: 50 }];
  const skinMask = (triangles: number[] | null) => headSkin({ points: pts, triangles, headHeight: 20, center: { x: 0, y: 5, z: 0 } }).skin;
  assert.deepEqual(skinMask([0, 1, 2, 3, 4, 5]), [true, true, true, false, false, false], 'a piece under a quarter of the head across is not skin');
  assert.deepEqual(skinMask(null), pts.map(() => true), 'no triangles: all count');
  const rows = [{ x: 0, y: 10, z: 8 }, { x: 1, y: 10, z: 9 }, { x: 0, y: -10, z: 5 }, { x: 0, y: 30, z: 20 }];
  assert.equal(rowDepth(rows, 0, 0, 15, 5, 1), 7, 'halfway between the frontmost of each row');
  assert.equal(rowDepth(rows, 0, 5, 6, 5, 1), 9, 'one row alone');
  assert.equal(rowDepth(rows, 0, 50, 5, 5, 1), null, 'no row near');
  const e = headEllipsoid(Array.from({ length: 101 }, (_, i) => ({ x: Math.cos(i) * 10, y: Math.sin(i) * 20, z: Math.cos(i * 1.7) * 10 })));
  assert.ok(ellipsoidFront(e, e.center.x, e.center.y) > e.center.z, 'the front is ahead of the centre');
});
