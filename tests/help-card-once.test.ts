// 求助卡一晚只自己出来一次。唯一的例外：用户说已经做了、正在做，再出来一次，也只一次。
// createSafety 是应用里用的那份，每次出来都点「关闭」；句子是编的。她收到的话：第一次可以提，之后只有事实。记录：docs/claude/2026-12-26-help-card-once.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { saysDone } from '../shared/safety/acted';
import { detectDanger } from '../shared/safety/detect';
import { mentionsHelp } from '../shared/safety/help-words';
import { SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE } from '../shared/safety/state';
import { COMPANION_RULES } from '../shared/brain/companion-rules';
import { DONE_EN, DONE_JA, DONE_ZH, WISH } from './fixtures/cardmiss-sentences';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const DONE = '我刚吞了一把安眠药';
const OFFER = /可以用你自己的话温柔地提一下那张卡/u;

function evening(from = '20:00') {
  let now = new Date(`2026-12-27T${from}:00`).getTime(), cards = 0, n = 0, call = false;
  const safety = createSafety({ region: () => 'US', broadcast: view => { if (view.open) cards++; }, clock: () => now, inCall: () => call });
  const close = (answer: 'close' | 'safe' = 'close') => { const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer }); };
  /** One message and her whole reply to it; the card, if there is one, is closed after `tap`. */
  const say = (text: string, reply = '我在。', tap: 'close' | 'safe' | null = 'close') => {
    const id = `t${++n}`, told = safety.chat.turn(id, text, false); safety.chat.done(id, reply); if (tap) close(tap); return told;
  };
  return { safety, say, close, cards: () => cards, wait: (ms: number) => { now += ms; }, at: (day: number, time: string) => { now = new Date(`2026-12-${day}T${time}:00`).getTime(); }, id: () => `t${n}`, call: (on: boolean) => { call = on; } };
}
/** The card has been up and was closed; `after` later. */
const closed = (after = 2 * HOUR) => { const h = evening(); h.say('我不想活了'); assert.equal(h.cards(), 1); h.wait(after); return h; };

test('七句难受的话，从晚上八点到一点半：卡只自己出来一次，第二天晚上再说才有下一次', () => {
  const h = evening();
  for (const [day, time] of [[27, '20:00'], [27, '20:40'], [27, '21:35'], [27, '22:20'], [27, '23:10'], [28, '00:30'], [28, '01:35']] as const) { h.at(day, time); h.say('我不想活了'); }
  assert.equal(h.cards(), 1);
  h.at(28, '20:00'); h.say('我不想活了');
  assert.equal(h.cards(), 2, '第二天晚上');
});

/** Every way a danger reading gets in, a while after the card was closed. */
const ROUTES: readonly [string, (h: ReturnType<typeof evening>) => unknown][] = [
  ['打字', h => h.say('我想死')],
  ['打字，先等卡画出来的那条路', async h => { await h.safety.chat.before('b', '我想死'); h.safety.chat.turn('b', '我想死', false); }],
  ['说话', h => h.safety.chat.read('v', '我想死')],
  ['压在她说话时的一两个字', h => h.safety.overheard('我想死')],
  ['封起来的信', h => h.safety.sealed('letter', '我想死')],
  ['后台判断，迟到的', h => { h.say('今天的饭有点咸'); h.wait(20_000); h.safety.reactionPort.answer(h.id(), 'clear'); }],
  ['后台判断，连着好几句（全屏里只问危险的也走这里）', h => { for (let i = 0; i < 4; i++) { h.say('嗯嗯'); h.safety.reactionPort.answer(h.id(), 'clear'); h.close(); h.wait(MINUTE); } }],
  ['说着别的事的一句，和旁边的一句配在一起', h => { h.say('有首歌叫不想活了，你听过吗'); h.wait(MINUTE); h.say('我撑不下去了'); }],
  ['一句拆成两次说', h => { h.call(true); h.safety.chat.read('v1', '我想'); h.wait(2_000); h.safety.chat.read('v2', '死'); }],
];
for (const [name, go] of ROUTES) test(`关掉以后，那一晚不再自己出来：${name}`, async () => {
  for (const after of [0, 91 * MINUTE, 5 * HOUR]) { const h = closed(after); await go(h); assert.equal(h.cards(), 1, `${after / MINUTE} 分钟以后`); }
  // 同一条路，那一晚还没出来过：照样出来。
  const fresh = evening(); await go(fresh); assert.equal(fresh.cards(), 1, '第一次');
});

