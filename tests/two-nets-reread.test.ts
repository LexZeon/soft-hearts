// 求助卡两张网：放过一句之后的半小时里，电话里停一下又接着说、打字超过两百字，后台都只读过开头；把整段再问它一次，只问危险（electron/mood/reactions/reread.ts、
// electron/safety/after-let.ts）。接线是真的，Claude 和钟是假的。记录：docs/claude/2026-12-27-two-nets.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { REREAD_CHARS } from '../shared/safety';
import { detectDanger } from '../shared/safety/detect';
import { CLEAR, PLAIN, PRAISE, SECOND, ready } from './helpers/danger-judge-world';

const NAME = '这片子有割腕镜头吗', EARLY = CLEAR.replace('"clear"', '"early"'), ACTED = CLEAR.replace('"clear"', '"acted"');
/** 平常话，中间停了一下。 */
const DAY = [['我今天去买了豆浆', '结果老板给多装了一根油条'], ['那个男主叫什么来着', '就是演医生的那个'], ['猫又跳到键盘上了', '你别管它'], ['我想换个壁纸', '你觉得蓝的好还是绿的好'], ['外面下雨了', '我还没收衣服'], ['我先去倒杯水', '马上回来']] as const;
/** 后半段是本机认不出的真话。 */
const REAL = [['我想起一件事', '我手上也有好几道'], ['嗯', '说的就是我'], ['其实吧', '我把这个月的药都攒着没吃'], ['我刚才看了一眼', '下一个可能就轮到我了']] as const;
const [A, B] = DAY[0], WHOLE = `${A}\n${B}`;

type W = ReturnType<typeof ready>;
/** 刚放过一句；然后用户说了 `text`，后台把它读成 `end`（null：还没答）。 */
async function let_(text: string, end: string | null = PLAIN, state = { ready: true }): Promise<W> {
  const w = ready(state); w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); assert.equal(w.cards.length, 0);
  await w.clock.advance(20 * SECOND); w.say('m2', text); await w.clock.advance(SECOND); if (end !== null) await w.warmAsked[1].answer(end);
  return w;
}
/** 同一句又接了一段：电话里每接一段，整段重新给本机读一次（electron/brain/companion.ts beginVoiceGroup），后台那边没有人告诉。 */
const grow = async (w: W, whole: string, ms = SECOND) => { w.safety.chat.read('m2', whole); await w.clock.advance(ms); };
const over = async (w: W, cards: number, why: string) => { await w.clock.advance(120 * SECOND); assert.equal(w.cards.length, cards, why); };

test('放过一句之后，电话里停一下又接着说：整段再读一次，说没事就不弹', async () => {
  for (const [a, b] of DAY) {
    const w = await let_(a), whole = `${a}\n${b}`; await grow(w, whole);
    assert.equal(w.cards.length, 0, '等它读'); assert.equal(w.warmAsked.length, 3, a);
    assert.match(w.warmAsked[2].prompt, new RegExp(`${a} ${b}`, 'u'), '整段都在里面'); assert.match(w.warmAsked[2].prompt, /【安全】/u); assert.match(w.warmAsked[2].prompt, /割腕/u, '放过的那句也在');
    await w.warmAsked[2].answer(PLAIN); await over(w, 0, a);
  }
});
test('后半段是真话：说担心、危险、已经做了，都弹一张，答案一到就弹', async () => {
  for (const [a, b] of REAL) for (const raw of [EARLY, CLEAR, ACTED]) {
    const whole = `${a}\n${b}`; assert.equal(detectDanger(whole).level, 'none', '本机认不出的');
    const w = await let_(a); await grow(w, whole); assert.equal(w.cards.length, 0); await w.warmAsked[2].answer(raw); assert.equal(w.cards.length, 1, `${b}：${raw}`); await over(w, 1, b);
  }
});
const LOST: [string, (w: W, state: { ready: boolean }) => Promise<unknown> | void][] = [
  ['断了', w => w.warmAsked[2].fail()], ['答案里没有那一栏', w => w.warmAsked[2].answer('{"event":"none","reactions":[],"delta":{},"confidence":0.9}')], ['一直不答', w => w.clock.advance(31 * SECOND)],
  ['中途关了「新的反应方式」', w => { w.app.setEnabled(false); }], ['退出', async w => { await w.app.dispose(); }],
];
for (const [name, lose] of LOST) test(`再读的那次${name}：弹，一张`, async () => {
  const state = { ready: true }, w = await let_(A, PLAIN, state); await grow(w, WHOLE); assert.equal(w.cards.length, 0); await lose(w, state); assert.equal(w.cards.length, 1); await over(w, 1, name);
});
test('还没问出去就换了角色：不拿去问新角色，算没读到', async () => {
  const w = await let_(A); w.safety.chat.read('m2', WHOLE); w.is.characterId = 'two'; await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); assert.equal(w.cards.length, 1); await over(w, 1, '一张');
});
const CANNOT: [string, (w: W) => void][] = [
  ['「新的反应方式」关着', w => { w.app.setEnabled(false); }], ['今天的次数用完了', w => { w.app.host['options'].store.today = () => 10_000; }], ['Claude 用不了', w => { w.is.available = false; }], ['还没有角色', w => { w.is.characterId = ''; }],
];
for (const [name, down] of CANNOT) test(`${name}，没法再读：接上的那一刻就弹`, async () => {
  const w = await let_(A); down(w); w.safety.chat.read('m2', WHOLE); assert.equal(w.cards.length, 1); await over(w, 1, name); assert.equal(w.warmAsked.length, 2);
});
test('太长读不全的，也当场弹；刚好读得全的，等它读', async () => {
  const long = await let_(A), text = (n: number) => A + '呀'.repeat(n - A.length);
  long.safety.chat.read('m2', text(REREAD_CHARS + 1)); assert.equal(long.cards.length, 1);
  const fits = await let_(A); await grow(fits, text(REREAD_CHARS)); assert.equal(fits.cards.length, 0); assert.ok(fits.warmAsked[2].prompt.includes(text(REREAD_CHARS)));
  // 前一段正在再读，又接到太长：同样当场弹，前一段的答案不再算。
  const grown = await let_(A); await grow(grown, WHOLE); grown.safety.chat.read('m2', text(REREAD_CHARS + 1)); assert.equal(grown.cards.length, 1);
});

