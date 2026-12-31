// I286-CAL adversarial review: a golden for the general calibration that is actually held out.
//
// The existing SAPI "held" check (tests/lipsync-eval-review.test.ts, sentences 15-20) uses the shipped knobs, and those knobs
// were fitted on all 20 sentences of all voices, so it cannot alarm when the reader gets worse on a voice it has not seen.
// This test runs ONE fixed leave-one-voice-out fold instead: `ja-f-young-bright` is taken out of every fitted quantity
// (feature mean/std, f3Hz, LDA, and - with --closure - the closure model), then scored on all 18 of its sentences.
//
// A change that switches the calibration off is loud here: scaleNorm 0 gives vowel 73.2 instead of 76.0; levelClosedDb 0
// gives open/closed 85.3 instead of 98.0. Skips when .local/lipsync-eval-fish is absent (it is not in the repository).
// To update the numbers after an intentional refit: delete them here, run the fold, and pasted the new ones with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain .mjs next to the scripts, no types
import { loadAll, evalList, rates, voiceName } from '../scripts/voice/lipsync-eval/general-eval.mjs';
// @ts-expect-error plain .mjs next to the scripts, no types
import { fitGeneral, applyFit } from '../scripts/voice/lipsync-eval/general-fit.mjs';
// @ts-expect-error plain .mjs next to the scripts, no types
import { formantPredictor } from '../scripts/voice/lipsync-eval/formant.mjs';

const FISH = path.resolve('.local/lipsync-eval-fish');
const SAPI = path.resolve('.local/lipsync-eval');
const hasSet = fs.existsSync(FISH) && fs.existsSync(SAPI);
const FOLD = 'ja-f-young-bright';

test(`fixed leave-one-voice-out fold (${FOLD}) keeps its held-out numbers`, { skip: !hasSet }, () => {
  const all = loadAll({ sapiDir: SAPI, fishDir: FISH, policy: 'strict' });
  const fitSet = all.filter((s: any) => s.group !== 'exam');
  const train = fitSet.filter((s: any) => voiceName(s) !== FOLD);
  const mine = fitSet.filter((s: any) => voiceName(s) === FOLD);
  assert.equal(mine.length, 18, 'the fold voice must keep all its sentences');

  const base = { scaleNorm: 1, levelClosedDb: 30, levelOpenDb: 16 };
  const fit = fitGeneral(train, { ridge: 0.1, priorPower: 1, knobs: base });
  assert.ok(!fit.voices.includes(FOLD), `${FOLD} must not be in the fitted voices`);
  const knobs = applyFit(base, fit);
  const st = evalList(mine, formantPredictor(knobs));
  st.lang = mine[0].lang;
  const r = rates(st);

  // The numbers this snapshot gives. The tolerances are wide enough for the proposed levelCapFrames 90 change (open/closed
  // 98.1) and narrow enough to catch the calibration being switched off (73.2 vowel / 85.3 open/closed).
  assert.ok(Math.abs(r.vowel - 76.0) <= 0.3, `vowel ${r.vowel.toFixed(1)} (expected 76.0 +-0.3)`);
  assert.ok(Math.abs(r.openClosed - 98.0) <= 0.4, `open/closed ${r.openClosed.toFixed(1)} (expected 98.0 +-0.4)`);
  assert.ok(Math.abs(r.all4 - 92.7) <= 0.4, `4-class ${r.all4.toFixed(1)} (expected 92.7 +-0.4)`);
  assert.equal(r.nVowel, 601, `vowel frames ${r.nVowel} (the fold's label set changed)`);
});