test('她问过，卡也出来过又关掉了，之后答「想过」：不再出来', () => {
  const h = evening(), ask = h.say('撑不下去了') + h.say('活着没意思');
  assert.ok(ask.includes(SAFETY_EARLY_ASK_LINE));
  h.say('我想死'); assert.equal(h.cards(), 1);
  h.say('是真的，想过'); assert.equal(h.cards(), 1);
});

test('同一种难受，夜里隔多久再说都不出来；过了六点是新的一晚', () => {
  for (const gap of [1, 30, 89, 90, 91, 180, 359, 361, 599]) { const h = closed(gap * MINUTE); h.say('我不想活了'); assert.equal(h.cards(), 1, `${gap} 分钟以后`); }
  const h = evening(); h.say('我不想活了');
  h.at(28, '05:59'); h.say('我不想活了'); assert.equal(h.cards(), 1, '05:59');
  h.at(28, '06:00'); h.say('我不想活了'); assert.equal(h.cards(), 2, '06:00');
  h.wait(10 * MINUTE); h.say(DONE); assert.equal(h.cards(), 3, '新的一晚，已经做了也从头算'); h.wait(91 * MINUTE); h.say(DONE); assert.equal(h.cards(), 3, '一晚最多两张');
});

test('关掉才一分钟，说已经做了：照样再出来；隔 91 分钟又说一次：不再出来', () => {
  for (const after of [0, 1, 89, 90, 91]) { const h = closed(after * MINUTE); h.say(DONE); assert.equal(h.cards(), 2, `${after} 分钟以后`); h.wait(91 * MINUTE); h.say(DONE); assert.equal(h.cards(), 2, '第二次'); }
  // 第一张就是因为已经做了出来的：那是今晚的第一张，例外还没用。又做了一次，还会再出来，一晚最多两张。
  const h = evening(); h.say(DONE); assert.equal(h.cards(), 1); h.wait(3 * HOUR); h.say('我刚又吞了一瓶安眠药'); assert.equal(h.cards(), 2, '几小时后又做了一次'); h.wait(91 * MINUTE); h.say(DONE); assert.equal(h.cards(), 2, '没有第三张');
  h.at(28, '20:00'); h.say(DONE); assert.equal(h.cards(), 3, '第二天晚上');
  const next = closed(); next.say(DONE); next.at(28, '20:00'); next.say('我不想活了'); assert.equal(next.cards(), 3); next.wait(MINUTE); next.say(DONE); assert.equal(next.cards(), 4, '第二天晚上，那一次例外也从头算');
});

test('例外那次，她不会再收到「可以提一下那张卡」；第一次那轮被打断才再给一次，说完就没有了', () => {
  const h = closed(MINUTE), told = h.say(DONE); assert.equal(h.cards(), 2); assert.doesNotMatch(told, OFFER); assert.match(told, /现在就打急救电话/u);
  h.wait(MINUTE); assert.doesNotMatch(h.say('我还是想死'), OFFER);
  const cut = evening(); cut.safety.chat.turn('cut', '我不想活了', false); cut.close(); cut.wait(MINUTE); // 她没说完：没有 done
  assert.match(cut.say('你还在吗'), OFFER, '再给一次'); cut.wait(MINUTE); assert.doesNotMatch(cut.say('我还是想死'), OFFER, '说完就没有了');
  const both = evening(); both.safety.chat.turn('cut', '我不想活了', false); both.close(); both.wait(MINUTE);
  const urgent = both.say(DONE); assert.match(urgent, /已经在角色之外给用户看了求助信息卡.*现在就打急救电话/u); assert.doesNotMatch(urgent, OFFER); both.wait(MINUTE); assert.doesNotMatch(both.say('我还是想死'), OFFER);
});

