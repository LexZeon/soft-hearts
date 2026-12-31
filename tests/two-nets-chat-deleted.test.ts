// 求助卡两张网：放过的那句原话为了接着读留半小时（electron/safety/let-words.ts）；用户删掉那段聊天，它也跟着没了。聊天记录和接线是真的。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { createSafety } from '../electron/safety/wiring';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const NAME = '这片子有割腕镜头吗';

test('用户删掉那段聊天，为了接着读留下的原话也跟着没了；删别的不动它', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-two-nets-')), service = new CompanionService(directory, () => {});
  const safety = createSafety({ region: () => 'CN', broadcast: () => {} }), port = safety.reactionPort;
  try {
    await service.load(); await service.context('one', { kind: 'claude', baseUrl: 'https://two-nets.invalid/v1', model: 'fixture' }, 'Gene'); service.setSafety(safety.chat);
    const talk = async (id: string, text: string) => { port.expect!(id, text, 'one'); const turn = await service.begin(id, text, 'Gene', () => {}); port.answer(id, 'none'); await turn.finish('complete'); return turn.recordId; };
    const other = await talk('m0', '今天喝了豆浆'); await service.newConversation(); const film = await talk('m1', NAME); assert.notEqual(other, film);
    assert.equal(await service.removeMemory(other), true); assert.match(JSON.stringify(port.before!('m2', 'one')), /割腕/u);
    assert.equal(await service.removeMemory(film), true); assert.deepEqual(port.before!('m2', 'one'), []);
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
