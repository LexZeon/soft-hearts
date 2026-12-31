// 叉腰 round four (docs/claude/2026-12-08-akimbo-plan.md, "手形"): a finger lying round her waist curls along its length (its turn shared
// out among its joints, src/initiative/digit-shape.ts chain), not as a hinge at the knuckle; and a hit with no neighbour one way (a row
// the rays only half found, as round her back) no longer turns the whole fit into NaN.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { fitHand, handRows, type HandFit } from '../src/initiative/side-surface';
import { curlShares, CURL_SHARES, thumbAxis, type DigitShape } from '../src/initiative/digit-shape';
import type { SideSample, WaistSide } from '../src/initiative/waist-measure';

const PALM = 1, FINGER = 1, CURLS = [4, 7, 5], KNUCKLE = 0.5;
/** A side reaching out to r(s, u) under each ray (s along the hand from the palm's centre, u across it); `keep` drops hits. */
function side(r: (s: number, u: number) => number, keep: (row: number, u: number) => boolean = () => true): WaistSide {
  const out = new Vector3(1, 0, 0), along = new Vector3(0, -1, 0), across = new Vector3().crossVectors(out, along), centre = new Vector3();
  const samples: SideSample[] = [];
  handRows([0, -1], PALM, FINGER, CURLS).rows.forEach((row, index) => {
    for (const u of row.across) {
      if (!keep(index, u)) continue;
      const p = centre.clone().addScaledVector(along, row.s).addScaledVector(across, u).addScaledVector(out, r(row.s, u));
      samples.push({ s: row.s, u, clear: row.clear, row: index, part: row.part, p, pl: p.clone(), w: 0 });
    }
  });
  return { out, surface: r(0, 0), hits: samples.length, along, across, centre, samples };
}

/**
 * A middle finger lying straight on from the knuckle (s 0.5) in three segments of a third of its length, curling about the hand's
 * across axis (+u: a turn of +θ brings it in toward her, −n); with `shared` its turn is shared among its joints, else all at the knuckle.
 */
function finger(shared: boolean, distal = false): DigitShape {
  const joints = [0.5, 0.5 + FINGER / 3, 0.5 + 2 * FINGER / 3], shares = curlShares(3), axis = { s: 0, u: 1, n: 0 };
  const points = [joints[1], joints[2], 0.5 + FINGER].map((s, i) => ({ s, u: 0, n: 0, lever: -(s - 0.5), clear: [0.14, 0.13, 0.14][i] }));
  return { finger: 'middle', points, restAxis: new Vector3(0, 0, 1), rows: points.map(() => -1), root: { s: 0.5, u: 0, n: 0 }, axis,
    chain: shared ? joints.map((s, j) => ({ s, u: 0, n: 0, axis, share: shares[j], distal: distal && j ? shares[j] / (1 - shares[0]) : 0, index: j })) : undefined };
}
/** Each point of the finger as the fit turned it: how far its bone is off her surface, its clear taken off (−: into her). */
function gaps(h: HandFit, digit: DigitShape, turn: number, r: (s: number, u: number) => number, t2 = 0): number[] {
  const lb = 1 / Math.sqrt(1 + h.b * h.b), ln = 1 / Math.sqrt(1 + h.b * h.b + h.c * h.c);
  return digit.points.map((p, i) => {
    const q = new Vector3(p.s, p.u, p.n);
    const links = digit.chain ?? [{ ...digit.root, axis: digit.axis, share: 1, distal: 0, index: 0 }];
    for (let j = Math.min(i, links.length - 1); j >= 0; j--) {
      const pivot = new Vector3(links[j].s, links[j].u, links[j].n), axis = new Vector3(links[j].axis.s, links[j].axis.u, links[j].axis.n);
      q.sub(pivot).applyAxisAngle(axis, turn * links[j].share + t2 * links[j].distal).add(pivot);
    }
    return h.a + h.b * q.x * lb + h.c * q.y + q.z * ln - p.clear - r(q.x * lb - q.z * h.b * ln, q.y);
  });
}

test('the curl shares: knuckle first, summing to one, a two-joint finger rescaled', () => {
  assert.equal(CURL_SHARES.length, 3);
  for (const count of [1, 2, 3, 4]) {
    const shares = curlShares(count);
    assert.ok(Math.abs(shares.reduce((x, y) => x + y, 0) - 1) < 1e-12, `${count} joints: the shares sum to 1`);
    assert.ok(shares.every((x, i) => i === 0 || x <= shares[i - 1]), `${count} joints: the knuckle takes the most`);
  }
});

