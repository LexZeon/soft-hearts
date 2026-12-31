// Review test (task AKIMBO3, F10): body-contact.ts builds ONE set of hand rows from BOTH hands' finger places
// (`sides.flatMap(side => side.fingers.map(f => f.u))`). On a model whose two hands are not bit-identical (Gene and
// One are not; Mumi is), the mirrored places differ by ~1e-9, so `handRows`' `new Set` keeps both: each finger row
// carries 15 rays instead of 9, and every place has a near-twin. The isolated-hit easing then can never ease a hit
// under a finger place — its twin is at the same u and just as high — so the far the plan's F8 promise ("a strap under
// a finger ray does not lift the hand") fails: the index straightens to its −12° bound and the whole hand lifts 0.73
// palm lengths. With one hand's places (or exact mirrors) the same strap is eased and nothing moves. Expected to FAIL
// on the snapshot.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand, handRows, type HandFit } from '../src/initiative/side-surface';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5], KNUCKLE = 0.5;
const FINGERS = [-0.25, 0, 0.22, 0.43];
// What body-contact.ts passes on Gene/One: both hands, mirrored, not bit-identical (Mumi's are exact and dedupe).
const BOTH_HANDS = [...FINGERS, 0, ...FINGERS.filter(u => u !== 0).map(u => -u - 1e-9)];
const STRAP_ROW = KNUCKLE + 2 / 3, STRAP_U = FINGERS[0];

function side(r: (s: number, u: number) => number, places: readonly number[]): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3();
  const samples: SideSample[] = [];
  handRows([0, -1], PALM, FINGER, CURLS, { places }).rows.forEach((row, index) => {
    for (const u of row.across) {
      const p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, r(row.s, u));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: 0 });
    }
  });
  return { out, surface: r(0, 0), hits: samples.length, along, across, centre, samples };
}
const fit = (s: WaistSide): HandFit => fitHand(s, null, PALM, KNUCKLE, FINGERS, { a: 0, b: 0, c: 0, bends: [] }, new Vector3())!;
/** A one-palm strap under one ray of the index finger's middle row (a lone hit, not a ridge). */
const strap = (s: number, u: number) => 2 + (Math.abs(s - STRAP_ROW) < 1e-9 && Math.abs(u - STRAP_U) < 2e-4 ? 1 : 0);
const DEG = 180 / Math.PI;

for (const [label, places, rays] of [
  ['one hand (what the per-side rows should be)', FINGERS, 9],
  ['both hands, exact mirrors (Mumi)', [...FINGERS, 0, ...[...FINGERS].filter(u => u !== 0).map(u => -u)], 9],
  ['both hands, 1e-9 apart (Gene, One)', BOTH_HANDS, 9],
] as const) {
  test(`F10: a lone strap under the index place is eased with ${label}`, () => {
    const clean = fit(side(() => 2, places)), strapped = fit(side(strap, places));
    const bendChange = Math.max(...strapped.bends.map((bend, j) => Math.abs(bend - (clean.bends[j] ?? 0)))) * DEG;
    const row = handRows([0, -1], PALM, FINGER, CURLS, { places }).rows[5];
    assert.equal(row.across.length, rays, `${label}: a finger row has ${row.across.length} rays (${rays} expected)`);
    assert.ok(Math.abs(strapped.a - clean.a) < 0.1, `${label}: the strap lifts the palm by ${(strapped.a - clean.a).toFixed(3)} palm lengths`);
    assert.ok(bendChange < 10, `${label}: a finger changes by ${bendChange.toFixed(1)}°`);
  });
}
