// 叉腰 (DeepSeek AKIMBO4 F18): a lone hit (a strap end, a seam) is eased down by the greater of how far it stands above its neighbours
// across and along (src/initiative/lone-hit.ts). On a flat side the two are the same; on a side that curves (her waist widening into her
// hip) they differ by the curvature, and the greater took the hit below her own surface: a finger reading it curled after it, its tip
// 0.111 palm lengths into her. Now the drop is capped by how far the hit stands above her body there (its bracketing neighbours'
// height). The side here flares about 38° over the fingers, inside the 45°/63° sides akimbo-digits.test.ts already holds to.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand, handRows, type HandFit } from '../src/initiative/side-surface';
import { curlShares, type DigitShape } from '../src/initiative/digit-shape';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5], KNUCKLE = 0.5;

/** A side reaching out to r(s, u) under each ray (s along the hand from the palm's centre, u across it). */
function side(r: (s: number, u: number) => number): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3();
  const samples: SideSample[] = [];
  handRows([0, -1], PALM, FINGER, CURLS).rows.forEach((row, index) => {
    for (const u of row.across) {
      const p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, r(row.s, u));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: 0 });
    }
  });
  return { out, surface: r(0, 0), hits: samples.length, along, across, centre, samples };
}

/** A middle finger straight on from the knuckle in three joints, its turn shared out along them and curling on past the knuckle. */
function finger(): DigitShape {
  const joints = [0.5, 0.5 + FINGER / 3, 0.5 + 2 * FINGER / 3], shares = curlShares(3), axis = { s: 0, u: 1, n: 0 };
  const points = [joints[1], joints[2], 0.5 + FINGER].map((s, i) => ({ s, u: 0, n: 0, lever: -(s - 0.5), clear: [0.14, 0.13, 0.14][i] }));
  return { finger: 'middle', points, restAxis: new Vector3(0, 0, 1), rows: points.map(() => -1), root: { s: 0.5, u: 0, n: 0 }, axis,
    chain: joints.map((s, j) => ({ s, u: 0, n: 0, axis, share: shares[j], distal: j ? shares[j] / (1 - shares[0]) : 0, index: j })) };
}

/** Each point of the finger as the fit turned it: how far its bone is off her body `r`, its clear taken off (−: into her). */
function gaps(h: HandFit, digit: DigitShape, r: (s: number, u: number) => number): number[] {
  const lb = 1 / Math.sqrt(1 + h.b * h.b), ln = 1 / Math.sqrt(1 + h.b * h.b + h.c * h.c), turn = h.bends[0], t2 = h.distal?.[0] ?? 0;
  return digit.points.map((p, i) => {
    const q = new Vector3(p.s, p.u, p.n);
    for (let j = Math.min(i, digit.chain!.length - 1); j >= 0; j--) {
      const link = digit.chain![j], pivot = new Vector3(link.s, link.u, link.n), axis = new Vector3(link.axis.s, link.axis.u, link.axis.n);
      q.sub(pivot).applyAxisAngle(axis, turn * link.share + t2 * link.distal).add(pivot);
    }
    return h.a + h.b * q.x * lb + h.c * q.y + q.z * ln - p.clear - r(q.x * lb - q.z * h.b * ln, q.y - q.z * h.c * ln);
  });
}

test('a strap under a finger ray, on a side widening into her hip, does not pull the fingertip into her (AKIMBO4 F18)', () => {
  const body = (s: number, u: number) => 2 + 0.2 * s + 0.3 * s * s + 0.05 * u;
  const rows = handRows([0, -1], PALM, FINGER, CURLS).rows, last = rows.filter(row => row.part === 'finger').at(-1)!;
  // A 0.4 palm strap (a belt's edge, a thick seam) under the middle ray of the last finger row.
  const strapped = (s: number, u: number) => body(s, u) + (Math.abs(s - last.s) < 1e-9 && Math.abs(u) < 1e-9 ? 0.4 : 0);
  const digit = finger(), fit = (r: (s: number, u: number) => number) => {
    const h = fitHand(side(r), null, PALM, KNUCKLE, [digit], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
    assert.ok(h, 'a plane is fitted');
    return { ...h, bends: [...h.bends], distal: [...(h.distal ?? [])] };
  };
  const clean = fit(body), strap = fit(strapped), into = Math.min(...gaps(strap, digit, body));
  assert.ok(into > -0.02, `a fingertip is ${(-into).toFixed(3)} palm lengths into her under a 0.4 palm strap`);
  const more = (strap.bends[0] - clean.bends[0]) * 180 / Math.PI;
  assert.ok(Math.abs(more) < 3, `the strap turned the finger ${more.toFixed(1)}° from where it lies on her without it`);
});