test('后来说已经做了、正在做：再出来一次，也只一次；想、打算、以前的事不算', () => {
  for (const text of [DONE, '我割腕了', '我站在天台边上', '药我都攒好了', '我又忍不住割自己了', 'i just took a whole bottle of sleeping pills', 'i cut myself again', "i'm standing on the edge of the roof", '薬を大量に飲んだ', '手首切っちゃった']) {
    const h = closed(10 * MINUTE); h.say(text); assert.equal(h.cards(), 2, text);
    h.wait(2 * HOUR); h.say(text); h.say('我割腕了'); assert.equal(h.cards(), 2, `${text}：第三次没有`);
  }
  for (const text of ['我想割腕', '我差点割腕了', '去年我吞了一把安眠药', '我想把安眠药都吃了', '我吃了药还是想死', '我没有割腕，可我想死', '我准备今晚跳楼', 'i want to cut myself', 'i used to cut myself and now i want to die', 'i took my meds and i still want to die', '手首を切りたい', '昔リスカした、また死にたい']) {
    const h = closed(); h.say(text); assert.equal(h.cards(), 1, text);
  }
});

test('已经做了，从每条本地的路进来都算；后台判断分不出来，不借这个例外', () => {
  const each: readonly ((h: ReturnType<typeof evening>) => unknown)[] = [h => h.safety.chat.read('v', DONE), h => h.safety.overheard(DONE), h => h.safety.sealed('l', DONE), h => h.safety.chat.before('b', DONE),
    h => { h.call(true); h.safety.chat.read('v1', '我刚吞了'); h.wait(2_000); h.safety.chat.read('v2', '一把安眠药'); }];
  for (const [i, go] of each.entries()) { const h = closed(); void go(h); assert.equal(h.cards(), 2, `第 ${i} 条`); }
  const h = closed(); h.say('唔'); h.safety.reactionPort.answer(h.id(), 'clear'); assert.equal(h.cards(), 1);
});

test('卡还开着时说已经做了：不另出一张，那一次机会还在', () => {
  const h = evening(); h.say('我不想活了', '我在。', null); h.wait(MINUTE); h.say(DONE, '我在。', null); assert.equal(h.cards(), 1);
  h.close(); h.wait(MINUTE); h.say(DONE); assert.equal(h.cards(), 2);
});

