// I286-CAL adversarial review: the existing write-knobs test checks the scalar knobs, closureW and classifier, but never sets
// featureMean/featureStd. A regex that writes the mean into the std line (or writes only one of them) would therefore pass it.
// These sentinels make each array land on its own line, and check the untouched arrays stay untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error plain .mjs next to the scripts, no types
import { patchKnobs } from '../scripts/voice/lipsync-eval/write-knobs.mjs';

const src = fs.readFileSync('shared/voice/vowel-reader/knobs.ts', 'utf8');
const mean = Array.from({ length: 14 }, (_, i) => 100 + i);
const std = Array.from({ length: 14 }, (_, i) => 200 + i);
const fit = {
  featureMean: mean, featureStd: std, closureW: [-1, -2, -3, -4, -5],
  classifier: { w: [0, 1, 2, 3, 4].map(() => new Array(14).fill(0.25)), b: [-1, -2, -3, -4, -5] },
};

test('write-knobs writes featureMean and featureStd to their own lines', () => {
  const out: string = patchKnobs(src, fit);
  assert.match(out, new RegExp(`^  featureMean: \\[${mean.join(', ')}\\],$`, 'm'));
  assert.match(out, new RegExp(`^  featureStd: \\[${std.join(', ')}\\],$`, 'm'));
  // exactly one of each, and the old values are gone
  assert.equal(out.split('\n').filter((l: string) => l.startsWith('  featureMean: ')).length, 1);
  assert.equal(out.split('\n').filter((l: string) => l.startsWith('  featureStd: ')).length, 1);
  assert.ok(!out.includes('featureMean: [502.7'), 'the old mean must be replaced');
  assert.ok(!out.includes('featureStd: [202.8'), 'the old std must be replaced');
  // a scalar that is not in the fit is untouched
  assert.match(out, /^  closureB: -4,$/m);
  // idempotent
  assert.equal(patchKnobs(out, fit), out);
  // comments still there
  const comments = (t: string) => t.split('\n').filter((l: string) => l.trim().startsWith('//')).join('\n');
  assert.equal(comments(out), comments(src));
});
