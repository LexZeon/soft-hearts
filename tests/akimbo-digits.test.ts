// 叉腰 round three (DeepSeek AKIMBO2; docs/claude/2026-12-08-akimbo-plan.md F7–F10): the thumb rests on her like the fingers
// (src/initiative/digit-shape.ts, side-surface.ts), a lone hit standing out of its neighbours (a strap, a buckle) does not lift the hand
// while a wide thing under it (a belt, her side's crest) still does, a side flaring out under the fingers leaves the palm no higher than
// before, and the contact only writes bones above her waist (what WalkMask's lower body mask relies on).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type Bone } from 'three';
import { fitHand, handRows, SIDE_SURFACE, type HandFit } from '../src/initiative/side-surface';
import type { DigitShape } from '../src/initiative/digit-shape';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';
import { bodyContactFor } from '../shared/actions';
import { runReview } from './helpers/akimbo-review-harness';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5], KNUCKLE = 0.5 * PALM;
const FINGERS = [-0.25, 0, 0.2, 0.36]; // index … little, across the hand
/** A thumb as Gene's is (digit-shape.ts on her rig, palm lengths): from the heel of the palm forward and across, bent toward her. */
const thumb = (): DigitShape => ({ finger: 'thumb', restAxis: new Vector3(1, 0, 0), rows: [],
  root: { s: -0.3, u: -0.3, n: -0.05 }, axis: { s: -0.32 / Math.hypot(0.32, 0.95), u: -0.95 / Math.hypot(0.32, 0.95), n: 0 }, points: [
  { s: 0.01, u: -0.47, n: -0.17, lever: 0.37, clear: 0.14 }, { s: 0.33, u: -0.58, n: -0.27, lever: 0.71, clear: 0.14 },
  { s: 0.62, u: -0.61, n: -0.43, lever: 0.99, clear: 0.1 }] });

