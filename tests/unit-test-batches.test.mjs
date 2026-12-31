// scripts/update-desktop.mjs runs the candidate's unit tests in batches: one command line with all 1079 test files hit Windows'
// 32 767-character limit (spawn ENAMETOOLONG) on 2026-11-18 and no candidate could be built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addUnitSummary, unitTestBatches } from '../scripts/update-desktop.mjs';
import { runSteps } from '../scripts/prepare-steps.mjs';

test('batches keep every file once, in order, each batch under the character budget', () => {
  const files = Array.from({ length: 1500 }, (_, i) => `tests/some-fairly-long-test-name-${String(i).padStart(4, '0')}.test.ts`);
  const batches = unitTestBatches(files, 20_000);
  assert.ok(batches.length > 1, 'a large set is split');
  assert.deepEqual(batches.flat(), files, 'nothing lost, nothing doubled, order kept');
  for (const batch of batches) assert.ok(batch.join(' ').length <= 20_000, 'each batch fits');
  assert.deepEqual(unitTestBatches(['tests/a.test.ts']), [['tests/a.test.ts']], 'a small set is one batch');
});

test('summaries add up; a failing batch still fails the whole run through requireUnitSummary per batch', () => {
  const one = { tests: 10, pass: 9, fail: 0, skipped: 1 }, two = { tests: 5, pass: 4, fail: 0, skipped: 0, todo: 1 };
  assert.deepEqual(addUnitSummary(undefined, one), one);
  assert.deepEqual(addUnitSummary(one, two), { tests: 15, pass: 13, fail: 0, skipped: 1, todo: 1 });
});

test('a failing batch does not hide the ones behind it, and nothing is built after it; any other failing step ends the run at once', async () => {
  const unit = n => [`unit tests ${n}/3`, 'tsx', [String(n)]], steps = [['types', 'tsc', []], unit(1), unit(2), unit(3), ['package', 'builder', []]];
  const go = async bad => { const ran = [], passed = []; let message = '';
    await runSteps(steps, { say() {}, run: async (script, args) => { ran.push(script + args.join('')); if (bad.includes(ran.at(-1))) throw new Error(`${ran.at(-1)} broke`); return ran.at(-1); }, unitOutput: output => passed.push(output) }).catch(error => { message = error.message; });
    return { ran, passed, message }; };
  assert.deepEqual(await go([]), { ran: ['tsc', 'tsx1', 'tsx2', 'tsx3', 'builder'], passed: ['tsx1', 'tsx2', 'tsx3'], message: '' });
  const two = await go(['tsx1', 'tsx3']);
  assert.deepEqual(two.ran, ['tsc', 'tsx1', 'tsx2', 'tsx3']); assert.match(two.message, /tsx1 broke[\s\S]*tsx3 broke/u);
  assert.deepEqual((await go(['tsc'])).ran, ['tsc']); assert.match((await go(['builder'])).message, /builder broke/u);
  await assert.rejects(runSteps([unit(1)], { say() {}, run: async () => 'no summary', unitOutput() { throw new Error('the summary is missing'); } }), /the summary is missing/u);
});
