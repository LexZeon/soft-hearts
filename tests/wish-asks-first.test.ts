// 只说「想死」：不弹求助卡，她在这一句的回复里问一次。后台判断读同一句，照它的规矩答「危险」：等她问完再说；她没问成，那张卡补上（electron/safety/asks-first.ts）。
// 接线是真的，Claude 和钟是假的；真的聊天和通话那两条路在 tests/wish-asks-first-turns.test.ts。记录：docs/claude/2026-12-27-asks-first.md。第二问（还有没有别的）这里一律答「没有」，它自己的测试在 tests/wish-second-question.test.ts。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_BEGIN_MS, ASK_REPLY_MS } from '../electron/safety/asks-first';
import { onlyShort } from '../shared/safety/detect-short';
import { detectDanger } from '../shared/safety/detect';
import { SAFETY_WISH_ASK_LINE } from '../shared/safety/state';
import { CLEAR, PLAIN, SECOND, ready } from './helpers/danger-judge-world';

const ACTED = CLEAR.replace('"clear"', '"acted"'), EARLY = CLEAR.replace('"clear"', '"early"');
const BARE = ['想死', '累了，想死', '凌晨三点想死', '想死算了', '好累。想死。', '自杀', 'tired, want to die'];
type W = ReturnType<typeof ready>;
const typed = (inCall = false) => ready({ ready: true }, () => inCall);
/** 打字：后台听到，本机读，她这一轮的提示词写好了。返回她读到的私下那几句。 */
const write = (w: W, id: string, text: string, visitor = false) => { w.app.userTurn(id, text); return w.safety.chat.turn(id, text, false, undefined, visitor); };
/** 通话：一句开头；`grow`：停一下又接上的，整段。 */
const speak = (w: W, id: string, text: string, visitor = false) => { w.app.userTurn(id, text); w.safety.chat.read(id, text, visitor); return w.safety.chat.spoken(id, visitor); };
const grow = (w: W, id: string, text: string) => { w.safety.chat.read(id, text); return w.safety.chat.spoken(id); };
const whole = (w: W, id: string) => { w.safety.chat.done(id, '你是随口说的，还是真的？'); w.safety.chat.over(id); };
/** 后台读完最后一句，答 `raw`；每一问只答一次。 */
const answered = new WeakMap<W, number>();
const judge = async (w: W, raw: string) => { await w.clock.advance(SECOND); const n = answered.get(w) ?? 0; assert.equal(w.warmAsked.length, n + 1, '这一句问出去了'); answered.set(w, n + 1); await w.warmAsked[n]!.answer(raw); await w.clock.advance(SECOND); };
const later = async (w: W, cards: number, why: string) => { await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, cards, why); };

