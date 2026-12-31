// I-309 review: the facts stay true in the turns where the wording could make them false. On a visitor's turn (the face check) her line is
// 「……是别人……你不认识对方」, so 「对方」 in the other lines of that turn would name the stranger; and a turn may carry a picture the user
// sent while her own look's line is in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { specialDayHintLine } from '../shared/memory/special-day';
import { dayReadInnerLoopLine, dayReadLine, DAY_READS, DAY_REASONS } from '../shared/memory/day-read';
import { CARE_SENTENCE, selfLookHintLine, selfLookOpeningLine } from '../shared/initiative/self-look';
import { MOOD_WAYS, moodWordsText } from '../electron/mood/mood-words';
import { STRANGER_LINE } from '../shared/foundation/i139-texts';

test('no line that can share a visitor turn says 「对方」, which her visitor line gives to the stranger', () => {
  assert.match(STRANGER_LINE.zh, /对方/u);
  const lines = [specialDayHintLine('birthday', 'zh-CN', 2), specialDayHintLine('anniversary', 'zh-CN', 2), CARE_SENTENCE,
    selfLookHintLine('座位上没人', 0, true), selfLookOpeningLine('座位上没人', 0, true),
    ...DAY_READS.flatMap(read => DAY_REASONS.flatMap(reason => [dayReadLine({ read, reason, score: 1 }), dayReadInnerLoopLine({ read, reason, score: 1 })])),
    ...MOOD_WAYS.flatMap(way => [false, true].map(strong => moodWordsText([{ way, strong }], null)))];
  for (const line of lines) assert.doesNotMatch(line, /对方/u, line);
  assert.equal(specialDayHintLine('birthday', 'zh-CN', 2), '今天是用户的生日，用户自己告诉过你。今天带着这件事，你已经回复过 2 次。');
});

test('her own look never says the user sent no picture: this turn may carry one', () => {
  for (const line of [selfLookHintLine('在打字', 0), selfLookOpeningLine('在打字', 0)]) {
    assert.doesNotMatch(line, /没有发图片|没发图片/u, line);
    assert.match(line, /这一眼是你自己看的，不是用户发给你的图片。/u, line);
  }
});