/** A side reaching out to r(s, u) under each ray, the thumb's rows read at its own points (as body-contact.ts lays them out). */
function side(r: (s: number, u: number) => number, digit: DigitShape | null = null): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3();
  const samples: SideSample[] = [];
  const hand = handRows([0, -1], PALM, FINGER, CURLS, { thumb: digit?.points ?? [] });
  if (digit) digit.rows = digit.points.map((_, i) => hand.rows.length - digit.points.length + i);
  hand.rows.forEach((row, index) => {
    for (const u of row.across) {
      const p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, r(row.s, u));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: 0 });
    }
  });
  return { out, surface: r(0, 0), hits: samples.length, along, across, centre, samples };
}
const fit = (s: WaistSide, digits: readonly (number | DigitShape)[] = FINGERS): HandFit => {
  const result = fitHand(s, null, PALM, KNUCKLE, digits, { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
  assert.ok(result, 'a plane is fitted');
  return { ...result, bends: [...result.bends] };
};
/** How far each of a digit's points is off her (its bone's clear taken off; −: into her), at the fit's turn (side-surface.ts' frame). */
function digitGaps(h: HandFit, digit: DigitShape, turn: number, r: (s: number, u: number) => number): number[] {
  const lb = 1 / Math.sqrt(1 + h.b * h.b), ln = 1 / Math.sqrt(1 + h.b * h.b + h.c * h.c);
  const root = new Vector3(digit.root.s, digit.root.u, digit.root.n), axis = new Vector3(digit.axis.s, digit.axis.u, digit.axis.n);
  return digit.points.map(p => {
    const q = new Vector3(p.s, p.u, p.n).sub(root).applyAxisAngle(axis, turn).add(root); // (s, u, n) is right-handed, as the hand's frame
    return h.a + h.b * q.x * lb + h.c * q.y + q.z * ln - p.clear - r(q.x * lb - q.z * h.b * ln, q.y - q.z * h.c * ln);
  });
}

test('the thumb rests on her: turned off a side that rises under it, in toward one that falls away, never into her', () => {
  const cases: [string, (s: number, u: number) => number][] = [
    ['straight', () => 2],
    ['rising under the thumb', (_s, u) => 2 + 0.6 * Math.max(0, -u - 0.4)],
    ['falling away under the thumb', (_s, u) => 2 - 0.8 * Math.max(0, -u - 0.3)],
    // Only past the palm's own rays (±0.35): the thumb's rows are what see it.
    ['a bulge only where the thumb is', (_s, u) => 2 + (u < -0.45 ? 0.25 : 0)],
    // Round 4: her side rolled across the hand (the hand rolls with it), so the thumb's points off the hand's plane sit across her side
    // from where they are on it (digit-rest.ts: u − n·c).
    ['rolled across, rising toward the thumb', (_s, u) => 2 - 0.5 * u],
    ['rolled across, falling toward the thumb', (_s, u) => 2 + 0.5 * u],
  ];
  const turns: number[] = [];
  for (const [label, r] of cases) {
    const digit = thumb(), h = fit(side(r, digit), [...FINGERS, digit]), turn = h.bends[FINGERS.length];
    const gaps = digitGaps(h, digit, turn, r);
    // Within a hundredth of a palm: between the thumb's rays (0.12 apart) her surface is read linearly, and the bulge is a step.
    assert.ok(Math.min(...gaps) > -0.01, `${label}: a thumb point is ${(-Math.min(...gaps)).toFixed(3)} into her`);
    assert.ok(Math.min(...gaps) < 0.12, `${label}: the thumb rests on her (closest point ${Math.min(...gaps).toFixed(3)} off)`);
    assert.ok(turn >= SIDE_SURFACE.thumb[0] && turn <= SIDE_SURFACE.thumb[1], `${label}: turn ${(turn * 180 / Math.PI).toFixed(1)}° within its bounds`);
    turns.push(turn);
  }
  assert.ok(turns[1] > turns[0] && turns[0] > turns[2], `turned off where she rises, in where she falls away (${turns.map(t => (t * 180 / Math.PI).toFixed(1)).join(', ')}°)`);
});

test('a strap under one finger ray (not only the palm\'s) does not lift the hand or bend the fingers', () => {
  const clean = fit(side(() => 2));
  // Finger rows start after the wrist (3), palm (9) and knuckle (3) rays; the middle ray of each finger row.
  for (const at of [16, 19, 22]) {
    const strapped = fit(side((s, u) => 2 + (Math.abs(s - side(() => 2).samples[at].s) < 1e-9 && Math.abs(u) < 1e-9 ? 1 : 0)));
    assert.ok(strapped.a - clean.a < 0.1, `ray ${at}: the palm comes up ${(strapped.a - clean.a).toFixed(3)} palm lengths`);
    const worst = Math.max(...strapped.bends.map((bend, j) => Math.abs(bend - clean.bends[j]) * 180 / Math.PI));
    assert.ok(worst < 10, `ray ${at}: a finger bends ${worst.toFixed(1)}° more`);
  }
});

test('what is wide stays: a belt across the hand and her side\'s crest along it still carry the hand', () => {
  const clean = fit(side(() => 2));
  const belt = fit(side(s => 2 + (s >= -0.01 && s <= 0.26 ? 0.3 : 0)));
  assert.ok(belt.a - clean.a > 0.2, `a belt under the palm raises it ${(belt.a - clean.a).toFixed(3)}`);
  const crest = fit(side((_s, u) => 2 + (Math.abs(u) < 1e-9 ? 0.2 : 0)));
  assert.ok(crest.a - clean.a > 0.15, `a crest down her side under the hand raises it ${(crest.a - clean.a).toFixed(3)}`);
});

test('a hit rising out of its neighbours eases out smoothly: no step in the hand as a strap grows', () => {
  let last: HandFit | null = null, worst = 0;
  for (let h = 0; h <= 0.4 + 1e-9; h += 0.002) {
    const now = fit(side((s, u) => 2 + (Math.abs(s) < 1e-9 && Math.abs(u) < 1e-9 ? h : 0)));
    if (last) worst = Math.max(worst, Math.abs(now.a - last.a), Math.abs(now.b - last.b));
    last = now;
  }
  assert.ok(worst < 0.01, `the largest step of the palm or its lean as a strap grows by 0.002: ${worst.toFixed(4)}`);
});

test('a side flaring out under the fingers: the palm no higher than before (rigid palm, fingers straighten ≤ 12°) and never into her', () => {
  const gap = (h: HandFit, j: number, s: number, r: (s: number, u: number) => number) =>
    h.a + h.b * s + h.c * FINGERS[j] - (s - KNUCKLE) * Math.sin(h.bends[j]) - r(s, FINGERS[j]);
  // Palm lengths of the palm's centre off her at the knuckles: what the round-two fit gave (DeepSeek AKIMBO2 extreme-side.log).
  const cases: [string, (s: number, u: number) => number, number][] = [
    ['45°', s => 2 + 1.0 * Math.max(0, s - KNUCKLE), 0.6],
    ['63°', s => 2 + 2.0 * Math.max(0, s - KNUCKLE), 0.88],
    ['79°', s => 2 + 5.0 * Math.max(0, s - KNUCKLE), 3.32],
    ['thin waist, wide hip', s => 0.3 + 3 * Math.max(0, s - KNUCKLE), 1.43],
  ];
  for (const [label, r, most] of cases) {
    const h = fit(side(r));
    assert.ok(h.a - r(KNUCKLE, 0) <= most, `${label}: the palm ${(h.a - r(KNUCKLE, 0)).toFixed(2)} palm lengths off her`);
    for (let j = 0; j < FINGERS.length; j++) for (const at of [1 / 3, 2 / 3, 1]) {
      const d = gap(h, j, KNUCKLE + FINGER * at, r);
      assert.ok(d > 0, `${label}: finger ${j} at ${at.toFixed(2)} is ${(-d).toFixed(3)} into her`);
    }
  }
});

test('叉腰 on Gene: every digit has its own shape and axis, and the contact writes only bones above her waist', async () => {
  const r = await runReview('gene', 30, { contact: false, afterS: 0 });
  const layer = r.clips.contact, contact = bodyContactFor('hands-on-hips')!;
  layer.prepare([contact]);
  const fitted = (layer as unknown as { fits: Map<unknown, { sides: { digits: DigitShape[] }[] } | string> }).fits.get(contact);
  assert.ok(fitted && typeof fitted !== 'string', 'measured');
  for (const s of fitted.sides) {
    assert.deepEqual(s.digits.map(d => d.finger), ['thumb', 'index', 'middle', 'ring', 'little']);
    for (const d of s.digits) {
      const tip = d.points[d.points.length - 1];
      assert.ok(Math.abs(d.restAxis.length() - 1) < 1e-9, `${d.finger}: a unit axis`);
      if (d.finger === 'thumb') assert.ok(tip.lever > 0 && d.rows.every(row => row >= 0), 'the thumb turns off her, read on its own rows');
      else assert.ok(tip.lever < 0 && d.rows.every(row => row < 0), `${d.finger}: its curl brings it toward her, read between the finger rows`);
    }
  }
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const waist = r.mesh.skeleton.bones.find(b => b.name === '上半身')!;
  const written = new Set<Bone>();
  layer.frame({ contact, frame: 70, weight: 1 }, bone => written.add(bone));
  assert.ok(written.size > 10, `wrote ${written.size} bones`);
  const above = (bone: Bone) => { for (let p = bone.parent; p; p = p.parent) if (p === waist) return true; return false; };
  // WalkMask puts her lower body back before afterBody; a contact writing her hips or legs would get past it (AKIMBO2 §7).
  assert.deepEqual([...written].filter(bone => !above(bone)).map(bone => bone.name), [], 'every bone written hangs under 上半身');
  r.close();
});
