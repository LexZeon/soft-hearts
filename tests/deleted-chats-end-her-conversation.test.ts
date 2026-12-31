// Round 4, review (docs/claude/2026-12-20-one-wrist-one-owner.md 第四轮): the conversation she was in is remembered for the run, and it ends with
// its record. Her chats are deleted while she is not the companion (away, or on stage beside it): when the user is with her again it is a new
// conversation, her prompt tells nothing taken from the deleted one, and chats put back from the recycle bin do not run into the new one.
// The real CompanionService and chat memory (temporary folder).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const scopeOf = (characterId: string) => ({ characterId, providerScope: memoryProviderScope(provider) });
const CARE = '你吃饭了吗？别忘了早点睡。', ASKED = /已经问过/u;

async function withService(run: (service: CompanionService) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-deleted-chats-'));
  const service = new CompanionService(directory, () => {});
  try { await service.load(); wireConversationKey(service); await service.context('gene', provider, 'GENE'); await run(service); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
/** One turn; resolves to the whole prompt she was given. */
async function say(service: CompanionService, id: string, text: string, reply = '嗯嗯。', characterId?: string): Promise<string> {
  const turn = await service.begin(id, text, 'CARD', () => {}, characterId ? { characterId } : {});
  turn.push('delta', reply); await turn.finish('complete');
  return JSON.stringify(turn.persona);
}
const words = (service: CompanionService) => service.recentChat().messages.map(message => message.content);

test('her chats are deleted while another character is the companion: she comes back in a new conversation that knows nothing of them', async () => {
  await withService(async service => {
    await say(service, 'g1', '我有点忙', CARE);
    assert.match(await say(service, 'g2', '嗯'), ASKED, 'fixture: in the same conversation she knows what she asked');
    service.userState.note('gene', { state: 'low', confidence: 0.9, reason: '听起来很累' } as never);
    assert.ok(service.userState.current('gene'), 'fixture: she read him as low');
    const talked = service.conversationId, key = service.mood.get().conversation;
    await service.context('aoi', provider, 'AOI');
    const bin: unknown[] = [];
    assert.equal(await service.memory.forgetScope(scopeOf('gene'), async records => { bin.push(...records); }), 1);
    assert.equal(service.userState.current('gene'), null, 'what she read of the user in them goes too');
    await service.context('gene', provider, 'GENE');
    assert.notEqual(service.conversationId, talked); assert.notEqual(service.mood.get().conversation, key, 'the windows hear of another conversation');
    assert.doesNotMatch(await say(service, 'g3', '重新开始'), ASKED);
    await service.memory.restoreRecords(bin, scopeOf('gene'));
    assert.deepEqual(words(service), ['重新开始', '嗯嗯。'], 'chats put back do not run into the talk the user is in');
  });
});

test('the setting cards hear whose chat was deleted, also of someone beside the companion (electron/wiring/brain-wiring.ts hands it to ChatSettingProposals.chatGone)', async () => {
  await withService(async service => {
    const gone: unknown[] = []; service.memory.onTurnsRemoved(scope => gone.push(service.memory.characterOfScope(scope)));
    service.stage(['aoi']); await say(service, 'a1', '你讲话像机关枪', '嗯？', 'aoi');
    await service.memory.forgetScope(scopeOf('aoi'), async () => {});
    assert.deepEqual(gone, ['aoi']);
  });
});

test('deleted and put back before she returns: she comes back to that conversation', async () => {
  await withService(async service => {
    await say(service, 'g1', '我有点忙', CARE);
    await service.context('aoi', provider, 'AOI');
    const bin: unknown[] = [];
    await service.memory.forgetScope(scopeOf('gene'), async records => { bin.push(...records); });
    await service.memory.restoreRecords(bin, scopeOf('gene'));
    await service.context('gene', provider, 'GENE');
    assert.deepEqual(words(service), ['我有点忙', CARE]);
  });
});

test('her chats are deleted while she is on stage beside the companion: from then on she is in a new conversation, and a reply of hers under way stops', async () => {
  await withService(async service => {
    service.stage(['aoi']);
    await say(service, 'a1', '我有点忙', CARE, 'aoi');
    assert.match(await say(service, 'a2', '嗯', '嗯嗯。', 'aoi'), ASKED, 'fixture');
    const talked = service.conversationOf('aoi'), companions = service.conversationId;
    const open = await service.begin('a3', '再说一句', 'CARD', () => {}, { characterId: 'aoi' });
    await service.memory.forgetScope(scopeOf('aoi'), async () => {});
    assert.notEqual(service.conversationOf('aoi'), talked);
    open.push('delta', '不该留下的话'); await open.finish('complete').catch(() => {});
    assert.equal(service.memory.latestConversation(scopeOf('aoi')), null, 'the reply under way leaves nothing in the archive');
    assert.doesNotMatch(await say(service, 'a4', '重新开始', '嗯嗯。', 'aoi'), ASKED);
    assert.equal(service.conversationId, companions, 'the control: the companion\'s own goes on');
  });
});

test('someone else\'s chats are deleted, or she has not said a word yet: the conversation she was in stays hers', async () => {
  await withService(async service => {
    await say(service, 'g1', '你好');
    await service.newConversation(); const empty = service.conversationId;
    await service.context('aoi', provider, 'AOI'); await say(service, 'a1', '你好');
    await service.memory.forgetScope(scopeOf('gene'), async () => {}); // her older talk goes; the empty new one was never in it
    await service.context('gene', provider, 'GENE'); assert.equal(service.conversationId, empty);
    const talked = service.conversationOf('gene'); await say(service, 'g2', '在吗');
    await service.memory.forgetScope(scopeOf('aoi'), async () => {});
    assert.equal(service.conversationOf('gene'), talked);
  });
});
