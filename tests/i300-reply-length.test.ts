// I-300 (handbook/ideas.md): how long she speaks is hers. No fixed length rule in her prompts; each turn one line of plain numbers about
// how long the last few messages were; in a call "first sentence very short" is only for the first sentence and she is never fully silent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { buildCompanionPersona, conversationReplyInstruction } from '../electron/brain/conversation-context';
import { SPEAK_ONLY_REPLY_INSTRUCTION } from '../electron/brain/speak-only/rules';
import { gapLine, gapWords, lengthInChars, lengthInSentences, recentLengthLine } from '../shared/brain/recent-length';
import { speechBeatSentence } from '../shared/behaviors/speech-beats/choose';
import { VOICE_CALL_SPOKEN_STYLE } from '../shared/voice/voice-call';

const provider = { kind: 'claude' as const, baseUrl: 'https://i300.invalid/v1', model: 'fixture' };
const say = (role: 'user' | 'assistant', content: string) => ({ role, content });
const LINE = /^最近几条的长度/u;

test('the line is numbers: characters of both sides, oldest first, her sentences; nothing without enough chat', () => {
  assert.equal(recentLengthLine([]), '');
  assert.equal(recentLengthLine([say('user', '你好'), say('assistant', '嗯，你好呀。')]), '', 'one turn says nothing about the rhythm');
  const line = recentLengthLine([say('user', '你好'), say('assistant', '嗯。'), say('user', '今天 过得 怎么样'), say('assistant', '还不错。你呢？我去散步了。')]);
  assert.match(line, LINE);
  assert.ok(line.includes('用户 2、7；你 2、13（约 1、3 句）'), line);
  assert.ok(line.length < 100, 'tiny: it costs prompt tokens and first-word time');
  for (const rule of ['要短', '要长', '不要超过', '尽量', '请', '必须']) assert.ok(!line.includes(rule), `information, not a rule: ${rule}`);
  assert.equal(lengthInChars(' a b\n c '), 3);
  assert.equal(lengthInSentences('   '), 0);
  assert.equal(lengthInSentences('嗯'), 1);
});

test('density: the gaps between the user\'s messages, rounded, in plain words; nothing with one time; no rule words', () => {
  assert.equal(gapWords(8_400), '8 秒'); assert.equal(gapWords(120_000), '2 分钟'); assert.equal(gapWords(3 * 3600_000), '3 小时');
  assert.equal(gapLine([1000]), '');
  const line = gapLine([0, 8_000, 48_000, 228_000]);
  assert.ok(line.includes('8 秒、40 秒、3 分钟'), line);
  assert.equal(gapLine(Array.from({ length: 9 }, (_, i) => i * 60_000)).split('、').length, 4, 'the last four gaps');
  for (const rule of ['要短', '要长', '不要', '尽量', '请']) assert.ok(!line.includes(rule), rule);
  const turns = [say('user', '你好'), say('assistant', '嗯。'), say('user', '在吗'), say('assistant', '在。')];
  assert.ok(recentLengthLine(turns, [0, 5_000, 65_000]).endsWith('用户几条消息之间隔了（由旧到新，含刚发的这条）：5 秒、60 秒。'));
  assert.ok(!recentLengthLine(turns).includes('隔了'), 'no times: the numbers as before');
});

test('only the last four turns count; the oldest drop out', () => {
  const turns = Array.from({ length: 6 }, (_, index) => [say('user', 'a'.repeat(index + 1)), say('assistant', 'b'.repeat(10 * (index + 1)))]).flat();
  assert.ok(recentLengthLine(turns).includes('用户 3、4、5、6；你 30、40、50、60'));
});

test('text: no fixed one-sentence-a-paragraph guidance, no number in the length wording, the length is hers', () => {
  for (const text of [conversationReplyInstruction, SPEAK_ONLY_REPLY_INSTRUCTION]) {
    assert.ok(!text.includes('每段一句'), text);
    assert.ok(text.includes('自己定') && text.includes('没有长度要求'), text);
    assert.doesNotMatch(text, /[0-9一二三四五六七八九十]+\s*(个字|字以内|句话|句以内)|不超过|最多/u, 'no length formula');
  }
  const persona = buildCompanionPersona({ persona: 'P', stateContext: '', memories: [], protocolInstruction: 'PROTO', recentLength: '最近几条的长度：x' });
  assert.ok(persona.indexOf('最近几条的长度') < persona.indexOf(conversationReplyInstruction), 'the numbers stand next to her pace sentence');
  assert.equal(buildCompanionPersona({ persona: 'P', stateContext: '', memories: [], protocolInstruction: 'PROTO' }), buildCompanionPersona({ persona: 'P', stateContext: '', memories: [], protocolInstruction: 'PROTO', recentLength: '' }), 'no line: the prompt as before');
});

