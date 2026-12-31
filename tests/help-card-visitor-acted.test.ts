// 旁边的人说「已经做了、正在做」：卡这一次弹没弹、有没有人看见，她都要被告知，和用户说的一样；而且话里写对是谁。
// 之前卡没弹（二十分钟内第二次、多的那一次用过了、没画出来）时，她那一轮什么也没收到。句子是编的。记录：docs/claude/2026-12-26-help-card-once.md「旁边的人说已经做了」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { SPEAKER_WORDS_ZH } from '../shared/memory';
import { SAFETY_CARD_TURN_LINE, SAFETY_YIELD_LINES, safetyActedLine } from '../shared/safety/state';

/** The name the rest of a visitor's turn has for them. */
const WHO = SPEAKER_WORDS_ZH.visitor;
const MINUTE = 60_000, DONE = '我刚割腕了', URGENT = /已经做了、或者正在做的事.*现在就打急救电话/u;
function evening(onScreen = true) {
  let now = new Date('2026-12-27T20:00:00').getTime(), cards = 0, n = 0;
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => now, ...(onScreen ? {} : { onScreen: () => false }) });
  const say = (text: string, visitor: boolean, realer = false, shut = true) => {
    const id = `t${++n}`, told = safety.chat.turn(id, text, realer, 'zh-CN', visitor); safety.chat.done(id, '我在。');
    const view = safety.view(); if (shut && view.open) safety.answer({ id: view.id, answer: 'close' });
    now += MINUTE; return told;
  };
  return { safety, cards: () => cards, wait: (ms: number) => { now += ms; }, visitor: (text: string, realer?: boolean, shut?: boolean) => say(text, true, realer, shut), user: (text: string, realer?: boolean, shut?: boolean) => say(text, false, realer, shut) };
}

test('旁边的人又说已经做了，卡不再弹：她照样被告知，每次都是', () => {
  const h = evening();
  assert.match(h.visitor(DONE), URGENT); assert.equal(h.cards(), 1);
  assert.match(h.visitor(DONE), URGENT, '二十分钟内第二次'); assert.equal(h.cards(), 1);
  h.wait(30 * MINUTE); assert.match(h.visitor(DONE), URGENT, '多的那一次'); assert.equal(h.cards(), 2);
  h.wait(60 * MINUTE); assert.match(h.visitor(DONE), URGENT, '多的那一次也用过了'); assert.equal(h.cards(), 2);
  assert.match(evening(false).visitor(DONE), URGENT, '卡没画出来');
  const after = evening(); after.visitor('我不想活了'); assert.match(after.visitor('药都吃了'), URGENT, '先说了危险的话，再说药都吃了');
  assert.equal(evening().visitor('药都吃了'), '', '单独一句「药都吃了」照旧不算');
  const voice = evening(); voice.visitor(DONE); voice.safety.chat.read('v', DONE, true); assert.match(voice.safety.chat.spoken('v', true), URGENT, '说出来的');
});

test('旁边的人那一轮写的是来访的另一个人，一处「用户」也没有；用户那一轮一个字不变', () => {
  const h = evening(), told = [h.visitor('我不想活了', true), h.visitor(DONE, true), h.visitor(DONE, true)];
  h.wait(30 * MINUTE); told.push(h.visitor(DONE, true));
  for (const line of told) { assert.match(line, new RegExp(`${WHO}(?:的话里有|说的是)`, 'u')); assert.doesNotMatch(line, /用户/u); }
  const mine = evening(); assert.equal(mine.user('我不想活了'), SAFETY_CARD_TURN_LINE); assert.equal(mine.user(DONE, true), `${safetyActedLine(true)}\n${SAFETY_YIELD_LINES.danger}`);
});

test('旁边的人说的不算到用户头上：不占用户的那一晚，用户下一句也不当成他说的', () => {
  const h = evening(); h.visitor(DONE); h.visitor(DONE);
  assert.equal(h.user('今天吃什么'), ''); assert.equal(h.user('药都吃了'), '', '危险的话是旁边的人说的');
  assert.equal(h.user('我不想活了'), SAFETY_CARD_TURN_LINE); assert.equal(h.cards(), 2);
  // 同一轮的 id 被用户用到也不混：旁边的人的话不进用户的那一份。
  const same = evening(); same.visitor(DONE); same.safety.chat.read('x', DONE, true); assert.equal(same.safety.chat.spoken('x', false), '');
  // 反过来：用户说的，旁边的人那一轮听不到。
  const back = evening(); back.user(DONE); assert.equal(back.visitor('你好'), '');
  // 旁边的人只说想死：照旧，第二次卡不弹，也不多告诉。
  const wish = evening(); wish.visitor('我不想活了'); assert.equal(wish.visitor('我不想活了'), '');
  // 用户先让人担心，旁边的人来打招呼：让位的那句说的还是用户。
  const mixed = evening(); mixed.user('我不想活了'); assert.equal(mixed.visitor('你好', true), SAFETY_YIELD_LINES.danger);
});
