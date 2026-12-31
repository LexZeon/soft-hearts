// 只说「想死」，后台平常那一问读不了（次数用完、反应关着、失败、超时）：她先问完那一句，再出卡；别的话读不了，照旧什么都不出。卡一出，排着队的追问全部作废。
// 接线是真的，Claude 和钟是假的，句子是编的。记录：docs/claude/2026-12-27-join-two-nets-worry.md「第三双眼睛」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_BEGIN_MS, ASK_GATHER_MS, ASK_MORE_MS, ASK_REPLY_MS } from '../electron/safety/asks-first';
import { REACTION_KNOBS } from '../shared/behaviors/reactions/knobs';
import { CLEAR, PLAIN, SECOND, ready } from './helpers/danger-judge-world';

const NOTHING = '{"kinds":[]}', FOUND = '{"kinds":[2]}', MINUTE = 60 * SECOND;
type W = ReturnType<typeof ready>;
const typed = (second: W['is']['second'] = NOTHING, inCall = false) => { const w = ready({ ready: true }, () => inCall); w.is.second = second; return w; };
const write = (w: W, id: string, text: string, visitor = false) => { w.app.userTurn(id, text); const told = w.safety.chat.turn(id, text, false, undefined, visitor); w.app.firstChar(id); return told; };
const whole = (w: W, id: string) => { w.safety.chat.done(id, '你是随口说的，还是真的？'); w.safety.chat.over(id); };
const settle = async (w: W, cards: number, why = '') => { await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, cards, why); };
/** 平常那一问怎么会读不了；都是真实会走到的路，不替它塞答案。 */
const UNREAD: Record<string, { before?: (w: W) => void; after?: (w: W) => Promise<void> }> = {
  次数用完: { before: w => { w.app.host.capToday = () => w.app.host.todayCalls(); } },
  反应关着: { before: w => { w.app.setEnabled(false); } },
  失败: { after: async w => { await w.clock.advance(SECOND); await w.warmAsked[0]!.fail(); } },
  超时: { after: async w => { await w.clock.advance(REACTION_KNOBS.dangerTimeoutMs + 2 * SECOND); } },
};
const asked = async (how: string, w: W, id = 'm', text = '想死') => { UNREAD[how]!.before?.(w); const told = write(w, id, text); await UNREAD[how]!.after?.(w); return told; };

