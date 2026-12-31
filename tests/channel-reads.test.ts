// What a setting is now, as her card says it and the user's own Claude reads it, through the handlers the app really registered
// (docs/claude/2026-12-28-right-number.md). The hair's read answers a moment later (it looks up the model's own tuning first), the channel took
// the promise for a value, and so the card said 「现在：未知」 and every tap on it 「没有改成」.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_HOST_OPERATIONS, AGENT_READS_NOW, createHostBridge } from '../electron/safety/agent-channel/bridge';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('in the running app: what each setting is now is known, and her card and the user\'s own Claude change the hair, the soft layer and back', { timeout: standInTimeout(1) }, async () => {
  const report = await runScenario('channel-reads.ts', 'CHANNEL-READS');
  assert.equal(report.error, undefined);
  // The one read that answers later is awaited where it is used; every other of the channel's list must answer at once.
  assert.deepEqual(report.later, ['getModelCapabilities']);
  assert.deepEqual(report.missing, []);
  assert.deepEqual(report.partsOff, [], 'which parts are off is told (none is)');
  assert.deepEqual(report.unknown, ['character_voice_rate', 'her_day'], 'her instrument voice has no pace, and that page is not shown in a fresh profile; everything else is known');
  assert.equal(typeof report.start.hair, 'boolean'); assert.equal(typeof report.start.soft, 'boolean');
  const on = report.start.hair ? '打开' : '关闭', off = report.start.hair ? '关闭' : '打开';
  assert.deepEqual([report.claude.previous, report.claude.value, report.claudeHair], [report.start.hair, !report.start.hair, !report.start.hair], JSON.stringify(report.claude));
  assert.deepEqual([report.undone, report.undoneHair], [true, report.start.hair], 'and the way back');
  assert.deepEqual([report.soft.previous, report.soft.value, report.softNow], [report.start.soft, !report.start.soft, !report.start.soft], JSON.stringify(report.soft));
  assert.deepEqual([report.card.current, report.card.proposed, report.card.state, report.card.hair], [on, off, 'applied', !report.start.hair], JSON.stringify(report.card));
});

test('a read that answers later is never taken for the value, and its failure is nobody else\'s', async () => {
  let failed = 0; const count = () => { failed++; };
  process.on('unhandledRejection', count);
  try {
    const answers: Record<string, () => unknown> = { getMusicSettings: async () => ({ strength: 1, alwaysDance: true }), getFeedRecognition: () => Promise.reject(new Error('later')),
      getVisionRuntime: () => ({ proactiveVision: true }), getSettings: async () => ({}) };
    const window = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id: 1, isDestroyed: () => false, send() {} } };
    // no-pet-ok: the channel's own name for the companion window
    const bridge = createHostBridge({ controls: () => window, pet: () => window, operations: new Map(Object.entries(answers)) } as never);
    const facts = bridge.hostSettings!();
    assert.deepEqual([facts.music, facts.feedRecognition, facts.proactiveVision, facts.physics], [null, null, true, null]);
    assert.throws(() => bridge.settings(), /answers later/);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(failed, 0);
  } finally { process.off('unhandledRejection', count); }
  assert.ok(AGENT_READS_NOW.every(name => AGENT_HOST_OPERATIONS.includes(name)));
});
