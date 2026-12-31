// DeepSeek c616 §7 (docs/claude/2026-12-22-talking-c616.md): someone on the full-screen stage becomes the desktop companion while the connection
// changes. Her seat was under the old connection: its conversation stays there, and on the new one she starts fresh (C2), like everyone else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import type { ProviderConfig } from '../shared/foundation/settings';

const first: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const other: ProviderConfig = { ...first, model: 'sonnet' };

async function onStage(run: (service: CompanionService, talked: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stage-seat-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load(); wireConversationKey(service); await service.context('gene', first, 'GENE');
    service.stage(['aoi', 'bea']);
    const turn = await service.begin('a1', '我在台上', 'CARD', () => {}, { characterId: 'aoi' });
    turn.push('delta', '嗯。'); await turn.finish('complete');
    await run(service, service.conversationOf('aoi')!);
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const words = (service: CompanionService) => service.recentChat().messages.map(message => message.content);

test('the connection changes as she becomes the companion: a new conversation there, and the old talk is there when you come back', async () => {
  await onStage(async (service, talked) => {
    await service.context('aoi', other, 'AOI');
    assert.notEqual(service.conversationId, talked);
    assert.deepEqual(words(service), []);
    assert.deepEqual(service.onStage(), ['bea'], 'she has no second seat');
    const turn = await service.begin('a2', '新连接上的话', 'CARD', () => {});
    turn.push('delta', '好。'); await turn.finish('complete');
    assert.deepEqual(words(service), ['新连接上的话', '好。'], 'her turn there is not stopped by the end of her old seat');
    await service.context('gene', first, 'GENE'); await service.context('aoi', first, 'AOI');
    assert.equal(service.conversationId, talked);
    assert.deepEqual(service.memory.recentConversation({ characterId: 'aoi', providerScope: memoryProviderScope(first) }, talked).map(line => line.content), ['我在台上', '嗯。']);
  });
});

test('the same connection: she goes on where she was on stage, as before', async () => {
  await onStage(async (service, talked) => {
    await service.context('aoi', first, 'AOI');
    assert.equal(service.conversationId, talked);
    assert.deepEqual(words(service), ['我在台上', '嗯。']);
  });
});
