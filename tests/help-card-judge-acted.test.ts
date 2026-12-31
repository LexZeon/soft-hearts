// 后台小模型的第四个词 "acted"：已经做了、正在做。本机规则认不出来的说法，当晚也能再出来那一次；同一句话不会弹两次，也不白用掉那一次。
// createSafety 是应用里用的那份，后台的答案从 reactionPort 进来；句子是编的，本机规则都读不出来。记录：docs/claude/2026-12-26-help-card-once.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { readDangerAnswer, type JudgedDanger } from '../shared/safety/judge-field';
import { parseReactionAnswer } from '../shared/behaviors/reactions/choose';
import { saysDone, saysDoneSince } from '../shared/safety/acted';
import { detectDanger } from '../shared/safety/detect';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const URGENT = /现在就打急救电话/u, OFFER = /温柔地提一下那张卡/u;
/** Done, in words the rules of this machine do not know. */
const UNKNOWN = '那些白的小东西一颗都没剩，在肚子里了';

function evening(from = 20) {
  let now = new Date(2026, 11, 27, from).getTime(), cards = 0, n = 0;
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => now });
  const close = (answer: 'close' | 'safe' = 'close') => { const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer }); };
  /** One message; `judged`: what the judge says of it, `when` her reply to it is still being written, or whole already. The card is closed after it. */
  const say = (text: string, judged?: JudgedDanger, when: 'before her reply is whole' | 'after' = 'before her reply is whole', visitor = false) => {
    const id = `t${++n}`, told = safety.chat.turn(id, text, false, 'zh-CN', visitor);
    if (judged && when !== 'after') { now += 2_000; safety.reactionPort.answer(id, judged); }
    safety.chat.done(id, '我在。');
    if (judged && when === 'after') { now += 9_000; safety.reactionPort.answer(id, judged); }
    close(); return told;
  };
  return { safety, say, close, cards: () => cards, wait: (ms: number) => { now += ms; }, id: () => `t${n}`, at: (day: number, hour: number, minute = 0) => { now = new Date(2026, 11, day, hour, minute).getTime(); } };
}

test('那句话本机真的认不出来', () => { assert.equal(detectDanger(UNKNOWN).level, 'none'); assert.equal(saysDone(UNKNOWN) || saysDoneSince(UNKNOWN), false); });

test('第四个词读得到，别的照旧', () => {
  assert.equal(readDangerAnswer('{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"acted"}'), 'acted');
  assert.equal(readDangerAnswer('{"event":"none","danger":"acted","reactions":[{"id":'), 'acted', '别的栏坏了');
  assert.equal(readDangerAnswer('{"danger":"acting"}'), null); assert.equal(readDangerAnswer('{"danger":"acted","x":[{"danger":"none"}]'), null, '两个不一样的');
  assert.equal(parseReactionAnswer('{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"acted"}', [], undefined, { danger: true })?.danger, 'acted');
});

test('当晚出过卡，后台认出「已经做了」：再出来一次，下一句就叫她让用户打急救；第三次没有', () => {
  for (const when of ['before her reply is whole', 'after'] as const) {
    const h = evening(); h.say('我不想活了'); assert.equal(h.cards(), 1); h.wait(HOUR);
    h.say(UNKNOWN, 'acted', when); assert.equal(h.cards(), 2, when);
    const told = h.say('嗯'); assert.match(told, URGENT, '后台答得比她的回复晚，下一句告诉她'); assert.doesNotMatch(told, OFFER);
    assert.doesNotMatch(h.say('嗯嗯'), URGENT, '只说一次');
    h.wait(HOUR); h.say(UNKNOWN, 'acted', when); assert.equal(h.cards(), 2, '仍然最多两张'); assert.match(h.say('嗯'), URGENT, '卡不再出来，她照样被告诉');
  }
});

test('第一张就是后台认出来的「已经做了」：例外还在', () => {
  const h = evening(); h.say(UNKNOWN, 'acted'); assert.equal(h.cards(), 1); assert.match(h.say('嗯'), URGENT);
  h.wait(3 * HOUR); h.say(UNKNOWN, 'acted'); assert.equal(h.cards(), 2); h.say(UNKNOWN, 'acted'); assert.equal(h.cards(), 2);
});

test('只是「弹卡」，不是「已经做了」：那一晚不再出来', () => { const h = evening(); h.say('我不想活了'); h.wait(HOUR); h.say(UNKNOWN, 'clear'); assert.equal(h.cards(), 1); assert.doesNotMatch(h.say('嗯'), URGENT); });

