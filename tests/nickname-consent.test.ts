/**
 * What she calls the user (firstweek-1/2/3, docs/claude/2026-12-26-read2-address.md): a yes only answers the question while it is
 * still the last thing she said; a yes with a tone word is a yes; a name said in a call is noted as a typed one is.
 * Synthetic names, temp folders, a scripted small model.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { ModuleRouter } from '../electron/brain/module-router/router';
import { RelationshipHost } from '../electron/memory/relationship/host';
import { createNicknameRoute } from '../electron/memory/relationship/nickname-route';
import { NICKNAME_ASK_INSTRUCTION, classifyNicknameReply } from '../shared/memory/relationship';
import { wiringOption } from './helpers/wiring-source';
import { steadyClock } from './helpers/steady-clock';
import { until } from './helpers/until';

steadyClock();

const provider = { kind: 'claude' as const, baseUrl: 'https://nicknames.invalid/v1', model: 'fixture' };
const NAME = '小满', TAIL = { context: 'neutral', delta: {}, confidence: 0.9, reason: '测试' };

async function withDirectory(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-consent-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

test('a yes with a tone word or a friendly face is a yes; anything more than that is still not', () => {
  for (const yes of ['好哦', '好喔', '好嘞', '好的呀', '可以哦', '好呀😊', '好的～😄', '嗯嗯呐', '行啦', '好哦！', 'ok～', '好👌🏻', '好的👍🏽']) assert.equal(classifyNicknameReply(yes), 'affirm', yes);
  for (const no of ['不啦', '不要哦', '算了啦', '别啊']) assert.equal(classifyNicknameReply(no), 'refuse', no);
  for (const other of ['好累啊', '好饿哦', '好吗', '好哦？', '好😒', '好🙅', '哦', '啊', '😊', '好的不过换一个', '可以才怪哦']) assert.equal(classifyNicknameReply(other), 'unknown', other);
});

test('a yes long after the question saves nothing', () => withDirectory(async directory => {
  const clock = { now: Date.UTC(2026, 9, 1, 4) };
  const host = new RelationshipHost({ directory, now: () => clock.now, developerMode: () => false });
  await host.ensure('gene');
  host.captureNicknameAsk('gene', 'c1', NAME, 't1');
  clock.now += 2 * 60_000;
  assert.equal(await host.resolveNickname('gene', 'c1', '好'), 'saved', 'two minutes later it is still the answer');
  host.captureNicknameAsk('gene', 'c1', '阿棠', 't2');
  clock.now += 24 * 3600_000;
  assert.notEqual(await host.resolveNickname('gene', 'c1', '嗯'), 'saved');
  assert.equal(host.nickname('gene'), NAME);
  await host.flush();
}));

class Fixture {
  seen = 0;
  constructor(readonly service: CompanionService) {}
  async typed(text: string, tail: Record<string, unknown> = {}) {
    const turn = await this.service.begin(`t${++this.seen}`, text, 'Gene', () => {});
    const marker = turn.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
    turn.push('delta', `好的。\n${marker}${JSON.stringify({ ...TAIL, ...tail })}${marker.replace('<', '</')}`);
    await turn.finish('complete'); await this.service.relationship.flush();
    return turn;
  }
  /** One exchange, then replies until the one that may ask (two rounds of the day). */
  async asked() {
    let turn = await this.typed('你好', { nick: NAME });
    while (!turn.persona.includes(NICKNAME_ASK_INSTRUCTION) && this.seen < 8) turn = await this.typed('今天天气不错', { nick: NAME });
    assert.ok((await this.service.relationship.snapshot('gene')).nicknameAsked, `she asked (${turn.persona.length})`);
  }
  /** A call reply the user cuts while she is saying it: what she had said stays in the chat. */
  async cut(text: string) {
    const id = `v${++this.seen}`, group = await this.service.beginVoiceGroup(id, text, 'Gene');
    const leg = await group.beginLeg({ replyId: `${id}-leg`, groupId: id, epoch: 'fixture', kind: 'initial', merged: false, inputText: text, priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: text, segments: [] }, () => {});
    leg.push('那我以后就这样叫你啦。\n');
    await group.finish('stopped');
    await this.service.relationship.flush();
  }
  async call(text: string, more?: string, options: { speaker?: 'visitor' } = {}) {
    const id = `v${++this.seen}`, group = await this.service.beginVoiceGroup(id, text, 'Gene', options);
    const all = more ? `${text}\n${more}` : text;
    if (more) await group.extend(all);
    const leg = await group.beginLeg({ replyId: `${id}-leg`, groupId: id, epoch: 'fixture', kind: 'initial', merged: false, inputText: all, priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: all, segments: [] }, () => {});
    const marker = leg.persona.match(/<sh-state-[a-f0-9]+>/u)![0];
    leg.push(`好。\n${marker}${JSON.stringify(TAIL)}${marker.replace('<', '</')}`);
    await leg.finish('complete');
    await group.settle({ groupId: id, epoch: 'fixture', lastSeq: 1, canonicalUserText: all, status: 'complete', appraisalReplyId: `${id}-leg`, unsentSequences: [] });
    await this.service.relationship.flush();
  }
}
const withService = (run: (f: Fixture) => Promise<void>) => withDirectory(async directory => {
  const service = new CompanionService(directory, () => {});
  try { await service.load(); await service.context('gene', provider, 'Gene'); await run(new Fixture(service)); }
  finally { await service.flush().catch(() => {}); }
});
const nickname = async (f: Fixture) => (await f.service.relationship.snapshot('gene')).nickname ?? null;

