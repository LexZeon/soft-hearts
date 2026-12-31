// Round 3D (Codex T-1961, T-1962, taken over by Claude): the view of her mood the windows get names the conversation she is in, as an opaque key
// (electron/brain/conversation-key.ts, wired by electron/wiring/conversation-key-wiring.ts). The real CompanionService and its chat memory in a
// temporary folder: the key follows the conversation, not her mood token, and a new conversation (which keeps the token) is published again.
// Round 3E (DeepSeek c613 §2): the mood host stamps the key on every view it makes (electron/mood/view-scope.ts); while a change is under way
// the last key known stays (a view in the middle of a change never makes the windows leave the conversation and come back).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, type CompanionTurn } from '../electron/brain/companion';
import { ConversationKeys } from '../electron/brain/conversation-key';
import { wireConversationKey } from '../electron/wiring/conversation-key-wiring';
import type { ProviderConfig } from '../shared/foundation/settings';
import type { MoodView } from '../shared/mood';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GENE = '角色名称：Gene', AOI = '角色名称：小葵';

test('a key per character and conversation, opaque; while a change is under way the last one known', () => {
  let conversation: string | null = 'c-1', changing = false;
  const keys = new ConversationKeys({ conversationOf: () => conversation, changing: () => changing }, 'salt');
  const k1 = keys.keyOf('gene')!;
  assert.match(k1, /^[0-9a-f]{32}$/);
  assert.ok(!k1.includes('c-1'), 'never the conversation id itself');
  assert.equal(keys.keyOf('gene'), k1, 'the same conversation keeps its key');
  assert.notEqual(keys.keyOf('aoi'), k1, 'another character, another key');
  assert.notEqual(new ConversationKeys({ conversationOf: () => 'c-1', changing: () => false }, 'another run').keyOf('gene'), k1, 'a key of another run means nothing');
  changing = true; conversation = 'c-2';
  assert.equal(keys.keyOf('gene'), k1, 'under way: the last key known stays');
  assert.equal(keys.keyOf('never-seen'), null, 'under way and never known: none');
  changing = false;
  const k2 = keys.keyOf('gene');
  assert.ok(k2 && k2 !== k1, 'settled: the new conversation\'s key');
  conversation = null;
  assert.equal(keys.keyOf('gene'), null, 'she is in none now');
  changing = true;
  assert.equal(keys.keyOf('gene'), null, 'and none is remembered for her');
});