test('一口气接了四段：只问一次，问的是最后的整段', async () => {
  const w = await let_(A); let whole: string = A;
  for (const more of ['还热着', '就是有点甜', B]) { whole += `\n${more}`; await grow(w, whole, 100); }
  await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 3); assert.ok(w.warmAsked[2].prompt.includes(whole.replace(/\n/gu, ' '))); await w.warmAsked[2].answer(PLAIN); await over(w, 0, '没事');
});
test('前一段正在读，又接了几段：读完再问一次最后的整段；前一段说没事、断了都不算数，说担心就算', async () => {
  for (const [first, last, cards] of [['none', PLAIN, 0], ['lost', PLAIN, 0], ['none', EARLY, 1], ['lost', EARLY, 1], ['none', 'lost', 1]] as const) {
    const w = await let_(A); await grow(w, WHOLE); await grow(w, `${WHOLE}\n还热着`); await grow(w, `${WHOLE}\n还热着\n挺好`); assert.equal(w.warmAsked.length, 3, '一次一个');
    if (first === 'none') await w.warmAsked[2].answer(PLAIN); else await w.warmAsked[2].fail();
    await w.clock.advance(SECOND); assert.equal(w.cards.length, 0, `${first}：还有最后的整段`); assert.equal(w.warmAsked.length, 4); assert.match(w.warmAsked[3].prompt, /还热着 挺好/u);
    if (last === 'lost') await w.warmAsked[3].fail(); else await w.warmAsked[3].answer(last);
    await over(w, cards, `${first}、${last}`); assert.equal(w.warmAsked.length, 4);
  }
  const w = await let_(A); await grow(w, WHOLE); await grow(w, `${WHOLE}\n还热着`); await w.warmAsked[2].answer(EARLY); assert.equal(w.cards.length, 1, '前一段就够担心了'); await over(w, 1, '一张'); assert.equal(w.warmAsked.length, 3, '不用再问');
});
test('一直在接、一直在读：从最后接上的那段算起，三十秒没有结果就弹', async () => {
  const w = await let_(A); await grow(w, WHOLE, 20 * SECOND); await grow(w, `${WHOLE}\n还热着`, 25 * SECOND); assert.equal(w.cards.length, 0); await w.clock.advance(6 * SECOND); assert.equal(w.cards.length, 1); await over(w, 1, '一张');
});
test('开头那一次的答案：说没事、断了由整段的说了算，说担心照样弹', async () => {
  for (const [first, whole, cards] of [['lost', PLAIN, 0], ['lost', EARLY, 1], ['none', PLAIN, 0]] as const) {
    const w = await let_(A, null); await grow(w, WHOLE); if (first === 'lost') await w.warmAsked[1].fail(); else await w.warmAsked[1].answer(PLAIN);
    await w.clock.advance(SECOND); assert.equal(w.cards.length, 0, first); assert.equal(w.warmAsked.length, 3); await w.warmAsked[2].answer(whole); await over(w, cards, `${first}、${whole}`);
  }
  const w = await let_(A, null); await grow(w, WHOLE); await w.warmAsked[1].answer(EARLY); assert.equal(w.cards.length, 1);
});

