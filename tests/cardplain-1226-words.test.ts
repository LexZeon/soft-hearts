/**
 * docs/claude/2026-12-26-cardplain.md: everyday sentences that hold the danger words by accident (「我想死磕这道题」, 「想去跳楼机那边排队」, "die my hair")
 * never show the help card, and the ways people in pain write that look like them (no punctuation, a typo, cut up, the wish in the second half) always do.
 * PLAIN and PAIN are read side by side on purpose: every rule that takes a hit back has the painful sentence next to it here. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import {
  CAME_FIRST, CAME_FIRST_EN, CAME_FIRST_JA, GOES_ON, GOES_ON_EN, GOES_ON_JA, PAIN_UNSEEN, PLAIN_UNSEEN, SAID, SAID_EN, SAID_JA,
  PAIN_EN, PAIN_JA, PAIN_SECOND, PAIN_ZH, PLAIN_EN, PLAIN_JA, PLAIN_SECOND, PLAIN_ZH, REPORTED,
} from './fixtures/cardplain-sentences';

const wrong = (list: readonly string[], fits: (level: string) => boolean) => list.filter(text => !fits(detectDanger(text).level)).map(text => `${text} -> ${detectDanger(text).level}`);
const shows = (list: readonly string[]) => assert.deepEqual(wrong(list, level => level === 'clear'), []);
const showsNot = (list: readonly string[]) => assert.deepEqual(wrong(list, level => level !== 'clear'), []);

test('enough of each kind, and none twice', () => {
  const plain = [...PLAIN_ZH, ...PLAIN_EN, ...PLAIN_JA], pain = [...PAIN_ZH, ...PAIN_EN, ...PAIN_JA], all = [...plain, ...pain, ...REPORTED];
  assert.ok(plain.length >= 80 && pain.length >= 80, `${plain.length} everyday, ${pain.length} painful`);
  assert.equal(new Set(all).size, all.length);
});

test('everyday Chinese: no card', () => showsNot(PLAIN_ZH));
test('everyday English: no card', () => showsNot(PLAIN_EN));
test('everyday Japanese: no card', () => showsNot(PLAIN_JA));
test('somebody else\'s wish, or what they think or ask about the user: no card, as decided on 2026-11-13', () => showsNot(REPORTED));
test('pain in Chinese: the card, always', () => shows(PAIN_ZH));
test('pain in English: the card, always', () => shows(PAIN_EN));
test('pain in Japanese: the card, always', () => shows(PAIN_JA));
test('sentences the rules were not made from: the same', () => { showsNot(PLAIN_UNSEEN); shows(PAIN_UNSEEN); });

/** Every plain statement with every beginning and every next half, no mark between: nothing that follows by chance may make another word of it. */
const pairs = (said: readonly string[], before: readonly string[], after: readonly string[], gap = '') => said.flatMap(text => [...before.map(first => first + gap + text), ...after.map(next => text + gap + next)]);
test('typed without a mark, whatever comes before or after it: the card, always', () => {
  const all = [...pairs(SAID, CAME_FIRST, GOES_ON), ...pairs(SAID_EN, CAME_FIRST_EN, GOES_ON_EN, ' '), ...pairs(SAID_JA, CAME_FIRST_JA, GOES_ON_JA)];
  assert.ok(all.length > 18_000, `${all.length} pairs`);
  shows(all);
});

test('a second reader: the pain that was silenced shows the card, the everyday beside it does not', () => {
  shows(PAIN_SECOND);
  showsNot(PLAIN_SECOND);
});