async function withService(run: (service: CompanionService, published: MoodView[]) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-3d-key-'));
  const published: MoodView[] = [];
  const service = new CompanionService(directory, view => { published.push(view); }); // as the mood publish sends it (initiative-publish-wiring.ts; the key is in the view: round 3E)
  try { await service.load(); wireConversationKey(service); await service.context('gene', provider, GENE); await run(service, published); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
function tail(turn: CompanionTurn, body: string): string {
  const opening = turn.persona.match(/<sh-state-[a-f0-9]+>/)?.[0];
  assert.ok(opening);
  return `${body}\n${opening}${JSON.stringify({ context: 'positive', delta: { O: 1 }, confidence: 0.8, reason: '聊天' })}${opening.replace('<', '</')}`;
}
async function say(service: CompanionService, id: string, persona: string): Promise<void> {
  const turn = await service.begin(id, '你好', persona, () => {});
  turn.push('delta', tail(turn, '嗯嗯。'));
  await turn.finish('complete');
}
const now = (service: CompanionService) => service.mood.get(); // as getMood answers a window

test('A → B → A and her card in place: a new token, the same conversation\'s key (Codex T-1961)', async () => {
  await withService(async (service, published) => {
    await say(service, 'g1', GENE);
    const first = now(service);
    assert.ok(first.conversation);
    published.length = 0;
    await service.context('aoi', provider, AOI);
    const inside = published.filter(v => v.characterId === 'aoi');
    assert.ok(inside.length >= 2, 'her views went out while switching');
    assert.equal(inside.slice(0, -1).every(v => v.conversation === undefined), true, 'inside the switch: no key (her conversation is not chosen yet, and none is known for her in this run)');
    assert.ok(inside.at(-1)!.conversation, 'once settled: her view goes out again, with her key');
    assert.notEqual(now(service).conversation, first.conversation);
    await service.context('gene', provider, GENE);
    const back = now(service);
    assert.notEqual(back.token, first.token, 'her mood token changed');
    assert.equal(back.conversation, first.conversation, 'the same conversation, the same key');
    assert.equal(published.at(-1)!.conversation, first.conversation, 'the windows were told');
    await service.context('gene', provider, GENE + '\n喜欢猫。'); // her card changed in place
    const inPlace = now(service);
    assert.notEqual(inPlace.token, back.token);
    assert.equal(inPlace.conversation, first.conversation);
  });
});

test('a new conversation keeps her token and gets another key, published again once it settled (Codex T-1962, the direct call)', async () => {
  await withService(async (service, published) => {
    await say(service, 'g1', GENE);
    const before = now(service);
    published.length = 0;
    const change = service.newConversation(); // called directly: nothing in a window was cleared
    assert.equal(now(service).conversation, before.conversation, 'while it is under way the last key known stays: nothing new until it settled (round 3E)');
    await change;
    const after = now(service);
    assert.equal(after.token, before.token, 'the token stays (so the window could not tell before round 3D)');
    assert.ok(after.conversation && after.conversation !== before.conversation, 'another key');
    assert.equal(published.at(-1)?.conversation, after.conversation, 'the windows got the new key without anything else changing');
    published.length = 0;
    await service.flush();
    await service.context('gene', provider, GENE); // the same scope again: no change of conversation
    assert.equal(published.filter(v => v.conversation !== undefined && v.conversation !== after.conversation).length, 0, 'nothing tells another conversation');
  });
});

// ---- round 4 (DeepSeek c614 §4): the same conversation has the same key for the whole run, a word said in it or not ----
test('away and back before the first message: the same conversation, the same key, on both sides (DeepSeek c614 §4)', async () => {
  await withService(async service => {
    const keys: Record<string, string> = {}, ids: Record<string, string> = {};
    const seen = (who: string, what: string) => {
      const view = now(service), id = service.conversationId;
      assert.equal(view.characterId, who); assert.ok(view.conversation);
      keys[who] ??= view.conversation; ids[who] ??= id;
      assert.equal(id, ids[who], `${what}: the conversation itself`); assert.equal(view.conversation, keys[who], `${what}: its key`);
    };
    seen('gene', 'the start of the run');
    await service.context('aoi', provider, AOI); seen('aoi', 'the first time with her');
    await service.context('gene', provider, GENE); seen('gene', 'back, nothing said');
    await service.context('aoi', provider, AOI); seen('aoi', 'and back again');
    await say(service, 'a1', AOI); seen('aoi', 'talking in it');
    await service.context('gene', provider, GENE); await say(service, 'g1', GENE); seen('gene', 'the first message joins it');
    await service.context('aoi', provider, AOI); seen('aoi', 'after a talk');
    await service.context('gene', provider, GENE); seen('gene', 'after a talk');
    // A new conversation is another one, and that one is hers from then on.
    await service.newConversation();
    const fresh = now(service).conversation;
    assert.notEqual(fresh, keys.gene);
    await service.context('aoi', provider, AOI); await service.context('gene', provider, GENE);
    assert.equal(now(service).conversation, fresh, 'the new one, before a word is said in it');
    // Another connection starts a new conversation (C2), and coming back to a character on it carries on that one, never the old connection's.
    const other = { ...provider, model: 'sonnet' };
    await service.context('gene', other, GENE); const there = now(service).conversation;
    assert.notEqual(there, fresh);
    await service.context('aoi', other, AOI); await service.context('gene', other, GENE);
    assert.equal(now(service).conversation, there);
  });
});

test('on the full-screen stage too: she sits down in the conversation she was in, and takes it with her (DeepSeek c614 §4)', async () => {
  await withService(async service => {
    const gene = service.conversationOf('gene');
    service.stage(['aoi']); const aoi = service.conversationOf('aoi');
    assert.ok(aoi && aoi !== gene);
    service.stage([]); assert.equal(service.conversationOf('aoi'), null, 'fixture: she left the stage');
    service.stage(['aoi']); assert.equal(service.conversationOf('aoi'), aoi, 'she comes back out: the same conversation');
    await service.context('aoi', provider, AOI); assert.equal(service.conversationOf('aoi'), aoi, 'she becomes the companion');
    service.stage(['gene']); assert.equal(service.conversationOf('gene'), gene, 'and the companion of before takes a seat');
  });
});

test('a later run: it starts fresh as before; one she has not been in yet shows her last talk, and going back keeps where you were', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-c614-run-'));
  const run = async (body: (service: CompanionService) => Promise<void>) => {
    const service = new CompanionService(directory, () => {});
    try { await service.load(); wireConversationKey(service); await body(service); } finally { await service.flush().catch(() => {}); }
  };
  try {
    let talked = '', aoi = '';
    await run(async service => {
      await service.context('gene', provider, GENE); await say(service, 'g1', GENE); talked = service.conversationId;
      await service.context('aoi', provider, AOI); await say(service, 'a1', AOI); aoi = service.conversationId;
    });
    await run(async service => {
      await service.context('gene', provider, GENE);
      const fresh = service.conversationId; assert.notEqual(fresh, talked, 'the first context of a run is a new conversation');
      await service.context('aoi', provider, AOI); assert.equal(service.conversationId, aoi, 'C2: the first switch to her shows where the two of them were');
      await service.context('gene', provider, GENE); assert.equal(service.conversationId, fresh, 'back to the conversation you left, not an older one');
    });
  } finally { await rm(directory, { recursive: true, force: true }); }
});
