// 寄放她这 in the real app under stand-ins (tests/helpers/app-stand-in/left-with-her.ts): the page's calls, typed chat, her prompts, every file of the profile. The
// words of a sealed letter are in its own file and nowhere else. (That she is told of it needs the line in brain-turn-facts-wiring.ts.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

const FACT = /封着的信|封上的那封信|封好交给你的/u;
test('a sealed letter is in its own file only; off, nothing of it is there', { timeout: standInTimeout() }, async () => {
  const r = await runScenario('left-with-her.ts', 'LEFT-REPORT');
  assert.equal(r.error, undefined);
  assert.deepEqual([r.off.left, r.off.tried, r.off.files], [false, false, false]);
  for (const prompt of [r.off.prompt, r.offAgain]) { assert.ok(prompt.length > 1000, 'a real prompt'); assert.doesNotMatch(prompt, FACT); }
  assert.deepEqual(r.sealed.where, { files: ['left-with-her.json'], prompts: 0, sent: [] });
  assert.equal(r.read.open.text, '其实我今天很怕，谁都没说');
  assert.deepEqual(r.read.where, { files: ['left-with-her.json'], prompts: 0, sent: [] }, 'the words went back in the answer only');
  assert.deepEqual([r.shown.where.files, r.shown.where.sent], [['left-with-her.json'], []], 'shown to her: still in no other file');
  assert.deepEqual([r.quiet, r.card > 0], [0, true], 'a plain danger sign in a letter shows the help card; tired does not');
});
