// DeepSeek c616 §1 (docs/claude/2026-12-22-talking-c616.md): a line of the full-screen stage in her archive is not her talk with the user. It was
// taken for the talk she had last, so coming back to her put her into the "stage" conversation and what the user said next was stored there.
// The real CompanionService and chat memory (temporary folder).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { STAGE_CONVERSATION } from '../electron/memory/stage-lines';
import { STAGE_TALK_CONVERSATION } from '../electron/memory/ordinary-talk';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import type { ProviderConfig } from '../shared/foundation/settings';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const gene = { characterId: 'gene', providerScope: memoryProviderScope(provider) };
const LATER = 100_000;

async function inFolder(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stage-talk-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
/** One run of the app on this folder. */
async function appRun(directory: string, run: (service: CompanionService) => Promise<void>): Promise<void> {
  const service = new CompanionService(directory, () => {});
  try { await service.load(); wireConversationKey(service); await run(service); } finally { await service.flush(); }
}
async function say(service: CompanionService, id: string, text: string, reply = '嗯。'): Promise<void> {
  const turn = await service.begin(id, text, 'CARD', () => {});
  turn.push('delta', reply); await turn.finish('complete');
}
const words = (service: CompanionService) => service.recentChat().messages.map(message => message.content);

test('a newer stage line in her archive: she still comes back to your last talk, and your next message is stored there', async () => {
  await inFolder(async directory => {
    let talked = '';
    await appRun(directory, async service => {
      await service.context('gene', provider, 'GENE'); await say(service, 'g1', '以前的话'); talked = service.conversationId;
      await service.memory.appendStageLine(gene, { id: 'heard-1', text: '台上另一位说的', at: Date.now() + LATER, role: 'assistant', by: { characterId: 'aoi', name: 'Aoi' } });
      await service.memory.appendStageLine(gene, { id: 'heard-2', text: '你对另一位说的', at: Date.now() + LATER, role: 'user', to: { characterId: 'aoi', name: 'Aoi' } });
    });
    await appRun(directory, async service => {
      await service.context('aoi', provider, 'AOI'); // the first context of a run starts fresh
      await service.context('gene', provider, 'GENE');
      assert.equal(service.conversationId, talked);
      assert.deepEqual(words(service), ['以前的话', '嗯。']);
      await say(service, 'g2', '新的话');
      assert.deepEqual(words(service), ['以前的话', '嗯。', '新的话', '嗯。']);
    });
  });
});

test('she has only heard stage lines: a new conversation, and her days with you have not begun', async () => {
  await inFolder(async directory => {
    await appRun(directory, async service => {
      await service.context('aoi', provider, 'AOI');
      await service.memory.appendStageLine(gene, { id: 'heard-1', text: '你对另一位说的', at: 1_000, role: 'user', to: { characterId: 'aoi', name: 'Aoi' } });
      assert.equal(service.memory.latestConversation(gene), null);
      assert.equal(service.memory.chatActivity(gene, () => 'day').first, null, 'what you said to someone else is not the first day with her');
      await service.context('gene', provider, 'GENE');
      assert.notEqual(service.conversationId, STAGE_CONVERSATION);
      const before = Date.now();
      await say(service, 'g1', '第一句');
      const activity = service.memory.chatActivity(gene, () => 'day');
      assert.ok(activity.first! >= before); assert.deepEqual([...activity.rounds], [['day', 1]]);
    });
  });
});

test('talk stored in the stage conversation before the repair is found again as her talk, apart from the stage lines', async () => {
  await inFolder(async directory => {
    await appRun(directory, async service => {
      await service.context('gene', provider, 'GENE'); await say(service, 'g1', '存错地方的话');
    });
    // What the old build left behind: an ordinary record under the stage's conversation id.
    const file = path.join(directory, 'memories.jsonl'), stored = await readFile(file, 'utf8'), id = /"conversationId":"([^"]+)"/u.exec(stored)![1];
    await writeFile(file, stored.replaceAll(`"conversationId":"${id}"`, `"conversationId":"${STAGE_CONVERSATION}"`));
    await appRun(directory, async service => {
      await service.memory.appendStageLine(gene, { id: 'heard-1', text: '台上听见的', at: Date.now() + LATER, role: 'assistant', by: { characterId: 'aoi', name: 'Aoi' } });
      await service.context('aoi', provider, 'AOI'); await service.context('gene', provider, 'GENE');
      assert.equal(service.conversationId, STAGE_TALK_CONVERSATION);
      assert.deepEqual(words(service), ['存错地方的话', '嗯。']);
      assert.equal(service.memory.chatWindowSource(gene).filter(line => line.stage).length, 1, 'the stage line itself stays one');
    });
  });
});
