// Review test (task AKIMBO2), expected to FAIL on the snapshot: F6 made worse. A narrow strap/ribbon in front of one ray used to
// be ignored (the old waist measure kept the 75th percentile of the nine palm hits: one outlier of 3 among eight 2s still reads 2).
// side-surface now raises the whole plane and the fingers by a soft MAXIMUM over every wrist/palm/knuckle hit, so one ray on a
// narrow accessory lifts the palm by about the accessory's full height, and the fingers curl 33° to match the false plane.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand, handRows } from '../src/initiative/side-surface';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5], KNUCKLE = 0.5;
/** A straight side at out = 2, with a narrow strap adding `extra` in front of the samples in `outliers`. */
function side(outliers: readonly number[], extra = 1): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3();
  const samples: SideSample[] = [];
  handRows([0, -1], PALM, FINGER, CURLS).rows.forEach((row, index) => {
    for (const u of row.across) {
      const at = samples.length, p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, 2 + (outliers.includes(at) ? extra : 0));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: 0 });
    }
  });
  return { out, surface: 2, hits: samples.length, along, across, centre, samples };
}
const fit = (s: WaistSide) => fitHand(s, null, PALM, KNUCKLE, [-0.25, 0, 0.2, 0.36], { a: 0, b: 0, c: 0, bends: [] }, new Vector3())!;

test('one ray on a narrow accessory (a strap) does not lift the whole hand off her', () => {
  const clean = fit(side([])), strapped = fit(side([4])); // 4 = one palm row's middle ray
  const gap = (h: ReturnType<typeof fit>) => h.a - 2;
  assert.ok(gap(clean) < 0.4, `the clean palm is ${gap(clean).toFixed(2)} palm off her`);
  assert.ok(gap(strapped) < gap(clean) + 0.1, `one strap ray lifts the palm from ${gap(clean).toFixed(2)} to ${gap(strapped).toFixed(2)} palm lengths off her`);
});

test('one ray on a narrow accessory does not curl every finger by tens of degrees', () => {
  const clean = fit(side([])), strapped = fit(side([4]));
  const worst = Math.max(...strapped.bends.map((bend, j) => Math.abs(bend - (clean.bends[j] ?? 0)) * 180 / Math.PI));
  // With the proposed robust plane lift this is 6.3°; on the snapshot it is 33.3°. The finger rows' own lift is still a hard
  // maximum, so a strap under one finger row can remain (see the report).
  assert.ok(worst < 10, `one strap ray changes a finger's bend by ${worst.toFixed(1)}°`);
});