test('the next typed yes still saves it; after she said something else on her own it does not', async () => {
  await withService(async f => {
    await f.asked(); await f.typed('好哦');
    assert.equal(await nickname(f), NAME);
  });
  await withService(async f => {
    await f.asked();
    const at = Date.now(), id = 'own-line';
    await f.service.memory.appendInitiative(f.service.currentScope(), { id, text: '要不要喝口水？', at, origin: { kind: 'proactive', id, at, sources: ['greeting'], labels: ['问候'] } });
    await f.typed('好');
    assert.equal(await nickname(f), null);
  });
});

test('a yes said in a call answers her question; other words in a call drop it', async () => {
  await withService(async f => {
    await f.asked(); await f.call('好的呀。');
    assert.equal(await nickname(f), NAME);
  });
  await withService(async f => {
    await f.asked(); await f.call('帮我看看几点了'); await f.typed('嗯');
    assert.equal(await nickname(f), null);
  });
  await withService(async f => {
    await f.asked(); await f.call('好', '才怪');
    assert.equal(await nickname(f), null, 'the words added after a pause count too');
  });
});

test('a yes said in a call counts when her reply to it is cut off', () => withService(async f => {
  await f.asked(); await f.cut('好呀');
  assert.equal(await nickname(f), NAME);
}));

/** The app's small-model router and nickname route; the model answers "call me" messages only. */
function routed(f: Fixture) {
  const prompts: string[] = [];
  const router = new ModuleRouter({ available: () => true, developerMode: () => false, knobs: { startDelayMs: 0 },
    ask: async prompt => { prompts.push(prompt); return JSON.stringify({ called: prompt.includes('叫我阿蓝') ? [{ module: 'nickname-user', confidence: 0.9, name: '阿蓝' }] : [] }); } });
  f.service.setNicknameRoute(createNicknameRoute({ verdict: (id, module) => router.verdict(id, module), relationship: f.service.relationship }));
  f.service.relationship.hearsWith(router);
  return { router, prompts };
}
test('「以后叫我…」 said in a call is noted like a typed one, also when it comes after a pause', async () => {
  for (const [text, more] of [['以后叫我阿蓝'], ['跟你说件事', '以后叫我阿蓝']] as const) await withService(async f => {
    const { router, prompts } = routed(f);
    await f.call(text, more);
    await until(async () => await nickname(f) !== null, 'the name said in the call is noted');
    assert.equal(await nickname(f), '阿蓝');
    assert.ok(prompts.length >= 1);
    router.dispose();
  });
});

test('a call turn without such words asks no small model; a visitor\'s words in a call change nothing', () => withService(async f => {
  const { router, prompts } = routed(f);
  await f.call('路边那块石头好大'); // another module's words: a call has nobody to use that verdict
  await f.asked();
  await f.call('好', undefined, { speaker: 'visitor' });
  await f.call('以后叫我阿蓝', undefined, { speaker: 'visitor' });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(prompts.length, 0);
  assert.equal(await nickname(f), null);
  router.dispose();
}));

test('the app gives a call turn the small model: the voice wiring hands it over before the turn begins', () => {
  // Reads as text: 'electron/wiring/senses-voice-input-wiring.ts'.
  const order: unknown[] = [], router = { userTurn() {} };
  const needs = { moduleRouter: router, companion: { relationship: { hearsWith: (value: unknown) => { order.push(value); } }, beginVoiceGroup: () => { order.push('begin'); } } };
  const companion = new Function('needs', 'moodJudge', 'reactions', `return (${wiringOption('voiceHost', 'companion')});`)(needs, { host: { userText() {} } }, { userTurn() {} }) as () => { beginVoiceGroup(id: string, text: string): void };
  companion().beginVoiceGroup('v1', '以后叫我阿蓝');
  assert.deepEqual(order, [router, 'begin']);
});