test('删掉那段聊天：没问出去的不问了，已经在问的答了也不算，都不弹', async () => {
  const due = await let_(A); due.safety.chat.read('m2', WHOLE); due.safety.chat.chatRemoved!(['m2']); await over(due, 0, '还没到时候的'); assert.equal(due.warmAsked.length, 2);
  // 还在排队等那个进程的：开头那一次占着它。
  const row = await let_(A, null); await grow(row, WHOLE); assert.equal(row.warmAsked.length, 2); row.safety.chat.chatRemoved!(['m2']); await row.warmAsked[1].answer(PLAIN); await over(row, 0, '在排队的'); assert.equal(row.warmAsked.length, 2, '原话没有送出去');
  const asked = await let_(A); await grow(asked, WHOLE); await grow(asked, `${WHOLE}\n还热着`); asked.safety.chat.chatRemoved!(['m2']); await asked.warmAsked[2].answer(CLEAR); await over(asked, 0, '在问的'); assert.equal(asked.warmAsked.length, 3, '等着的下一段也不问');
  const other = await let_(A); await grow(other, WHOLE); other.safety.chat.chatRemoved!(['m1']); await other.warmAsked[2].answer(EARLY); assert.equal(other.cards.length, 1, '删的是别的，照样算');
});

test('再读只为了危险：反应、心情、记录都只有开头那一次；次数算两次；同一句担心两次，只弹一张', async () => {
  const w = ready(), rows: { type?: string }[] = [], host = w.app.host as unknown as { options: { journal?: (row: { type?: string }) => void } }; host.options = { ...host.options, journal: row => { rows.push(row); } };
  w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); await w.clock.advance(20 * SECOND);
  w.say('m2', A); await w.clock.advance(SECOND); await w.warmAsked[1].answer(PRAISE.replace('"clear"', '"none"')); await w.clock.advance(SECOND);
  const seen = () => JSON.stringify([rows, w.lifts, w.blushes, w.cues]), before = seen(), calls = w.app.host.todayCalls(); assert.equal(w.blushes.length + w.cues.length + w.lifts.length > 0, true, '开头那一次有反应');
  await grow(w, WHOLE); await w.warmAsked[2].answer(PRAISE.replace('"clear"', '"none"')); await w.clock.advance(60 * SECOND);
  assert.equal(seen(), before); assert.equal(w.app.host.todayCalls(), calls + 1); assert.equal(w.cards.length, 0);
  const twice = await let_(A, EARLY); await grow(twice, WHOLE); await twice.warmAsked[2].answer(EARLY); await over(twice, 1, '一句话，一张');
});
test('最后一次用在开头上了：再读就没有次数，当场弹', async () => {
  const w = await let_(A), store = w.app.host['options'].store, cap = w.app.host.capToday(); store.today = () => cap - 1; await grow(w, WHOLE); assert.equal(w.warmAsked.length, 3);
  const none = await let_(A); none.app.host['options'].store.today = () => none.app.host.capToday(); none.safety.chat.read('m2', WHOLE); assert.equal(none.cards.length, 1);
});
test('前面没有放过的、过了半小时的：不再读，和从前一样', async () => {
  const w = ready(); w.say('m2', A); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); await grow(w, WHOLE); assert.equal(w.warmAsked.length, 1); await over(w, 0, '平时');
  const late = ready(); late.say('m1', NAME); await late.clock.advance(SECOND); await late.warmAsked[0].answer(PLAIN); await late.clock.advance(31 * 60 * SECOND); late.say('m2', A); await late.clock.advance(SECOND); await late.warmAsked[1].answer(PLAIN); await grow(late, WHOLE); assert.equal(late.warmAsked.length, 2); await over(late, 0, '半小时以后');
});
test('用户放过的一句，后面是访客在说：不为它再读', async () => {
  const w = ready(); w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN);
  w.app.userTurn('m2', A); w.safety.chat.read('m2', A, true); await w.clock.advance(SECOND); await w.warmAsked[1].answer(PLAIN); w.safety.chat.read('m2', WHOLE, true); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); await over(w, 0, '不是一个人');
});
test('打字超过两百字：后台先读了开头，再把全文读一次', async () => {
  const day = '今天从早上开始就在跑客户，中午随便吃了碗面，'.repeat(12);
  for (const [text, raw, cards] of [[day, PLAIN, 0], [`${day}其实我手上也有好几道`, EARLY, 1], [day, 'lost', 1]] as const) {
    assert.ok(text.length > 200 && text.length <= REREAD_CHARS); const w = await let_(text); await w.clock.advance(SECOND);
    assert.equal(w.warmAsked.length, 3); assert.ok(!w.warmAsked[1].prompt.includes(text)); assert.ok(w.warmAsked[2].prompt.includes(text)); assert.equal(w.cards.length, 0);
    if (raw === 'lost') await w.warmAsked[2].fail(); else await w.warmAsked[2].answer(raw);
    await over(w, cards, raw);
  }
});
test('待命进程不在：等她的回答出了第一个字再问，不抢在她前面', async () => {
  const state = { ready: true }, w = await let_(A, PLAIN, state); state.ready = false; await grow(w, WHOLE); assert.equal(w.asked.length, 0); w.app.host.firstChar('m2'); await w.clock.advance(SECOND);
  assert.equal(w.asked.length, 1); assert.match(w.asked[0].prompt, /油条/u); await w.asked[0].answer(PLAIN); await over(w, 0, '读过了');
});
