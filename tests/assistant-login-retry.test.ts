import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './helpers/assistant-harness';
import { claudeStartGate } from '../electron/brain/claude-start-gate';

test('an explicit assistant retry after signing in starts a fresh attempt through the cold gate', async t => {
  const h = await harness(t);
  t.after(() => claudeStartGate.resume());
  const first = await h.turn('hi', { steps: [{ fail: 'Not logged in · Please run /login' }] });
  assert.equal(first.status, 'failed');
  assert.ok(claudeStartGate.paused, 'automatic callers must still wait');
  const next = await h.turn('hi', { steps: [{ text: 'ok' }] });
  assert.equal(next.status, 'done');
  assert.ok(!claudeStartGate.paused);
});

test('while the pause for a lost login stands, a first message to the assistant does not lift it for everybody', async t => {
  const lost = await harness(t), h = await harness(t);
  t.after(() => claudeStartGate.resume());
  await lost.turn('hi', { steps: [{ fail: 'Not logged in · Please run /login' }] });
  assert.ok(claudeStartGate.paused);
  await h.turn('hi', { steps: [{ text: 'ok' }] });
  assert.ok(claudeStartGate.paused, 'only a try after a failed one says the user has just signed in');
});