test('a finger round her waist curls along its length: every joint close to her, none into her (a hinge leaves the middle in the air)', () => {
  // Her waist falling away round her back past the knuckle (a circle of radius 1.6 palm lengths seen from the side).
  const R = 1.6, r = (s: number) => s <= 0.5 ? 0 : Math.sqrt(Math.max(0, R * R - (s - 0.5) ** 2)) - R;
  const worst = (shared: boolean) => {
    const digit = finger(shared), h = fitHand(side(r), null, PALM, KNUCKLE, [digit], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
    assert.ok(h, 'a plane is fitted');
    const g = gaps(h, digit, h.bends[0], r);
    return { into: Math.min(...g), air: Math.max(...g), turn: h.bends[0] * 180 / Math.PI };
  };
  const curled = worst(true), hinged = worst(false);
  assert.ok(curled.turn > 5, `it curls in round her (${curled.turn.toFixed(1)}°)`);
  assert.ok(curled.into > -0.03, `a joint is ${(-curled.into).toFixed(3)} palm lengths into her`);
  assert.ok(curled.air < 0.08, `a joint hovers ${curled.air.toFixed(3)} palm lengths off her`);
  assert.ok(curled.air < hinged.air - 0.01, `curled along its length the farthest joint is ${curled.air.toFixed(3)} off her, hinged ${hinged.air.toFixed(3)}`);
});

test('a hit with no neighbour one way (a row the rays only half found) leaves the fit finite, the hand still on her', () => {
  // Her back: the second finger row found only one hit (the others went past her); every other row whole.
  const flat = (_s: number, u: number) => 0.02 * u;
  const clean = fitHand(side(flat), null, PALM, KNUCKLE, [-0.25, 0, 0.2, 0.36], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
  const rows = handRows([0, -1], PALM, FINGER, CURLS).rows, second = rows.findIndex((row, i) => row.part === 'finger' && rows.slice(0, i).some(x => x.part === 'finger'));
  assert.ok(second > 0, 'a second finger row');
  const half = fitHand(side(flat, (row, u) => row !== second || u === 0), null, PALM, KNUCKLE, [-0.25, 0, 0.2, 0.36], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
  assert.ok(clean && half, 'both fitted');
  assert.ok([half.a, half.b, half.c, ...half.bends].every(Number.isFinite), `finite: ${JSON.stringify(half)}`);
  assert.ok(Math.abs(half.a - clean.a) < 0.05, `the palm where it was (${half.a.toFixed(3)} vs ${clean.a.toFixed(3)})`);
  // The lone hit standing well above the rows before and after it (no neighbour across, so it is never eased: its "above" across is −∞,
  // never ∞ × the ease).
  const bump = fitHand(side((s, u) => flat(s, u) + (Math.abs(s - rows[second].s) < 1e-9 ? 0.3 : 0), (row, u) => row !== second || u === 0), null, PALM,
    KNUCKLE, [-0.25, 0, 0.2, 0.36], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
  assert.ok(bump && [bump.a, bump.b, bump.c, ...bump.bends].every(Number.isFinite), `finite with the lone hit raised: ${JSON.stringify(bump)}`);
});

test('a thumb posed pointing straight off the palm still turns (AKIMBO3 F15): about its own curl, or the hand\'s across axis; never left out', () => {
  // Root → tip across the hand: the axis that carries the tip straight off her (r × n̂).
  const across = thumbAxis({ s: 0, u: 0 }, { s: 0, u: -1 }, { s: 0, u: 0, n: 1 }, 1);
  assert.ok(Math.abs(across.s + 1) < 1e-12 && Math.abs(across.u) < 1e-12 && across.n === 0, `r × n̂: ${JSON.stringify(across)}`);
  // Root → tip about nothing across the hand: its own curl at the root (unit), as the fingers turn.
  const own = thumbAxis({ s: 0.2, u: -0.3 }, { s: 0.2, u: -0.3 + 1e-6 }, { s: 0, u: 0.6, n: 0.8 }, 1);
  assert.ok(Math.abs(own.u - 0.6) < 1e-12 && Math.abs(own.n - 0.8) < 1e-12, `its own curl: ${JSON.stringify(own)}`);
  // Neither: the hand's across axis.
  for (const bad of [{ s: 0, u: 0, n: 0 }, { s: NaN, u: 0, n: 0 }]) assert.deepEqual(thumbAxis({ s: 0, u: 0 }, { s: 0, u: 0 }, bad, 1), { s: 0, u: -1, n: 0 });
});

test('past the knuckle a finger curls on where her side falls away under its tip (distal-curl.ts): the tip closer, nothing into her, the palm where it was', () => {
  // Flat under the knuckle's segment, then falling away past it: the turn as one stops where the knuckle's segment touches her, and only
  // the joints past it can bring the tip down.
  const bend = 0.5 + FINGER / 3, r = (s: number) => s <= bend ? 0 : -(s - bend) * 0.6;
  const run = (distal: boolean) => {
    const digit = finger(true, distal), h = fitHand(side(r), null, PALM, KNUCKLE, [digit], { a: 0, b: 0, c: 0, bends: [] }, new Vector3());
    assert.ok(h && h.distal, 'a plane is fitted, with a distal curl');
    const g = gaps(h, digit, h.bends[0], r, h.distal[0]);
    return { h, into: Math.min(...g), tip: g[g.length - 1], curl: h.distal[0] * 180 / Math.PI };
  };
  const on = run(true), off = run(false);
  assert.ok(on.curl > 2 && on.curl < 20.5, `it curls on past the knuckle (${on.curl.toFixed(1)}°, at most 20°)`);
  assert.ok(on.into > -0.03, `a joint is ${(-on.into).toFixed(3)} palm lengths into her`);
  assert.ok(on.tip < off.tip - 0.03, `the tip ${on.tip.toFixed(3)} off her with the curl past the knuckle, ${off.tip.toFixed(3)} without`);
  assert.ok(Math.abs(on.h.a - off.h.a) < 0.01, `the palm where it was (${on.h.a.toFixed(3)} vs ${off.h.a.toFixed(3)})`);
});
