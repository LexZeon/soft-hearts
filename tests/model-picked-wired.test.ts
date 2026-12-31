// ownmodel-1 and -2 in the whole app (docs/claude/2026-12-26-read2-models.md): a picked file that does not load gives the old model back, makes no
// card and is named in the tray; one she stands there with gets its card. Only her own window's word counts, never the preview's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('「载入」: the settings and her card follow who really stands on the stage', { timeout: standInTimeout() }, async () => {
  const report = await runScenario('model-picked.ts', 'MODEL-PICKED-REPORT');
  assert.equal(report.error, undefined);
  assert.deepEqual(report.trying, { model: true, card: true, cards: 0 }, 'picked: the stages load it, nothing else is decided');
  assert.equal(report.previewCounts, 0, 'the control window’s preview is not her');
  assert.deepEqual(report.failed, { state: 'failed', kept: true, model: true, card: true, cards: 0 });
  assert.deepEqual(report.shown, { state: 'shown', missing: 2, model: true, cards: 1, hers: true });
  assert.deepEqual(report.mended, { path: true, card: true }, 'her card’s own file picker loads a model again once its pictures are back');
  assert.equal(report.trayQuiet, true);
  assert.equal(report.tray, true, 'the tray names the model that cannot be loaded');
  assert.deepEqual(report.badBinding, { delayed: true, restored: true, sameCard: true, sameLink: true, failed: true });
  assert.deepEqual(report.goodBinding, { success: true, linked: true, sameCard: true });
});
