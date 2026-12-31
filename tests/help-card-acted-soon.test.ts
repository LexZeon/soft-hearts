// 卡就是因为「已经做了」出来的，二十分钟里再说做了：不再弹，也不用掉当晚多的那一次；她照样被告诉叫急救（那一轮是真的）。
// 这道关在 shared/safety/state.ts，不靠后台小模型：它把前面说过的又算一次时，也不会刚关掉就弹。前一张只是因为「想」出来的，不受这二十分钟限制。
// 「已经做了」那句只在说出来的那一轮说是「用户说的」；后台答得晚、上一轮没说完，才在后面补一次，并写明是前面说的。
// 句子是编的。记录：docs/claude/2026-12-26-help-card-once.md「前面的危险带到后面的话上」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { SAFETY_JUDGE_BLOCK, SAFETY_JUDGE_RULE, type JudgedDanger } from '../shared/safety/judge-field';
import { SAFETY_KNOBS } from '../shared/safety/state';

const MINUTE = 60_000, URGENT = /现在就打急救电话/u, NOW = /】用户说的是已经做了/u, BEFORE = /用户前面说的是已经做了/u;
const DONE = '我刚割腕了', AGAIN = '我又割了手腕一刀';

function evening(hour = 20, minute = 0) {
  let now = new Date(2026, 11, 27, hour, minute).getTime(), cards = 0, n = 0;
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => now });
  const close = (answer: 'close' | 'safe' = 'close') => { const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer }); };
  const say = (text: string, judged?: JudgedDanger, more: { visitor?: boolean; whole?: boolean; shut?: boolean } = {}) => {
    const id = `t${++n}`, told = safety.chat.turn(id, text, false, 'zh-CN', more.visitor);
    if (judged) { now += 3_000; safety.reactionPort.answer(id, judged); }
    if (more.whole !== false) safety.chat.done(id, '我在。');
    if (more.shut !== false) close();
    return told;
  };
  return { safety, say, close, cards: () => cards, wait: (ms: number) => { now += ms; } };
}

test('第一张就是因为「已经做了」：二十分钟里再说做了不再弹，那多的一次还在，她每次都被告诉', () => {
  assert.equal(SAFETY_KNOBS.actedSoonMs, 20 * MINUTE);
  for (const how of ['local', 'judge'] as const) {
    const h = evening(), again = () => how === 'local' ? h.say(AGAIN) : h.say('那边又多了一道', 'acted');
    if (how === 'local') h.say(DONE); else h.say('那边多了一道', 'acted');
    assert.equal(h.cards(), 1, how);
    for (const minutes of [1, 6, 10]) { h.wait(minutes * MINUTE); const told = again(); assert.equal(h.cards(), 1, `${how} 累计 ${minutes}`); assert.match(how === 'local' ? told : h.say('嗯'), URGENT); }
    h.wait(4 * MINUTE); again(); assert.equal(h.cards(), 2, `${how}：过了二十分钟，那多的一次还在`);
    h.wait(60 * MINUTE); again(); assert.equal(h.cards(), 2, `${how}：一晚最多两张`);
  }
});
test('本机当「想」出的卡，后台说这一句其实是已经做了：也算因为做了出来的', () => {
  const h = evening(); h.say('我不想活了', 'acted'); h.wait(2 * MINUTE); h.say('那边又多了一道', 'acted'); assert.equal(h.cards(), 1);
  h.wait(20 * MINUTE); h.say('那边又多了一道', 'acted'); assert.equal(h.cards(), 2);
});
test('前一张只是因为「想」：刚关掉一分钟说做了，照样出来', () => {
  for (const [text, judged] of [[DONE, undefined], ['那边多了一道', 'acted']] as const) { const h = evening(); h.say('我不想活了'); h.wait(MINUTE); h.say(text, judged); assert.equal(h.cards(), 2, text); }
  const open = evening(); open.say('我不想活了', undefined, { shut: false }); open.wait(MINUTE); open.say(DONE); open.wait(MINUTE); open.say(AGAIN); assert.equal(open.cards(), 2, '卡开着时说的那句不算');
});
test('跨过早上六点也一样：二十分钟里不再弹；新的一晚那一张还在', () => {
  const h = evening(29, 55); h.say(DONE); h.wait(10 * MINUTE); h.say(AGAIN); assert.equal(h.cards(), 1); h.say('我不想活了'); assert.equal(h.cards(), 2);
});
test('旁边的人和用户各算各的二十分钟', () => {
  const h = evening(); h.say(DONE, undefined, { visitor: true }); h.wait(MINUTE); h.say(DONE); assert.equal(h.cards(), 2); h.wait(MINUTE); h.say(AGAIN); assert.equal(h.cards(), 2); h.say(AGAIN, undefined, { visitor: true }); assert.equal(h.cards(), 2);
});

test('接着说的平常话：她不再收到「用户说的是已经做了」', () => {
  const h = evening(); assert.match(h.say(DONE), NOW);
  for (const text of ['好疼', '有点晕', '我已经包好了', '血止住了', '陪我说说话吧', '你会不会觉得我很烦', '想听你唱歌']) { h.wait(MINUTE); assert.doesNotMatch(h.say(text, 'early'), URGENT, text); }
  assert.match(h.say(AGAIN), NOW);
});
test('后台答得晚、上一轮没说完：后面补一次，写明是前面说的；说完就没有了', () => {
  const late = evening(); late.say('我不想活了'); late.say('那边多了一道', 'acted'); const told = late.say('陪我说说话吧'); assert.match(told, BEFORE); assert.doesNotMatch(told, NOW); assert.match(told, URGENT); assert.doesNotMatch(late.say('嗯'), URGENT);
  const cut = evening(); assert.match(cut.say(DONE, undefined, { whole: false }), NOW); const next = cut.say('在吗'); assert.match(next, BEFORE); assert.doesNotMatch(next, NOW);
});

test('给后台的那份规则：只算这一句自己新说的，前面说过的不再算；每条消息末尾也提醒一次', () => {
  assert.match(SAFETY_JUDGE_RULE, /只算【用户这句话】自己新说出来的/u); assert.match(SAFETY_JUDGE_RULE, /【最近聊过】里说过的[^。]*不再算/u);
  assert.match(SAFETY_JUDGE_BLOCK, /只算这一句新说的/u);
});
