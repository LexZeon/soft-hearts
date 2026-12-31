// 「换成她」 does not wait for the model (docs/claude/2026-12-28-own-models.md): the card, the conversation and the settings change at once, her
// window loads the model after that. A wait inside the mutation queue held every setting, hiding her and her place on the screen, up to 45 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('a change of character is over before her window has said anything of the model, and holds nothing behind it', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('switch-at-once.ts', 'SWITCH-AT-ONCE');
  assert.equal(report.error, undefined);
  for (const step of ['there', 'saved', 'back']) assert.notEqual(report[step], 'held', `${step}: ${JSON.stringify(report)}`);
  assert.deepEqual(report.came, { from: true, card: true, model: true });
  assert.equal(report.home, true);
  assert.deepEqual(report.gone, { card: true, model: true, told: true }, 'her own model file is gone: she comes with the model that is there');
});