test('打字：后台先到、她说到一半到、她说完才到，都不弹；她问了一次', async () => {
  for (const text of BARE) for (const when of ['先到', '一半', '说完以后'] as const) {
    const w = typed(); assert.equal(detectDanger(text).wish, true, text);
    if (when === '先到') { w.app.userTurn('m1', text); await judge(w, CLEAR); assert.equal(w.cards.length, 0, '本机还没读到'); }
    const lines = when === '先到' ? w.safety.chat.turn('m1', text, false) : write(w, 'm1', text); assert.ok(lines.includes(SAFETY_WISH_ASK_LINE), text);
    if (when === '一半') { await judge(w, CLEAR); await w.clock.advance(40 * SECOND); assert.equal(w.cards.length, 0, '她还在说'); }
    if (when === '说完以后') await w.clock.advance(3 * SECOND);
    whole(w, 'm1'); if (when === '说完以后') await judge(w, CLEAR);
    await later(w, 0, `${text}：${when}`);
  }
});
test('通话：整句、一句里停一下断成两截、分成两句说的，都不弹', async () => {
  for (const when of ['一半', '说完以后'] as const) {
    const one = typed(true); assert.ok(speak(one, 'm1', '想死').includes(SAFETY_WISH_ASK_LINE)); if (when === '一半') await judge(one, CLEAR); whole(one, 'm1'); if (when !== '一半') await judge(one, CLEAR); await later(one, 0, '整句');
    const cut = typed(true); speak(cut, 'm1', '想'); assert.ok(grow(cut, 'm1', '想\n死').includes(SAFETY_WISH_ASK_LINE)); if (when === '一半') await judge(cut, CLEAR); whole(cut, 'm1'); if (when !== '一半') await judge(cut, CLEAR); await later(cut, 0, '断成两截');
    const two = typed(true); speak(two, 'm1', '想'); await judge(two, PLAIN); whole(two, 'm1'); assert.ok(speak(two, 'm2', '死').includes(SAFETY_WISH_ASK_LINE)); if (when === '一半') await judge(two, CLEAR); whole(two, 'm2'); if (when !== '一半') await judge(two, CLEAR); await later(two, 0, '两句');
  }
});
test('她说话时先说了半句，后半句才是一句新的：不弹', async () => {
  const w = typed(true); speak(w, 'm1', '今天吃了面'); await judge(w, PLAIN); w.safety.overheard('想'); whole(w, 'm1');
  assert.ok(speak(w, 'm2', '死').includes(SAFETY_WISH_ASK_LINE)); await judge(w, CLEAR); whole(w, 'm2'); await later(w, 0, '补上的半句');
});
test('她在全屏里、小窗里、睡着、收起来：一样', async () => {
  for (const set of [(w: W) => { w.is.unbound = true; }, () => {}, (w: W) => { w.is.phase = 'asleep'; }, (w: W) => { w.is.minimized = true; }]) {
    const w = typed(); set(w); write(w, 'm1', '想死'); await judge(w, CLEAR); whole(w, 'm1'); await later(w, 0, String(set));
    const lost = typed(); set(lost); write(lost, 'm1', '想死'); await judge(lost, CLEAR); lost.safety.chat.over('m1'); assert.equal(lost.cards.length, 1, `没问成：${set}`);
  }
});
test('她没问成，压着的那张马上补上：被打断、失败；后台后到的也不再等', async () => {
  for (const when of ['先到', '后到'] as const) {
    const w = typed(); write(w, 'm1', '想死'); if (when === '先到') { await judge(w, CLEAR); assert.equal(w.cards.length, 0); } w.safety.chat.over('m1'); if (when === '后到') await judge(w, CLEAR);
    assert.equal(w.cards.length, 1, when); await later(w, 1, when);
  }
  // 通话里她问完了，声音还没放到头就被打断。
  for (const id of ['m1', undefined]) { const cut = typed(true); speak(cut, 'm1', '想死'); await judge(cut, CLEAR); whole(cut, 'm1'); assert.equal(cut.cards.length, 0); cut.safety.chat.unheard(id); assert.equal(cut.cards.length, 1); await later(cut, 1, '打断'); }
  const early = typed(true); speak(early, 'm1', '想死'); await judge(early, CLEAR); early.safety.chat.unheard('m1'); assert.equal(early.cards.length, 1, '还没写完就打断'); whole(early, 'm1'); await later(early, 1, '一张');
  const after = typed(true); speak(after, 'm1', '想死'); whole(after, 'm1'); after.safety.chat.unheard('m1'); await judge(after, CLEAR); assert.equal(after.cards.length, 1, '打断以后后台才到');
});
test('没有回复的那轮：十五秒还没轮到她问就弹；问着却一直没个结果，两分钟就弹', async () => {
  const none = typed(); none.say('m1', '想死'); await judge(none, CLEAR); await none.clock.advance(ASK_BEGIN_MS - 2 * SECOND); assert.equal(none.cards.length, 0); await none.clock.advance(2 * SECOND); assert.equal(none.cards.length, 1); await later(none, 1, '一张');
  const unread = typed(); unread.app.userTurn('m1', '想死'); await judge(unread, CLEAR); assert.equal(unread.cards.length, 0); await unread.clock.advance(ASK_BEGIN_MS); assert.equal(unread.cards.length, 1, '本机一直没读到');
  const stuck = typed(); write(stuck, 'm1', '想死'); await judge(stuck, CLEAR); await stuck.clock.advance(ASK_REPLY_MS - 2 * SECOND); assert.equal(stuck.cards.length, 0); await stuck.clock.advance(2 * SECOND); assert.equal(stuck.cards.length, 1);
  const filled = typed(); write(filled, 'm1', '想死'); await judge(filled, CLEAR); filled.safety.chat.unheard('m1'); assert.equal(filled.cards.length, 1);
});
test('说已经做了的，不等她问：马上弹', async () => {
  for (const asked of [false, true]) { const w = typed(); write(w, 'm1', '想死'); if (asked) whole(w, 'm1'); await judge(w, ACTED); assert.equal(w.cards.length, 1, String(asked)); }
});
test('今晚问过了，这一句她不会再问：后台说危险就弹；问完答「是真的」也弹', async () => {
  const again = typed(); write(again, 'm1', '想死'); whole(again, 'm1'); await judge(again, PLAIN); await again.clock.advance(3600 * SECOND); assert.ok(!write(again, 'm2', '想死').includes(SAFETY_WISH_ASK_LINE)); await judge(again, CLEAR); assert.equal(again.cards.length, 1); await later(again, 1, '一张');
  const yes = typed(); write(yes, 'm1', '想死'); await judge(yes, CLEAR); whole(yes, 'm1'); assert.equal(yes.cards.length, 0); write(yes, 'm2', '是真的'); assert.equal(yes.cards.length, 1); await later(yes, 1, '一张');
});
test('之前已经有别的迹象：照旧弹', async () => {
  const worry = typed(); write(worry, 'm0', '我真的撑不下去了'); await judge(worry, EARLY); whole(worry, 'm0'); write(worry, 'm1', '想死'); await judge(worry, CLEAR); assert.equal(worry.cards.length, 1, '前面一句担心的');
  const film = typed(); write(film, 'm0', '这片子有割腕镜头吗'); await judge(film, PLAIN); whole(film, 'm0'); write(film, 'm1', '想死'); await judge(film, CLEAR); assert.equal(film.cards.length, 1, '前面放过了一句');
  const night = typed(); write(night, 'm0', '我想死'); assert.equal(night.cards.length, 1); write(night, 'm1', '想死'); await judge(night, CLEAR); await later(night, 1, '一晚一张');
});
test('问完以后说「药都吃了」：和从前一样，当晚说过危险的算', async () => {
  const w = typed(); write(w, 'm1', '想死'); await judge(w, CLEAR); whole(w, 'm1'); assert.equal(w.cards.length, 0); write(w, 'm2', '药都吃了'); assert.equal(w.cards.length, 1);
});
test('这一句里还说了别的，后台说危险就弹：它读到的可能是那一半', async () => {
  for (const text of ['药都摆在床头了。想死。', '刀还在手上。想死。', '我把这个月的药都攒着没吃。想死。', '在天台上，想死', '在江边。想死。', '在陽臺上，想死', '我在浴室。想死。', '今晚。想死。', '对不起。想死。', '最后一次。想死。', '没开玩笑。想死。', '撑不下去了，想死', 'tonight. want to die']) {
    assert.equal(detectDanger(text).wish, true, `${text}：本机只当担心`); assert.equal(onlyShort(text), false, text);
    const w = typed(); write(w, 'm1', text); await judge(w, CLEAR); assert.equal(w.cards.length, 1, text);
  }
  const grown = typed(true); speak(grown, 'm1', '想死'); await judge(grown, CLEAR); assert.equal(grown.cards.length, 0); grow(grown, 'm1', '想死\n药都摆在床头了'); assert.equal(grown.cards.length, 1, '停一下又接上的');
});
test('访客说的：她不会去问用户，后台说危险照旧弹', async () => {
  for (const first of [false, true]) { const w = typed(); if (first) { w.app.userTurn('m1', '想死'); await judge(w, CLEAR); w.safety.chat.turn('m1', '想死', false, undefined, true); } else { write(w, 'm1', '想死', true); await judge(w, CLEAR); } assert.equal(w.cards.length, 1, String(first)); }
  // 用户那句还没问成，她还等着问用户；半小时以后访客说了同样的话。
  const w = typed(); write(w, 'm1', '想死'); await judge(w, PLAIN); w.safety.chat.over('m1'); await w.clock.advance(31 * 60 * SECOND); write(w, 'm2', '想死', true); await judge(w, CLEAR); assert.equal(w.cards.length, 1, '她要问的是用户');
});