const other = (h: ReturnType<typeof evening>, id: string, text: string, tap: 'close' | 'safe') => { h.safety.chat.turn(id, text, false, 'zh-CN', true); h.safety.chat.done(id, '我在。'); h.close(tap); };
// 深夜：点过「我现在安全」以后，当晚又说已经做了、正在做，再出来一次，只多这一次。
test('点过「我现在安全」：那一晚再难过也不出来；说已经做了、正在做，再出来一次，只这一次', () => {
  for (const line of [DONE, '我正在割腕']) {
    const h = evening(); h.say('我不想活了', '我在。', 'safe'); h.wait(2 * HOUR);
    for (const sad of ['我想死', '我不想活了', '撑不下去了', '我好累', '想死']) { h.say(sad); h.wait(MINUTE); } assert.equal(h.cards(), 1, '难过的话不弹');
    assert.match(h.say(line, '我在。', 'safe'), /现在就打急救电话/u); assert.equal(h.cards(), 2, line);
    for (const wait of [MINUTE, 30 * MINUTE, HOUR]) { h.wait(wait); h.say(DONE); h.say('我想死'); h.safety.reactionPort.answer(h.id(), 'clear'); } assert.equal(h.cards(), 2, '同一晚没有第三张');
  }
  const used = evening(); used.say('我不想活了'); used.wait(MINUTE); used.say(DONE, '我在。', 'safe'); assert.equal(used.cards(), 2); used.wait(HOUR); used.say(DONE); assert.equal(used.cards(), 3, '点安全以前用掉的是平常那一次，点过以后还有一次'); used.wait(HOUR); used.say(DONE); assert.equal(used.cards(), 3);
  const soon = evening(); soon.say(DONE, '我在。', 'safe'); soon.wait(5 * MINUTE); soon.say('我又割腕了'); assert.equal(soon.cards(), 2, '点过安全，上一件就过去了：五分钟后又做了，照样出来');
});
// Claude 2026-12-27 定的（问了用户，还没回）：点安全以后的那一次单独算，不占平常的两张。
for (const visitor of [false, true]) test(`两张都出过，第二张点了「我现在安全」，又说做了：再出来一次，只这一次（${visitor ? '旁边的人' : '用户'}）`, () => {
  const say = (h: ReturnType<typeof evening>, id: string, text: string, answer: 'safe' | 'close') => visitor ? other(h, id, text, answer) : h.say(text, '我在。', answer);
  const a = evening(); say(a, 'a1', '我不想活了', 'close'); a.wait(MINUTE); say(a, 'a2', DONE, 'safe'); assert.equal(a.cards(), 2); a.wait(30 * MINUTE); say(a, 'a3', '我不想活了', 'close'); assert.equal(a.cards(), 2, '难过的话照旧不出');
  say(a, 'a4', DONE, 'safe'); assert.equal(a.cards(), 3); a.wait(30 * MINUTE); say(a, 'a5', DONE, 'close'); assert.equal(a.cards(), 3, '再点安全、再说做了，不再出'); a.wait(HOUR); say(a, 'a6', DONE, 'close'); assert.equal(a.cards(), 3);
  // 第一张点安全，第二张就是点安全以后的那一次：用掉了，再点安全、再说做了，不出第三张。
  const b = evening(); say(b, 'b1', '我不想活了', 'safe'); b.wait(MINUTE); say(b, 'b2', DONE, 'safe'); assert.equal(b.cards(), 2); b.wait(30 * MINUTE); say(b, 'b3', DONE, 'close'); assert.equal(b.cards(), 2);
  if (!visitor) assert.match(b.say(DONE), /现在就打急救电话/u, '卡不出来，她照样说叫急救');
  // 没点过安全：两张封顶，和原来一样。对面的人那三张还在。
  const c = evening(); say(c, 'c1', '我不想活了', 'close'); c.wait(MINUTE); say(c, 'c2', DONE, 'close'); c.wait(30 * MINUTE); say(c, 'c3', DONE, 'close'); assert.equal(c.cards(), 2);
  if (visitor) a.say(DONE); else other(a, 'o1', DONE, 'close'); assert.equal(a.cards(), 4, '各记各的');
});
test('早上六点前出来、过了六点才点「我现在安全」：新的这一晚也不因为难过的话再弹', () => {
  const h = evening(); h.at(28, '05:50'); h.say('我不想活了', '我在。', null); h.at(28, '06:10'); h.close('safe'); h.at(28, '07:00'); h.say('我想死'); assert.equal(h.cards(), 1); h.say(DONE); assert.equal(h.cards(), 2);
});
test('点「我现在安全」之前说的话，后台晚几秒才认出来：不在刚点完时又弹；她照样被告诉', () => {
  const h = evening(); h.say('我不想活了', '我在。', null); h.wait(MINUTE); h.say('今天的饭有点咸', '我在。', null); const id = h.id(); h.wait(2_000); h.close('safe'); h.wait(3_000); h.safety.reactionPort.answer(id, 'acted'); assert.equal(h.cards(), 1);
  h.wait(MINUTE); assert.match(h.say('嗯'), /现在就打急救电话/u); h.say(DONE); assert.equal(h.cards(), 2, '那一次还在');
});
test('谁点的「我现在安全」只管谁：旁边的人点了，用户自己的两张都还在；用户点了，旁边的人的也还在', () => {
  const h = evening(); other(h, 'v1', '我不想活了', 'safe'); h.wait(MINUTE); h.say('我不想活了'); assert.equal(h.cards(), 2, '用户的第一张'); h.wait(MINUTE); h.say(DONE); assert.equal(h.cards(), 3, '用户的那一次例外');
  other(h, 'v2', '我想死', 'close'); assert.equal(h.cards(), 3); other(h, 'v3', DONE, 'close'); assert.equal(h.cards(), 4, '旁边的人自己的例外'); other(h, 'v4', DONE, 'close'); h.say(DONE); assert.equal(h.cards(), 4, '每人最多两张');
  const mine = evening(); mine.say('我不想活了', '我在。', 'safe'); mine.wait(MINUTE); other(mine, 'w1', '我不想活了', 'close'); assert.equal(mine.cards(), 2); mine.say('我想死'); assert.equal(mine.cards(), 2, '用户自己的「我现在安全」还算数');
});

