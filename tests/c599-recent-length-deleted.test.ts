// DeepSeek review c599, item 2 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix:
// Section 2 (deleted messages): the recent-length line is computed before the turn awaits
// relationship.resolveNickname; a chat record deleted during that wait is still counted in the persona.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';

const provider = { kind: 'claude' as const, baseUrl: 'https://x.invalid/v1', model: 'fixture' };

test('a record deleted while the turn is starting is not counted in her recent-length line', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-c599-len-del-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load();
    await service.context('gene', provider, '原创测试角色');
    await service.memory.configure({ segmentTurns: 1 }); // each finished turn is its own record, so old ones can be deleted
    const first = await service.begin('t0', 'a'.repeat(11), 'Gene', () => {});
    first.push('delta', 'b'.repeat(23));
    await first.finish('complete');
    const second = await service.begin('t1', 'c'.repeat(7), 'Gene', () => {});
    second.push('delta', 'd'.repeat(5));
    await second.finish('complete');

    const scope = service.currentScope();
    const oldIds = service.memory.list(scope, { limit: 50 }).records.map(record => record.id);
    assert.equal(oldIds.length, 2, 'two finished turn records');

    let deleted = false;
    service.relationship.resolveNickname = async () => {
      if (!deleted) {
        deleted = true;
        for (const id of oldIds) await service.memory.delete(scope, id);
      }
      return null;
    };
    const third = await service.begin('t2', 'hi', 'Gene', () => {});
    try {
      assert.equal(deleted, true);
      assert.equal(service.memory.list(scope, { limit: 50 }).records.some(record => oldIds.includes(record.id)), false, 'the old records are gone');
      assert.ok(!third.persona.includes('最近几条的长度'), 'deleted chat must not be handed to her in the length line');
    } finally {
      await third.finish('complete').catch(() => {});
    }
  } finally {
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
});
