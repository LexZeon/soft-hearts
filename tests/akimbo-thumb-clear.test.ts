// 叉腰 round 7 (docs/claude/2026-12-09-akimbo-round7.md): the rounded thumb read round her axis. Three things that kept it off her
// truthfully: the fan reaches the heights the thumb lies at across the hand (thumb-front.ts frontRays), a point clears her all round
// (thumb-wrap.ts frontShort reads her radius above and below it too), and its root turn is found by halving (clearingTurn), not by
// three linear steps that overshoot on a curve.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Matrix4, Vector3, type SkinnedMesh } from 'three';
import { frontNow, frontRays, type WaistFront } from '../src/initiative/thumb-front';
import { clearingTurn, frontShort } from '../src/initiative/thumb-wrap';
import { softClamp, solveTurn } from '../src/initiative/fit-math';
import type { Plane } from '../src/initiative/digit-rest';
import { THUMB_OPEN, thumbOpening, thumbOpenings } from '../src/initiative/digit-shape';
import { ON_BODY, type HandRig } from '../src/initiative/hand-rig';

test('the fan spans the thumb points across the hand, not only along it', () => {
  // The hand's line leans back as much as it falls (along [1, −1]): a point 0.5 across it lies 0.5·√½ above or below its row.
  const along: [number, number] = [1, -1], half = Math.SQRT1_2;
  const plain = frontRays([{ s: 0 }], along, 1), wide = frontRays([{ s: 0, u: 0.5 }], along, 1);
  assert.ok(Math.abs(Math.max(...wide.heights) - Math.max(...plain.heights) - 0.5 * half) < 1e-9);
  assert.ok(Math.abs(Math.min(...plain.heights) - Math.min(...wide.heights) - 0.5 * half) < 1e-9);
  // Either way across reads the same span.
  assert.deepEqual(frontRays([{ s: 0, u: -0.5 }], along, 1), wide);
});

/** A front round her axis (+y) whose radius is 1 below height 0 and 1.25 above it: a coat's rim at her hip. */
function rimPlane(): Plane {
  const heights = Array.from({ length: 21 }, (_, k) => -1 + k * 0.1), angles = [0, 30, 60, 90].map(d => d * Math.PI / 180);
  const hits = angles.flatMap((angle, a) => heights.map((h, k) => {
    const r = h > 0.001 ? 1.25 : 1;
    return { a, h: k, p: new Vector3(r * Math.cos(angle), h, r * Math.sin(angle)), pl: null, w: 0 };
  }));
  const front: WaistFront = { axis: new Vector3(), fwd: new Vector3(0, 0, 1), out: new Vector3(1, 0, 0), angles, heights, hits };
  return { front: frontNow(front, null), palm: 1 } as unknown as Plane;
}

test('a thumb point clears her all round: just under a rim it reads the rim above it', () => {
  const clear = 0.17, plane = rimPlane();
  // Straight in at its own height her radius is 1, so 1.17 out would be clear there; the rim 0.06 above it stands 1.25 out, within
  // its clearance above it: it is 0.08 short of the rim.
  const under = frontShort(plane, new Vector3(1.17, -0.06, 0), clear)!;
  assert.ok(Math.abs(under.short - 0.08) < 1e-9, `under the rim: ${under.short.toFixed(3)} short of clearing it`);
  // Far below the rim (more than its clearance) only her radius there counts.
  const below = frontShort(plane, new Vector3(1.17, -0.5, 0), clear)!;
  assert.ok(Math.abs(below.short) < 1e-9, `${below.short}`);
  // Above the rim it clears the rim's radius.
  assert.ok(Math.abs(frontShort(plane, new Vector3(1.42, 0.5, 0), clear)!.short) < 1e-9);
});

test('the thumb\'s root turn is the least that clears every point, where three linear steps overshoot', () => {
  // A point coming off her far from linearly (as Gene's rounded tip did: its rate 0.3 to 0.7 palm lengths a radian): clear past 0.2.
  const short = (t: number) => (0.2 - t) * (1 + 3 * Math.abs(t - 0.2));
  const at = (_i: number, t: number) => ({ short: short(t), rate: 1 + 6 * Math.abs(t - 0.2) });
  const t = clearingTurn(1, () => true, at, -1, 1);
  assert.ok(Math.abs(t - softClamp(0.2, -1, 1)) < 1e-6, `least clearing turn ${t.toFixed(4)} (0.2, eased by its soft bounds)`);
  // What solveTurn's linear steps leave on a curve like this: a point well into her.
  const linear = solveTurn(1, () => true, (_i, x) => ({ short: short(x), rate: 0.3 }), () => 0.05, -1, 1, 0.05);
  assert.ok(Math.abs(linear - 0.2) > 0.05 || short(linear) > 0.02, `solveTurn here: ${linear.toFixed(3)}`);
  // Bounded softly: a point no turn clears takes the high end; one every turn clears, the low end.
  assert.ok(clearingTurn(1, () => true, () => ({ short: 1 }), -1, 1) > 0.9);
  assert.ok(clearingTurn(1, () => true, () => ({ short: -1 }), -1, 1) < -0.9);
  // Points it does not ask with never hold it.
  assert.ok(clearingTurn(2, i => i === 0, (i, x) => ({ short: i ? 1 : -x - 0.5 }), -1, 1) < -0.4);
});

test('the thumb opens at its root only as far as round six had it, the rest at its next joint (Gene\'s sleeves)', () => {
  // A wrist and a thumb of three joints lying close along the hand (as Gene's does, 20° from its fingers), palm facing +z.
  const at = [new Vector3(0, 0, 0), new Vector3(0.05, -0.3, 0), new Vector3(0.08, -0.6, 0), new Vector3(0.1, -0.9, 0)];
  const bones = at.map(() => new Bone()), inverses = at.map(p => new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const mesh = { skeleton: { bones, boneInverses: inverses } } as unknown as SkinnedMesh;
  const joints = [1, 2, 3].map((b, index) => ({ finger: 'thumb', index, bone: bones[b], spread: new Vector3(0, 0, 1), curl: new Vector3(1, 0, 0) }));
  const rig = { side: 'left', wrist: bones[0], restHand: new Vector3(0, -1, 0), restPalm: new Vector3(0, 0, 1), joints } as unknown as HandRig;
  const [root, next] = thumbOpenings(mesh, rig, 1, 0.5, ON_BODY, () => null), all = thumbOpening(mesh, rig, 1, 0.5, ON_BODY, () => null);
  assert.ok(Math.abs(all) > THUMB_OPEN.root.max, `opened ${all.toFixed(1)}°`);
  assert.ok(Math.abs(root + next - all) < 1e-9 && Math.sign(root) === Math.sign(next), `${root.toFixed(1)} + ${next.toFixed(1)}`);
  assert.ok(Math.abs(root) <= THUMB_OPEN.root.max + 1e-9 && Math.abs(next) > 1, `at its root ${root.toFixed(1)}°, past it ${next.toFixed(1)}°`);
  // A thumb with no joint 1 opens wholly at its root.
  const short = { ...rig, joints: joints.filter(j => j.index !== 1) } as unknown as HandRig;
  const [r2, n2] = thumbOpenings(mesh, short, 1, 0.5, ON_BODY, () => null);
  assert.equal(n2, 0); assert.ok(Math.abs(r2) > 0);
});
