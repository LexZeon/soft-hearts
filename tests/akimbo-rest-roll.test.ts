// 叉腰 round 7 (DeepSeek AKIMBO6 F33): the hand rolls as her surface does across it, not as its own thick spots lean
// (src/initiative/rest-roll.ts). A glove thick at one edge of the heel rolled One's hand so its little finger hung off her.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bareRoll } from '../src/initiative/rest-roll';
import { slopes } from '../src/initiative/fit-math';
import { SIDE_SURFACE } from '../src/initiative/side-surface-config';

/** Nine palm hits over a surface rolled `roll` across the hand, each lifted by its clearance; the edge at u = 0.3 thickened by `thick`. */
function palmHits(roll: number, thick: number) {
  const palm = 1, samples: { part: 'palm'; clear: number }[] = [], S: number[] = [], U: number[] = [], Y: number[] = [];
  for (const s of [-0.5, 0, 0.5]) for (const u of [-0.3, 0, 0.3]) {
    const clear = SIDE_SURFACE.clear.palm * palm + (u > 0.1 ? thick : 0);
    samples.push({ part: 'palm', clear }); S.push(s); U.push(u); Y.push(roll * u + clear);
  }
  const n = samples.length;
  return { samples, palm, weights: new Float64Array(n).fill(1), S: Float64Array.from(S), U: Float64Array.from(U), Y: Float64Array.from(Y), scratch: new Float64Array(n) };
}

test('a hand thick at one edge rolls as her surface does, not as its thickness leans', () => {
  for (const roll of [0, 0.2, -0.3]) {
    // As a bare hand of ordinary thickness rolls on her (slopes eases every roll a little toward none).
    const h = palmHits(roll, 0.25), rolled = bareRoll(h.samples, h.weights, h.S, h.U, h.Y, h.palm, h.scratch)!, b = palmHits(roll, 0);
    const bare = slopes(b.weights, b.S, b.U, b.Y, b.palm)!.c;
    assert.ok(Math.abs(rolled - bare) < 1e-9 && Math.abs(bare - roll) < 0.02, `her roll ${roll}: the hand rolls ${rolled.toFixed(4)}, a bare one ${bare.toFixed(4)}`);
    // Through the thickened heights the least squares roll leans toward the thick edge (what F33 saw).
    const leaned = slopes(h.weights, h.S, h.U, h.Y, h.palm)!.c;
    assert.ok(leaned - roll > 0.3, `with the thickness: ${leaned.toFixed(3)}`);
  }
  // A hand of ordinary thickness rolls as before.
  const plain = palmHits(0.2, 0);
  assert.ok(Math.abs(bareRoll(plain.samples, plain.weights, plain.S, plain.U, plain.Y, plain.palm, plain.scratch)! - slopes(plain.weights, plain.S, plain.U, plain.Y, plain.palm)!.c) < 1e-12);
});
