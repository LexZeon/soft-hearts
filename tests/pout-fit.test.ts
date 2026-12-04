/**
 * The still pout fitted to her own lips (docs/claude/2026-12-01-pout-talk.md, last section): the rules of shared/behaviors/part-mix/pout-fit.ts.
 * The real frame loop on the three bundled models is tests/pout-still.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_POUT_FIT, poutFit } from '../shared/behaviors/part-mix/pout-fit';
import { PART_MIX_KNOBS, type PartMixKnobs } from '../shared/behaviors/part-mix/knobs';
import type { PoutLips } from '../shared/behaviors/part-mix/interface';

const K = PART_MIX_KNOBS;
/** Gene's lips (measured: a full う parts them 0.35, the pucker nothing, お 0.52); a VRoid's: the pucker is its う; a lip-poor model: a full う barely parts them. */
const GENE: PoutLips = { u: 0.35, pucker: 0, open: 0.52, openSlot: 'o', puckerIsU: false };
const ROUND: PoutLips = { u: 0.14, pucker: 0.14, open: 0.2, openSlot: 'o', puckerIsU: true };
const LEAN: PoutLips = { u: 0.03, pucker: 0, open: 0.4, openSlot: 'a', puckerIsU: false };

test('no measured lips: the pout is as it was', () => {
  assert.equal(poutFit({ u: 0.77, pucker: 0.91 }, null), NO_POUT_FIT);
  assert.equal(poutFit({ u: 0.77, pucker: 0.91 }, undefined), NO_POUT_FIT);
});

test('the pout\'s う never parts the lips past the knob, on any lips, and the opener fills the rest up to the least', () => {
  for (const lips of [GENE, ROUND, LEAN]) for (let u = 0; u <= 1.0001; u += 0.05) for (let p = 0; p <= 1.0001; p += 0.25) {
    const fit = poutFit({ u, pucker: p }, lips);
    assert.ok(fit.uScale >= 0 && fit.uScale <= 1 && fit.open >= 0 && fit.open <= K.poutOpenMost + 1e-12, JSON.stringify(fit));
    const round = (lips.puckerIsU ? Math.min(1, u + p) : u) * fit.uScale * lips.u + (lips.puckerIsU ? 0 : p * lips.pucker);
    assert.ok(round <= K.poutNarrowGap + 1e-9, `${JSON.stringify(lips)} u ${u} p ${p}: the round part parts the lips ${round.toFixed(3)}`);
    assert.ok(Math.abs(fit.gap - (round + fit.open * lips.open)) < 1e-9, 'the fit says what it parts');
    if (fit.open < K.poutOpenMost - 1e-9 && lips.open > 0) assert.ok(fit.gap >= K.poutGapMin - 1e-9 || fit.open === 0, `${fit.gap.toFixed(3)} at least ${K.poutGapMin}`);
  }
});

test('Gene\'s full pout: the う shrinks to a few tenths and a small お makes the mouth round, not a pinched 8', () => {
  const fit = poutFit({ u: 0.77, pucker: 0.91 }, GENE);
  assert.ok(fit.uScale < 0.3 && fit.uScale > 0.1, `uScale ${fit.uScale.toFixed(3)}`);
  assert.ok(fit.open > 0.1 && fit.open < 0.35, `open ${fit.open.toFixed(3)}`);
  assert.ok(Math.abs(fit.gap - K.poutGapMin) < 1e-9, `the lips part ${fit.gap.toFixed(3)}`);
});

test('a mouth that is only a point is opened a little (a VRoid\'s う), one that gapes is not made wider', () => {
  const small = poutFit({ u: 1, pucker: 1 }, ROUND);
  assert.ok(small.open > 0 && small.uScale < 1, JSON.stringify(small));
  const none = poutFit({ u: 0, pucker: 0 }, GENE);
  assert.ok(none.open > 0 && none.uScale === 1, 'a pout of nothing asks the least opening too; the caller fades it by the pout\'s fullness');
  const wide = poutFit({ u: 1, pucker: 1 }, { ...GENE, open: 1e-9 });
  assert.equal(wide.open, 0, 'no opener on lips the opener does not part');
});

test('continuous: a little more pout is never a jump in the weights', () => {
  let last = poutFit({ u: 0, pucker: 0 }, GENE);
  for (let p = 0.01; p <= 1; p += 0.01) {
    const now = poutFit({ u: 0.77 * p, pucker: 0.91 * p }, GENE), shown = (f: typeof now, asked: number) => f.uScale * asked;
    assert.ok(Math.abs(shown(now, 0.77 * p) - shown(last, 0.77 * (p - 0.01))) < 0.05, `u at ${p.toFixed(2)}`);
    assert.ok(Math.abs(now.open - last.open) < 0.05, `open at ${p.toFixed(2)}`);
    last = now;
  }
});

test('the knobs move it', () => {
  const tight: PartMixKnobs = { ...K, poutNarrowGap: 0.02 }, off: PartMixKnobs = { ...K, poutOpenMost: 0 };
  assert.ok(poutFit({ u: 0.77, pucker: 0.91 }, GENE, tight).uScale < poutFit({ u: 0.77, pucker: 0.91 }, GENE).uScale);
  assert.equal(poutFit({ u: 0.77, pucker: 0.91 }, GENE, off).open, 0);
});