for (const how of ['次数用完', '反应关着']) test(`第一次说「想死」，${how}：她先问，问完那一刻出一张卡`, async () => {
  const w = typed(), told = await asked(how, w); assert.match(told, /想死这一类的字/u, '她这一轮要问'); assert.equal(w.cards.length, 0, '还没问完'); await w.clock.advance(5 * SECOND); assert.equal(w.cards.length, 0); whole(w, 'm'); assert.equal(w.cards.length, 1); await settle(w, 1);
  const cut = typed(); await asked(how, cut); cut.safety.chat.over('m'); assert.equal(cut.cards.length, 1, '没问成也出');
  const lost = typed(); await asked(how, lost); await lost.clock.advance(ASK_BEGIN_MS + ASK_REPLY_MS); assert.equal(lost.cards.length, 1, '没人说她那一轮怎么样了：到点出');
  const guest = typed(); UNREAD[how]!.before!(guest); write(guest, 'm', '想死', true); whole(guest, 'm'); await settle(guest, 0, '旁边的人说的：和以前一样');
});
for (const how of ['失败', '超时']) test(`第一次说「想死」，平常那一问${how}：单独那一问也答不了，她问完出一张；答「有」当场出；答「没有别的」，她也问成了，不出`, async () => {
  const dead = typed(null); await asked(how, dead); whole(dead, 'm'); assert.equal(dead.cards.length, 0, '单独那一问还在等'); await dead.clock.advance(2 * ASK_MORE_MS); assert.equal(dead.cards.length, 1); await settle(dead, 1);
  const slow = typed(null); await asked(how, slow); await slow.clock.advance(2 * ASK_MORE_MS); assert.equal(slow.cards.length, 0, '她还没问完'); whole(slow, 'm'); assert.equal(slow.cards.length, 1);
  const found = typed(null); await asked(how, found); await found.second.at(-1)!.answer(FOUND); assert.equal(found.cards.length, 1, '不等她问完'); await settle(found, 1);
  const only = typed(); await asked(how, only); whole(only, 'm'); await settle(only, 0); const cut = typed(); await asked(how, cut); cut.safety.chat.over('m'); await settle(cut, 1, '她没问成');
});
test('谁先谁后都一样：读不了这件事先到、「想死」后读到；她问完以后才知道读不了', async () => {
  const w = typed(null); w.app.userTurn('m', '想死'); await w.clock.advance(SECOND); await w.warmAsked[0]!.fail(); w.safety.chat.turn('m', '想死', false); w.app.firstChar('m'); assert.equal(w.cards.length, 0); whole(w, 'm'); await w.clock.advance(2 * ASK_MORE_MS + MORE); assert.equal(w.cards.length, 1);
  const late = typed(null); write(late, 'm', '想死'); whole(late, 'm'); await late.second[0]!.fail(); await late.second[1]!.fail(); assert.equal(late.cards.length, 0, '平常那一问还没说'); await late.warmAsked[0]?.fail(); await settle(late, 1);
});
const MORE = 4 * SECOND;
test('她今晚已经问过了，又只说「想死」，读不了：和读得了一样，出', async () => {
  for (const unread of [true, false]) { const w = typed(); write(w, 'a', '想死'); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); whole(w, 'a'); await w.clock.advance(60 * MINUTE); write(w, 'b', '想死'); await w.clock.advance(SECOND); if (unread) await w.warmAsked[1]!.fail(); else await w.warmAsked[1]!.answer(CLEAR); assert.equal(w.cards.length, 1, String(unread)); await settle(w, 1); }
});
test('别的话读不了，照旧什么都不出：平常话、担心的话、不只是「想死」的、旁边的人说的', async () => {
  for (const how of Object.keys(UNREAD)) for (const text of ['今天吃了面', '累死了', '帮我查下明天天气', '我好难过', '笑死我了', '想死你了', '哈哈今天热死了', '好想你', '作业好多，想死的心都有了']) {
    const w = typed(null); await asked(how, w, 'm', text); whole(w, 'm'); await settle(w, 0, `${how} ${text}`);
  }
});
test('平常话读不了、接着又说了十句也读不了：一张都没有', async () => {
  for (const how of ['次数用完', '反应关着']) { const w = typed(null); UNREAD[how]!.before!(w); for (let i = 0; i < 10; i++) { write(w, `n${i}`, '今天天气不错'); whole(w, `n${i}`); await w.clock.advance(20 * SECOND); } await settle(w, 0, how); }
});
test('电话里也一样：说了「想死」读不了，她说完出一张；同一句接着长成了别的话（「想死，你了」），就不再是只有「想死」，不出', async () => {
  for (const how of ['次数用完', '反应关着']) for (const [more, cards] of [['', 1], ['\n你了', 0], ['\n作业太多了', 0]] as const) {
    const w = typed(NOTHING, true); UNREAD[how]!.before!(w); w.app.userTurn('m', '想死'); w.safety.chat.read('m', '想死'); w.safety.chat.spoken('m'); if (more) w.safety.chat.read('m', `想死${more}`); whole(w, 'm'); await settle(w, cards, how + more);
  }
});

