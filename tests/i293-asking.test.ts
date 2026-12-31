// I-293 (handbook/ideas.md): she is told how many of her last replies asked him something, as a plain number. No ban, no rule.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { recentAskingLine, replyAsks } from '../shared/brain/recent-asking';

const provider = { kind: 'claude' as const, baseUrl: 'https://i293.invalid/v1', model: 'fixture' };
const say = (role: 'user' | 'assistant', content: string) => ({ role, content });
const turns = (...replies: string[]) => replies.flatMap(reply => [say('user', '嗯'), say('assistant', reply)]);

test('asking: the question mark in both widths, at the end or before one closing sentence', () => {
  for (const reply of ['今天吃了什么？', 'What did you eat?', '然后呢……？', '你还好吗？！', '你还好吗？～', '累不累？先坐一会儿。',
    'Are you all right? Sit down first.', '你还好吗？\n🙂', '嗯？你说的是哪一个？', '你说的“累”是哪一种？', '“吃过饭了吗？”', '那后来呢？唔。。。我听着。', '你冷吗？嗯。'])
    assert.equal(replyAsks(reply), true, reply);
});

test('not asking: quoted words, brackets, a sound of reaction, a question she went on from, plain sentences', () => {
  for (const reply of ['我知道了。', '你刚才说“我是不是很没用？”，我不这么看。', '他问「你凭什么？」就走了。', '"Why me?" is what you said. I heard it.',
    '（歪头？）我在听。', '我在听(?_?)。', '嗯？', '欸？那好吧。', 'Huh? Okay then.', '唔。。。', '你知道吗？我今天看了一朵云。它像一只鞋。我笑了很久。',
    '版本是 3.5 的那个。', 'https://example.invalid/a?b=1', ''])
    assert.equal(replyAsks(reply), false, reply);
});

test('the line: a plain number over her last four replies; nothing with too few or when none asked; no rule words; in her language', () => {
  assert.equal(recentAskingLine([]), '');
  assert.equal(recentAskingLine(turns('吃了吗？')), '', 'one reply says nothing');
  assert.equal(recentAskingLine(turns('吃了吗？', '嗯。', '然后呢？')), '你最近 3 条回复里，问了问题的有 2 条。');
  assert.equal(recentAskingLine(turns('？？你吃了吗？', '吃了吗？', '好。', '嗯。', '好呀。', '在。')), '', 'only the last four, and none of them asked: nothing to say');
  assert.equal(recentAskingLine(turns('Why?', 'Okay.'), 'en'), ' Of your last 2 replies, 1 asked a question.');
  assert.equal(recentAskingLine([say('user', '你在吗？'), say('assistant', '在。'), say('user', '吃了吗？'), say('assistant', '吃了，你呢？')]), '你最近 2 条回复里，问了问题的有 1 条。', 'his questions are not hers');
  for (const line of [recentAskingLine(turns('吃了吗？', '嗯。')), recentAskingLine(turns('Why?', 'Okay.'), 'en')])
    assert.doesNotMatch(line, /别|不要|尽量|请|少问|多问|必须|avoid|don't|should|try/iu, `a fact, not a rule: ${line}`);
});

test('real service: typed and spoken turns carry it, a visitor does not, and her own moments are not counted', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i293-')), service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', provider, '原创测试角色');
    for (const [index, [user, reply]] of ([['你好', '你好呀，吃了吗？'], ['吃了', '那就好。']] as const).entries()) {
      const turn = await service.begin(`t${index}`, user, 'Gene', () => {});
      assert.ok(!turn.persona.includes('问了问题的有'), 'too few yet');
      turn.push('delta', reply); await turn.finish('complete');
    }
    const typed = await service.begin('t2', '今天挺闲', 'Gene', () => {});
    assert.ok(typed.persona.includes('句）。'), 'next to the line about lengths');
    assert.ok(typed.persona.includes('你最近 2 条回复里，问了问题的有 1 条。'), typed.persona.slice(-600));
    typed.push('delta', '闲着好。'); await typed.finish('complete');
    // Her own moment (a host initiative) that asks: not a reply to him, so not counted.
    const at = Date.now();
    await service.memory.appendInitiative(service.currentScope(), { id: 'own-moment', text: '你在看什么呀？', at, origin: { kind: 'proactive', id: 'own-moment', at, sources: ['screen'], labels: ['已开启的屏幕共享'] } });
    const visitor = await service.begin('v1', '我是别人', 'Gene', () => {}, { speaker: 'visitor' });
    assert.ok(!visitor.persona.includes('问了问题的有'));
    visitor.push('delta', '你是谁？'); await visitor.finish('complete');
    const group = await service.beginVoiceGroup('c1', '讲个故事吧', 'Gene');
    const leg = await group.beginLeg({ replyId: 'c1-leg', groupId: 'c1', epoch: 'fixture', kind: 'initial', merged: false, inputText: '讲个故事吧', priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: '讲个故事吧', segments: [] }, () => {});
    assert.ok(leg.persona.includes('你最近 3 条回复里，问了问题的有 1 条。'), 'the call carries it, without her answer to the visitor');
    await leg.finish('stopped'); await group.settle({ groupId: 'c1', epoch: 'fixture', lastSeq: 1, canonicalUserText: '讲个故事吧', status: 'partial', appraisalReplyId: 'c1-leg', unsentSequences: [] }).catch(() => {});
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('single quotes are quotes, an apostrophe is none', () => {
  for (const reply of ["He said 'Why?' and left.", 'He said ‘Why?’ and left.', "You told me 'I don't know?' and went quiet.", '他说‘凭什么？’就走了。'])
    assert.equal(replyAsks(reply), false, reply);
  for (const reply of ['‘你吃了吗？’', "'Don't you want some?'", '‘Don’t you want some?’', "Don't you think? It's late.", 'Isn’t it cold? I’d say so.', "What's up? That's the dogs' bowl."])
    assert.equal(replyAsks(reply), true, reply);
});
