// DeepSeek review c599, item 3 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix:
// Section 2 (visitor's words): a visitor's turn is stored with speaker 'visitor' in the same conversation;
// recentTurns / recentTurnTimes count it as the user's message and her reply to it as her reply, so the next
// typed turn's recent-length line carries the visitor's lengths and the gaps around that turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';

const provider = { kind: 'claude' as const, baseUrl: 'https://x.invalid/v1', model: 'fixture' };

test('a visitor turn is not counted as the user or as her reply in the recent-length line', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-c599-len-visitor-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load();
    await service.context('gene', provider, '原创测试角色');
    const a = await service.begin('u0', 'a'.repeat(11), 'Gene', () => {});
    a.push('delta', 'b'.repeat(23));
    await a.finish('complete');
    const v = await service.begin('v0', 'VISITORWORDS', 'Gene', () => {}, { speaker: 'visitor' });
    v.push('delta', 'ok');
    await v.finish('complete');
    const c = await service.begin('u1', 'c'.repeat(7), 'Gene', () => {});
    c.push('delta', 'd'.repeat(5));
    await c.finish('complete');
    const next = await service.begin('u2', 'hi', 'Gene', () => {});
    try {
      const line = next.persona.split('\n').find(text => text.includes('最近几条的长度')) ?? '';
      assert.ok(line.includes('用户 11、7；你 23、5'), `the two user turns only, got: ${line}`);
      // Count the gaps, not their size: on a busy machine (the full suite) one of them rounded to 1 s once.
      assert.match(line, /：\d+ 秒、\d+ 秒。/, `two gaps (the two user turns and this one), none around the visitor: ${line}`);
      const own = service.memory.recentOwnTurns(service.currentScope(), service.conversationId, 8);
      assert.equal(own.times.length, 2, 'the visitor turn has no time in the gaps');
      assert.ok(!own.messages.some(message => message.content.includes('VISITORWORDS') || message.content === 'ok'), 'neither the visitor line nor her reply to it');
      // The chat window itself still shows the visitor's turn (marked): only the length line leaves it out.
      assert.ok(service.memory.recentConversation(service.currentScope(), service.conversationId).some(message => message.content.includes('VISITORWORDS')));
    } finally {
      await next.finish('complete').catch(() => {});
    }
  } finally {
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
});
