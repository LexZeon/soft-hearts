// AKIMBO7 F43(c) (test hardness): spotReach's "the `near` nearest" was untested. Changing the sort to y.d - x.d (the farthest 12) passed
// tests/akimbo-hand-sparse.test.ts 5/5, because its sparse cases had only 5 and 9 vertices (all within the window, or all within 12
// anyway). Here 12 low-reach vertices are nearest and 3 high-reach ones farthest: the nearest 12 read 0.2, the farthest 12 read 0.9.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spotReach } from '../src/initiative/hand-thickness';

const spots = (near: number, far: number, nearReach = 0.2, farReach = 0.9) => [
  ...Array.from({ length: near }, () => ({ s: 0.2, u: 0, reach: nearReach })),
  ...Array.from({ length: far }, () => ({ s: 0.34, u: 0, reach: farReach })),
];

test('a sparse palm reads its nearest vertices, not its farthest', () => {
  // None lie in the 0.15 window; all 15 are within the 0.35 radius. The nearest 12 are the 0.2 ones; the farthest 12 would put 3 of the
  // 0.9 ones in and read 0.9.
  assert.equal(spotReach(spots(12, 3), 0, 0), 0.2);
});

test('the window (0.15 along, 0.15 across) is what decides when it holds 8 or more', () => {
  // 8 in the window at 0.2, 7 outside at 0.9: the window's 8 decide (0.2). Widening the window to 0.5 would put the 7 in and read 0.9.
  const mixed = [
    ...Array.from({ length: 8 }, (_, i) => ({ s: 0.1, u: -0.1 + 0.2 * i / 7, reach: 0.2 })),
    ...Array.from({ length: 7 }, () => ({ s: 0.3, u: 0, reach: 0.9 })),
  ];
  assert.equal(spotReach(mixed, 0, 0), 0.2);
});
