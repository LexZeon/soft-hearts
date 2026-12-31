// Receipt reason order (Codex T-1743, record docs/claude/2026-12-20-missing-hand-receipt-and-wave-wording.md): a finger whose bones are there but numbered 2 above 1
// is "numbering unreadable", whichever finger it is and whatever else is missing after it; the refusal itself is unchanged (no write on that side, the other side plays).
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRoots, variants } from './helpers/arm-root-reason';

const missing = 'finger-roots-incomplete', unreadable = 'finger-numbering-unreadable';
const expected: Record<typeof variants[number], string | null> = {
  index: unreadable, little: unreadable, both: unreadable, middle: unreadable, zero: null, mixed: 'finger-names-unclear',
  noIndex: missing, noLittle: missing, none: 'no-finger-roots', wrongWrist: 'nonstandard-chain', noElbow: 'no-arm-chain',
  badAndAbsent: unreadable, badAndNoElbow: 'no-arm-chain', badAndMixed: unreadable, whole: null, noMiddle: null,
};
for (const variant of variants) test('root reason / ' + variant, () => {
  for (const mirror of [false, true]) {
    const run = checkRoots(variant, mirror), reason = expected[variant];
    assert.equal(run.reason, reason);
    assert.equal(run.steps[0].state, reason ? 'missing' : 'wrote');
    assert.ok(run.steps.some(f => f.good?.state === 'wrote'), 'the other hand still plays');
    if (reason) assert.ok(run.steps.every(f => f.writes.every(w => !w.startsWith(mirror ? '左' : '右'))), 'no bone written on the refused side');
  }
});