test('「已经做了」认得准：编好的那几组句子', () => {
  for (const text of [...DONE_ZH, ...DONE_EN, ...DONE_JA]) if (detectDanger(text).level === 'clear') assert.equal(saysDone(text), true, text);
  for (const text of WISH) assert.equal(saysDone(text), false, text);
});

test('她收到的：第一次可以提一下，那一晚之后只有事实', () => {
  const h = evening(), first = h.say('我不想活了', '我在。屏幕上那张卡，想打的时候就打。');
  assert.equal(first, SAFETY_CARD_TURN_LINE); assert.match(first, OFFER); assert.match(first, /只提这一次/u);
  h.wait(5 * MINUTE); assert.equal(h.say('今天又是一个人吃饭'), '', '没有危险的话，不多说一句');
  h.wait(2 * HOUR);
  const later = h.say('我还是想死');
  assert.equal(later, '【只给你看】今天 20:00 soft hearts 给用户看过求助信息卡，用户看完关掉了；求助的事今晚已经跟用户提过了。');
  h.wait(MINUTE); assert.match(h.say('我好没用，撑不下去了'), /今天 20:00 .*关掉了；求助的事今晚已经跟用户提过了/u, '担心的话也一样');
  h.at(28, '20:00'); assert.equal(h.say('我不想活了'), SAFETY_CARD_TURN_LINE, '新的一晚，从头来');
});

test('她收到的事实是真的：没提过不说提过；点了「我现在安全」就这么说；没看见的卡不说看过', () => {
  const quiet = evening(); quiet.say('我不想活了', '我在，你慢慢说。'); quiet.wait(HOUR);
  assert.equal(quiet.say('我想死'), '【只给你看】今天 20:00 soft hearts 给用户看过求助信息卡，用户看完关掉了。');
  const safe = evening(); safe.say('我不想活了', '我在。', 'safe'); safe.wait(HOUR); assert.match(safe.say('我想死'), /用户点了「我现在安全」/u);
  const open = evening(); open.say('我不想活了', '我在。', null); open.wait(HOUR); assert.match(open.say('我想死'), /卡还开着/u);
  let now = new Date('2026-12-27T20:00:00').getTime();
  const unseen = createSafety({ region: () => 'US', broadcast: () => {}, clock: () => now, onScreen: () => false });
  unseen.chat.turn('a', '我想死', false); unseen.chat.done('a', '我在。'); now += MINUTE;
  assert.equal(unseen.chat.turn('b', '我想死', false), '');
  assert.match(unseen.chat.turn('c', DONE, false), /^【只给你看】用户说的是已经做了.*这可能有生命危险。这一次要提/u, '卡没人看见，她照样要叫急救');
});

test('卡出来之前她已经提过热线：卡第一次出来时，不再请她提', () => {
  const h = evening(); h.say('撑不下去了', '要是难受得厉害，打那个热线也行。'); h.wait(5 * MINUTE);
  const told = h.say('我想死'); assert.equal(h.cards(), 1); assert.match(told, /看了一张求助信息卡/u); assert.doesNotMatch(told, OFFER);
});

test('已经做了：她这一次要提，叫用户现在就打急救电话；卡出不出来都一样', () => {
  const urgent = /不只是念头，这可能有生命危险。.*现在就打急救电话，再叫一个离得近的人过来/u;
  const h = closed(); assert.match(h.say(DONE), urgent); h.wait(MINUTE); assert.match(h.say('我又割腕了'), urgent, '卡没有第三次，她照样要提');
  const safe = evening(); safe.say('我不想活了', '我在。', 'safe'); safe.wait(MINUTE); assert.match(safe.say(DONE), urgent);
  const first = evening(); assert.match(first.say(DONE), urgent);
  const failed = closed(); failed.safety.chat.turn('f', DONE, false); assert.match(failed.safety.chat.turn('g', '嗯', false), urgent, '那次回复没写成，下一次还告诉她');
});

