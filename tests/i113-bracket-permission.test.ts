// I-113: the feeding line and the line after looking or listening do not go through the action-mark filter, so a bracketed action
// she writes there is only shown (and, in her instrument voice, sounded): nothing on screen does it. Her prompts must not offer one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FEED_HOW_RELAXED, SENSE_LINE_TEXT_RELAXED } from '../shared/foundation/i139-texts';
import { feedLinePrompt, parseFeedLine, type FeedVerdict } from '../shared/senses/feed-recognition';
import { senseLinePrompt, type SenseNote } from '../shared/senses/sense-router';

const CAKE: FeedVerdict = { edible: true, name: '草莓蛋糕', category: '甜点', liking: '爱吃', summary: '一块草莓蛋糕' };
const NOT_FOOD: FeedVerdict = { edible: false, name: '', category: '不是吃的', liking: '不知道', summary: '不是吃的' };
const SEEN: SenseNote[] = [{ sense: 'screen', kind: 'seen', facts: '屏幕上是一张表格' }];
const OFF: SenseNote[] = [{ sense: 'camera', kind: 'off' }];
/** A permission for a bracketed action, or an example that has one. */
const OFFER = /括号动作|bracketed action|眼睛一亮|eyes light up|\{"text":"\s*[（(]/iu;

test('I-113: no prompt of her feeding line or her sensing line offers a bracketed action', () => {
  const feed = [CAKE, NOT_FOOD].flatMap(verdict => [false, true].map(relaxed => feedLinePrompt({ persona: '你是小桃。', verdict, relaxed })));
  const sense = [SEEN, OFF].flatMap(notes => [false, true].map(relaxed => senseLinePrompt({ persona: '你是小桃。', userText: '看看', reply: '好', notes, relaxed })));
  const english = [FEED_HOW_RELAXED.en, SENSE_LINE_TEXT_RELAXED.how(true, false, 'en'), SENSE_LINE_TEXT_RELAXED.how(false, true, 'en'), SENSE_LINE_TEXT_RELAXED.how(true, false, 'zh-CN')];
  for (const text of [...feed, ...sense, ...english]) assert.doesNotMatch(text, OFFER);
});

test('I-113: the feeding prompts still show her the answer shape, with an example that has no bracket', () => {
  for (const text of [feedLinePrompt({ persona: '你是小桃。', verdict: CAKE }), FEED_HOW_RELAXED.zh, FEED_HOW_RELAXED.en]) {
    const example = /\{"text":"[^"]+"\}/u.exec(text)?.[0];
    assert.ok(example, 'an example with words');
    assert.equal(parseFeedLine(example), (JSON.parse(example) as { text: string }).text);
    assert.doesNotMatch(example, /[（()）*]/u);
  }
});