test('call: the first sentence is short and only the first; the rest is hers; never fully silent; no fixed short-sentence rule', () => {
  const style = VOICE_CALL_SPOKEN_STYLE;
  assert.match(style, /第一句特别短/u);
  assert.doesNotMatch(style, /每句都(要)?(特别)?短|用短的口语句子/u, 'no rule that every sentence is short');
  // I-309 B7: what a call is like, not how long to talk; no "stop after one thought".
  assert.match(style, /也能插话/u);
  assert.doesNotMatch(style, /停下|一来一回|照常讲|记不住/u);
  assert.match(style, /很快听到你开口/u, 'why the first sentence is short');
  assert.match(style, /整条多长由你自己定/u);
  assert.ok(!style.includes('用短的口语句子'), 'the hard rule is gone');
  assert.match(style, /不会完全不出声，最少也回一声“嗯”/u);
  assert.match(style, /用声音和你说话/u);
  assert.doesNotMatch(style, /电话|听不到|看不到|无法/u, 'never invites "I cannot hear you" (docs/claude/2026-11-12-i091-experiment-1.md)');
  assert.match(speechBeatSentence(undefined, true), /每条回复都要说出声来，哪怕只是一声“嗯”/u);
  assert.doesNotMatch(speechBeatSentence(undefined, true), /只用表情回应更自然/u, 'in text she may answer with an expression alone; in a call she may not');
  assert.match(speechBeatSentence(undefined, false), /只用表情回应更自然/u);
});

test('real service: the numbers ride with typed and spoken turns, not with a visitor, and nothing is stored for them', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i300-')), service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', provider, '原创测试角色');
    const turns: Array<[string, string]> = [['你好', '嗯。'], ['今天怎么样', '还不错，我去散步了。'], ['真好', '是呀。']];
    let first = '';
    for (const [index, [user, reply]] of turns.entries()) {
      const turn = await service.begin(`t${index}`, user, 'Gene', () => {});
      if (index === 0) first = turn.persona;
      turn.push('delta', reply); await turn.finish('complete');
    }
    assert.ok(!first.includes('最近几条的长度'), 'the first turn: nothing to read');
    const typed = await service.begin('t3', '再说一个', 'Gene', () => {});
    assert.ok(typed.persona.includes('用户 2、5、2；你 2、10、3（约 1、1、1 句）'), typed.persona.slice(-600));
    assert.match(typed.persona, /用户几条消息之间隔了（由旧到新，含刚发的这条）：\d+ 秒、\d+ 秒、\d+ 秒。/u, 'times come from the records');
    typed.push('delta', '好。'); await typed.finish('complete');
    const visitor = await service.begin('v1', '我是别人', 'Gene', () => {}, { speaker: 'visitor' });
    assert.ok(!visitor.persona.includes('最近几条的长度'), 'a visitor is not the user: nothing of the chat between them');
    visitor.push('delta', '你好。'); await visitor.finish('complete');
    const group = await service.beginVoiceGroup('c1', '讲个故事吧', 'Gene');
    const leg = await group.beginLeg({ replyId: 'c1-leg', groupId: 'c1', epoch: 'fixture', kind: 'initial', merged: false, inputText: '讲个故事吧', priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: '讲个故事吧', segments: [] }, () => {});
    assert.match(leg.persona, /最近几条的长度（字数，由旧到新，只是供你自己掂量的数字）：用户 /u, 'the call carries it too');
    assert.ok(!leg.persona.includes('每段一句'));
    await leg.finish('stopped'); await group.settle({ groupId: 'c1', epoch: 'fixture', lastSeq: 1, canonicalUserText: '讲个故事吧', status: 'partial', appraisalReplyId: 'c1-leg', unsentSequences: [] }).catch(() => {});
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});