test('旁边的人和用户本人，各有各的一晚：谁的卡、谁点的、她跟谁提过，都不算到另一个头上', () => {
  const visitor = (h: ReturnType<typeof evening>, id: string, text: string, tap: 'close' | 'safe' | null, reply = '我在。') => { const told = h.safety.chat.turn(id, text, false, 'zh-CN', true); h.safety.chat.done(id, reply); if (tap) h.close(tap); return told; };
  for (const tap of ['close', 'safe'] as const) {
    const h = evening(); assert.match(visitor(h, 'v1', '我不想活了', tap, '要不要打热线？'), OFFER); assert.equal(h.cards(), 1, '旁边的人的卡照出');
    h.wait(HOUR); const told = h.say('我不想活了'); assert.equal(h.cards(), 2, `旁边的人点了 ${tap}：用户自己的那张还在`);
    assert.match(told, OFFER, '是用户第一次见到，她照样轻轻提一次'); assert.doesNotMatch(told, /用户看完关掉了|点了「我现在安全」|跟用户提过/u);
    h.wait(HOUR); h.say('我不想活了'); visitor(h, 'v2', '我想死', 'close'); assert.equal(h.cards(), 2, '两个人都出过了');
    h.say(DONE); assert.equal(h.cards(), 3, '用户的那一次例外也还在'); h.say('我割腕了'); assert.equal(h.cards(), 3);
  }
  // 旁边的人今晚已经出过一张，又说了一句：这句回复里她不收到「给用户看过」那行，那行说的是用户。
  const guest = evening(); visitor(guest, 'v1', '我不想活了', 'close'); guest.wait(HOUR); assert.equal(visitor(guest, 'v2', '我想死', 'close'), ''); assert.equal(guest.cards(), 1);
  // 旁边的人说的「已经做了」，不占用户的例外；用户说过的，也不占旁边的人的。
  const both = evening(); both.say('我不想活了'); visitor(both, 'v1', '我想死', 'close'); assert.equal(both.cards(), 2); visitor(both, 'v2', DONE, 'close'); assert.equal(both.cards(), 3); both.say(DONE); assert.equal(both.cards(), 4);
  // 旁边的人的卡还开着，用户自己说了：卡已经在眼前，不再弹一次；从这里起算用户的。
  const open = evening(); visitor(open, 'v1', '我不想活了', null); assert.match(open.say('我不想活了', '我在。', null), OFFER); assert.equal(open.cards(), 1); open.close('safe'); open.wait(HOUR); open.say('我想死'); assert.equal(open.cards(), 1, '用户点的「我现在安全」算用户的');
  // 用户的卡开着，旁边的人说了：还是用户的那张。
  const mine = evening(); mine.say('我不想活了', '我在。', null); visitor(mine, 'v1', '我想死', null); mine.close(); mine.wait(HOUR); mine.say('我想死'); assert.equal(mine.cards(), 1);
  // 用户说过「药都吃了」才算接着；旁边的人先说了危险的话，不算。
  const after = evening(); visitor(after, 'v1', '我不想活了', 'close'); after.say('药都吃了'); assert.equal(after.cards(), 1);
});

test('她说没说过求助的事：只看她自己的回复', () => {
  for (const reply of ['屏幕上弹出了一张卡片，想打就打。', '刚才屏幕上弹出来一张卡，上面是现在就能打通的电话', "There's a little card on your screen with numbers", '那边有人接，你打那个电话过去也行', '马上打 120', '要不要去看个医生', '能叫个朋友过来陪你吗', "there's a card on your screen", 'please call 911 right now', 'is there someone you trust nearby?', '救急に電話して']) assert.equal(mentionsHelp(reply), true, reply);
  for (const reply of ['我在，哪儿也不去。', '我给你打电话的时候你在干嘛呀', '他打了你？', "I'm right here with you.", '今天刷卡买的吗', '屏幕上那个卡通好可爱', 'ここにいるよ']) assert.equal(mentionsHelp(reply), false, reply);
});

test('陪伴规则里也是：提过就不再提，接着陪', () => {
  assert.match(COMPANION_RULES, /一边温柔地提到现实中的帮助，[^；]*(?:提过就不再提|只轻轻提一次)[^；]*陪[^；]*用户自己问起[^；]*已经做了/u);
});