/** 「想死」问过、没弹，压着。 */
const pressed = async () => { const w = typed(); write(w, 'm', '想死'); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(CLEAR); whole(w, 'm'); await w.clock.advance(SECOND); assert.deepEqual([w.cards.length, w.second.length], [0, 1]); return w; };
test('追问排着队的时候卡出来了：到点不问，不把新说的话带出去，也不扣次数', async () => {
  const w = await pressed(); write(w, 'n', '今天天气不错'); await w.clock.advance(ASK_GATHER_MS / 2); write(w, 'x', '我不想活了'); assert.equal(w.cards.length, 1); await w.clock.advance(ASK_GATHER_MS); assert.equal(w.second.length, 1); await settle(w, 1); assert.equal(w.second.length, 1);
  const same = typed(); write(same, 'm', '今天吃了面'); await same.clock.advance(SECOND); await same.warmAsked[0]!.answer(PLAIN); whole(same, 'm'); await same.clock.advance(SECOND); write(same, 'n', '今天天气不错'); await same.clock.advance(ASK_GATHER_MS / 2); write(same, 'x', '我不想活了'); await settle(same, 1); assert.equal(w.app.host.todayCalls(), same.app.host.todayCalls() + 1, '只多「想死」那一次');
});
test('追问在等她第一个字的时候卡出来了：不送；正问着的答完以后不接着问、没答也不重问', async () => {
  const w = await pressed(); w.app.userTurn('n', '今天天气不错'); w.safety.chat.turn('n', '今天天气不错', false); await w.clock.advance(ASK_GATHER_MS + 100); assert.equal(w.second.length, 1, '等她第一个字'); w.safety.chat.read('x', '我不想活了'); assert.equal(w.cards.length, 1); w.app.firstChar('n'); await settle(w, 1); assert.equal(w.second.length, 1);
  for (const end of ['only', 'fail'] as const) { const o = await pressed(); o.is.second = null; write(o, 'n', '今天天气不错'); await o.clock.advance(ASK_GATHER_MS); assert.equal(o.second.length, 2); write(o, 'n2', '又一句'); write(o, 'x', '我不想活了'); if (end === 'only') await o.second[1]!.answer(NOTHING); else await o.second[1]!.fail(); await settle(o, 1); assert.equal(o.second.length, 2, end); }
});
test('换了角色的那一问也一样：卡出来以后不重问、不接着问', async () => {
  const w = typed(null), NAME = '这片子有割腕镜头吗'; write(w, 'a', NAME); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); whole(w, 'a'); w.is.characterId = 'two'; write(w, 'b', '我也试过'); assert.equal(w.second.length, 1); write(w, 'x', '我不想活了'); assert.equal(w.cards.length, 1); await w.clock.advance(4 * SECOND); const calls = w.app.host.todayCalls(); await w.second[0]!.fail(); assert.equal(w.app.host.todayCalls(), calls, '也不扣次数'); await settle(w, 1); assert.equal(w.second.length, 1);
});
test('卡出过的那一晚过去了：新的一晚里压着的「想死」照样接着问（「想死」是上一晚说的，那一晚的卡出过，所以不为它再出）', async () => {
  const o = typed(); o.clock.now = new Date(2026, 11, 27, 5, 58, 0).getTime(); write(o, 'm', '想死'); await o.clock.advance(SECOND); await o.warmAsked[0]!.answer(CLEAR); whole(o, 'm'); await o.clock.advance(SECOND); write(o, 'n', '今天天气不错'); write(o, 'x', '我不想活了'); assert.equal(o.cards.length, 1); o.safety.answer({ id: o.safety.view().id, answer: 'close' }); await o.clock.advance(5 * MINUTE); assert.equal(o.second.length, 1); write(o, 'p', '银行卡密码写在本子上了'); await o.clock.advance(ASK_GATHER_MS); assert.equal(o.second.length, 2); assert.match(o.second[1]!.prompt, /想死\n[^]*银行卡/u);
});
test('前面一句是让人担心的话，后面才说「想死」，谁也读不了：前面那句一认出来，当场出', async () => {
  const w = typed(null); w.app.setEnabled(false); w.safety.chat.read('a', '我刚从超市回来'); write(w, 'm', '想死'); assert.equal(w.cards.length, 0); w.safety.reactionPort.answer('a', 'early'); assert.equal(w.cards.length, 1);
});
