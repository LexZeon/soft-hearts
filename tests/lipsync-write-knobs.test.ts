// I-286 general calibration: write-knobs.mjs puts a fit into knobs.ts without any hand-typed number.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error plain .mjs next to the scripts, no types
import { patchKnobs } from '../scripts/voice/lipsync-eval/write-knobs.mjs';

test('write-knobs changes only the values it is given and keeps every comment', () => {
  const src = fs.readFileSync('shared/voice/vowel-reader/knobs.ts', 'utf8');
  assert.equal(patchKnobs(src, {}), src);
  const fit = {
    scaleNorm: 1, f3Hz: 2650, levelClosedDb: 26, closureB: -3.5, closureW: [1, 2, 3, 4, 5],
    featureMean: new Array(14).fill(1), featureStd: new Array(14).fill(2),
    classifier: { w: [0, 1, 2, 3, 4].map(() => new Array(14).fill(0.5)), b: [1, 2, 3, 4, 5] },
  };
  const out = patchKnobs(src, fit);
  assert.match(out, /^  scaleNorm: 1,$/m);
  assert.match(out, /^  f3Hz: 2650,$/m);
  assert.match(out, /^  closureW: \[1, 2, 3, 4, 5\] as number\[\],$/m);
  assert.match(out, /b: \[1, 2, 3, 4, 5\],/);
  const comments = (t: string) => t.split('\n').filter((l) => l.trim().startsWith('//')).join('\n');
  assert.equal(comments(out), comments(src));
  assert.equal(patchKnobs(out, fit), out); // idempotent
  assert.throws(() => patchKnobs('const x = 1;', { f3Hz: 3 }));
});