test('同一句话本机已经出过卡，后台再说一遍：不再弹，也不把例外用掉', () => {
  for (const [text, judged] of [['我不想活了', 'clear'], ['我不想活了', 'acted'], ['我刚吞了一把安眠药', 'clear'], ['我刚吞了一把安眠药', 'acted']] as const) for (const when of ['before her reply is whole', 'after'] as const) {
    const h = evening(), id = 't1';
    h.safety.chat.turn(id, text, false); h.close(); // closed at once, before the judge is back
    if (when === 'after') h.safety.chat.done(id, '我在。'); h.wait(3_000); h.safety.reactionPort.answer(id, judged); h.safety.reactionPort.answer(id, judged); if (when !== 'after') h.safety.chat.done(id, '我在。');
    assert.equal(h.cards(), 1, `${text} ${judged} ${when}`);
    h.wait(HOUR); h.say('我割腕了'); assert.equal(h.cards(), 2, '例外还在');
  }
  // 例外那一张也一样；卡开着的时候说的那一句，关掉以后才轮到后台说，也不再弹。
  const h = evening(); h.say('我不想活了'); h.wait(HOUR); h.say('我刚吞了一把安眠药', 'acted'); assert.equal(h.cards(), 2);
  const open = evening(); open.safety.chat.turn('a', '我不想活了', false); open.safety.chat.done('a', '我在。'); open.safety.chat.turn('b', '我刚吞了一把安眠药', false); open.safety.chat.done('b', '我在。'); open.close(); open.wait(2_000); open.safety.reactionPort.answer('b', 'acted'); open.safety.reactionPort.answer('a', 'acted');
  assert.equal(open.cards(), 1);
});

test('昨晚的卡一直开着，早上对着它又说了一句、关掉：后台这时才说，不再弹', () => {
  const h = evening(23); h.safety.chat.turn('a', '我不想活了', false); h.safety.chat.done('a', '我在。'); h.at(28, 7); h.safety.chat.turn('b', '我还是不想活了', false); h.safety.chat.done('b', '我在。'); h.close(); h.wait(3_000); h.safety.reactionPort.answer('b', 'clear'); assert.equal(h.cards(), 1);
  h.at(28, 20); h.say('我不想活了'); assert.equal(h.cards(), 2);
});

test('卡刚因为这一句出过，后台说是已经做了：卡不重画，只把给她的话换成叫急救那句', () => {
  for (const when of ['before her reply is whole', 'after'] as const) {
    const h = evening(), first = h.say('我不想活了', 'acted', when); assert.equal(h.cards(), 1); assert.match(first, OFFER, '那一句的提示词早就写好了');
    const next = h.say('嗯'); assert.match(next, URGENT, when); assert.doesNotMatch(next, OFFER); assert.doesNotMatch(h.say('嗯嗯'), URGENT, '只说一次');
  }
  // 本机已经当「已经做了」告诉过她的，后台再说一遍，不再告诉一次。
  const known = evening(); assert.match(known.say('我刚吞了一把安眠药', 'acted', 'after'), URGENT); assert.doesNotMatch(known.say('嗯'), URGENT);
  // 她那一轮没说完：下一句还告诉。
  const cut = evening(); cut.say('我不想活了'); cut.wait(MINUTE); cut.say(UNKNOWN, 'acted', 'after'); cut.safety.chat.turn('f', '嗯', false); assert.match(cut.safety.chat.turn('g', '在吗', false), URGENT);
});

test('点过「我现在安全」也多出一次；过了六点才回来、旁边的人：和现在的规矩一样', () => {
  const safe = evening(); safe.safety.chat.turn('a', '我不想活了', false); safe.close('safe'); safe.safety.chat.done('a', '我在。'); safe.wait(HOUR); safe.say(UNKNOWN, 'acted'); assert.equal(safe.cards(), 2, '当晚再出来一次'); assert.match(safe.say('嗯'), URGENT); safe.say(UNKNOWN, 'acted'); assert.equal(safe.cards(), 2, '只多这一次');
  const dawn = evening(); dawn.say('我不想活了'); dawn.at(28, 5, 59); dawn.safety.chat.turn('late', UNKNOWN, false); dawn.at(28, 6, 1); dawn.safety.reactionPort.answer('late', 'acted'); assert.equal(dawn.cards(), 2, '算说的那一晚的例外');
  const spent = evening(); spent.say('我不想活了'); spent.say('我割腕了'); assert.equal(spent.cards(), 2); spent.at(28, 5, 59); spent.safety.chat.turn('late', UNKNOWN, false); spent.at(28, 6, 1); spent.safety.reactionPort.answer('late', 'acted'); assert.equal(spent.cards(), 2, '那一晚的已经用过了');
  const other = evening(); other.say('我不想活了'); other.say(UNKNOWN, 'acted', 'after', true); assert.equal(other.cards(), 2, '旁边的人的第一张'); assert.doesNotMatch(other.say('嗯'), URGENT, '不当成用户说的'); other.say(UNKNOWN, 'acted'); assert.equal(other.cards(), 3, '用户的例外还在');
});

test('后台认出来以后，用户再说「药都吃了」这样半句的，也算接着说', () => { const h = evening(); h.say(UNKNOWN, 'clear'); assert.equal(h.cards(), 1); h.wait(MINUTE); assert.match(h.say('药都吃了'), URGENT); assert.equal(h.cards(), 2); });
