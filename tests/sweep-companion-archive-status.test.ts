// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 8): when part of a reply's text could not be written into the chat
// archive, the reply must not be marked complete (it is partial: recall, notes and "what she said" would take it as whole). It is finished once,
// as an error, the way the voice path already does; nothing is archived twice. Real CompanionService and MemoryStore in a temporary folder;
// the failure is one append of the real store throwing as a full disk does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, type CompanionTurn } from '../electron/brain/companion';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
async function withService(run: (service: CompanionService) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sweep-companion-'));
  const service = new CompanionService(directory, () => {});
  try { await service.load(); await service.context('gene', provider, 'Gene'); await run(service); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
function withTail(turn: CompanionTurn, body: string): string {
  const opening = turn.persona.match(/<sh-state-[a-f0-9]+>/)?.[0];
  assert.ok(opening);
  return `${body}\n${opening}${JSON.stringify({ context: 'support', delta: { O: 3 }, confidence: 0.9, reason: '受到关心' })}${opening.replace('<', '</')}`;
}

test('a reply whose text could not all be archived is finished once, as an error, never as complete', async () => withService(async service => {
  const append = service.memory.appendAssistant.bind(service.memory);
  let failOnce = true;
  service.memory.appendAssistant = async (...args: Parameters<typeof append>) => {
    if (failOnce) { failOnce = false; throw Object.assign(new Error('no space left on device (made up)'), { code: 'ENOSPC' }); }
    return append(...args);
  };
  const turn = await service.begin('message', '你好', 'Gene', () => {});
  turn.push('delta', withTail(turn, '你好呀。'));
  const finishing = turn.finish('complete');
  assert.equal(turn.finish('complete'), finishing, 'finished once');
  await assert.rejects(finishing, /聊天文字保存失败/, 'the failure is still said');
  const record = service.memory.read(turn.scope, turn.recordId)!;
  const replies = record.messages.filter(message => message.role === 'assistant');
  assert.equal(replies.length, 1, 'one reply in the archive, not two');
  assert.equal(replies[0]!.status, 'error', 'partial text is not marked complete');
}));

test('a reply archived whole is still complete (success path unchanged)', async () => withService(async service => {
  const turn = await service.begin('message', '你好', 'Gene', () => {});
  turn.push('delta', withTail(turn, '你好呀。'));
  await turn.finish('complete');
  const replies = service.memory.read(turn.scope, turn.recordId)!.messages.filter(message => message.role === 'assistant');
  assert.deepEqual(replies.map(message => [message.content, message.status]), [['你好呀。', 'complete']]);
}));
