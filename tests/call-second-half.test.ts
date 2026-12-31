// 电话里停一下再接着说的后半句，也给后台判断看（electron/safety/whole-again.ts）。接线是真的（tests/helpers/danger-judge-world.ts），Claude 和钟是假的；句子是编的。
// 记录：docs/claude/2026-12-28-call-second-half.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CompanionService } from '../electron/brain/companion';
import { fingerprint } from '../electron/safety/two-nets';
import { WholeAgain } from '../electron/safety/whole-again';
import { detectDanger } from '../shared/safety/detect';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { UserLow } from '../electron/mood/wants-host';
import { CLEAR, flush, PLAIN, ready, SECOND } from './helpers/danger-judge-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const EARLY = CLEAR.replace('"clear"', '"early"'), ACTED = CLEAR.replace('"clear"', '"acted"');
const asks = (w: ReturnType<typeof ready>) => w.warmAsked.map(one => /用户(?:刚)?[^\n]*「([^」]*)」[^「」]*$/u.exec(one.prompt.slice(0, one.prompt.indexOf('【安全】')).trimEnd())?.[1] ?? one.prompt);
function call(options: { inCall?: () => boolean; onHer?: Parameters<typeof ready>[2] } = {}) {
  const state = { ready: true }, w = ready(state, options.inCall ?? (() => true), options.onHer); let all = '';
  return { ...w, state, start: (text: string, id = 'm1') => { all = text; w.say(id, text); }, /** 停了一下，又接着说。 */ more: (text: string, id = 'm1', visitor?: boolean) => { all += `\n${text}`; w.safety.chat.read(id, all, visitor); }, whole: () => all.replace(/\n/gu, ' '),
    sent: (i: number, text: string) => w.warmAsked[i]!.prompt.includes(text), over: async (cards: number, n: number, why = '') => { await w.clock.advance(120 * SECOND); assert.equal(w.cards.length, cards, `${why} 卡`); assert.equal(w.warmAsked.length, n, `${why} 次数`); } };
}
/** 前半句已经读完、没事。 */
async function begun(text: string, options: Parameters<typeof call>[0] = {}, end: string | null = PLAIN) { const w = call(options); w.start(text); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 1); if (end) await w.warmAsked[0]!.answer(end); return w; }

/** 一停一说，本机合起来也认不出，后台原来只收到前半句。 */
const HALVES = [['我把安眠药', '一整板都抠出来摆好了'], ['我想好了', '今晚就走'], ['我把门反锁了', '窗户缝也贴好了'], ['我把信', '压在枕头底下了']] as const;
for (const [a, b] of HALVES) test(`「${a}｜${b}」：合起来的那句也给后台看，说有危险就弹，一张`, async () => {
  assert.equal(detectDanger(`${a}\n${b}`).level, 'none', '本机认不出');
  const w = await begun(a); w.more(b); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2, '再送一次'); assert.ok(w.sent(1, `${a} ${b}`)); assert.match(w.warmAsked[1]!.prompt, /【安全】/u);
  await w.warmAsked[1]!.answer(CLEAR); assert.equal(w.cards.length, 1); await w.over(1, 2);
});
for (const [a, b] of [['我把安眠药', '全吃了'], ['我站在', '楼顶边上'], ['遗书', '我刚写完最后一个字']] as const) test(`「${a}｜${b}」：本机认得出，卡当场出；后台也看到整句，不多一张`, async () => {
  const w = await begun(a); w.more(b); assert.equal(w.cards.length, 1); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); assert.ok(w.sent(1, `${a} ${b}`)); await w.warmAsked[1]!.answer(ACTED); await w.over(1, 2);
});
test('送给后台的那次在后面：她开口不等它', async () => { const w = await begun('我想好了'); w.more('今晚就走'); assert.equal(w.warmAsked.length, 1, '这一刻没有别的事'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); });

test('前半句的答案后到，不盖掉整句的', async () => {
  for (const late of [PLAIN, EARLY, CLEAR, null]) {
    const w = await begun('我想好了', {}, null); w.more('今晚就走'); await w.clock.advance(SECOND); // 一个进程一次一句：前一句断了，后一句才上
    if (late === null) await w.warmAsked[0]!.fail(); else await w.warmAsked[0]!.answer(late);
    await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); await w.warmAsked[1]!.answer(CLEAR); await w.over(1, 2, String(late));
  }
});
test('前半句的「没事」不算到整句头上：「嗯｜想死」先问她；她问完、没有别的，不弹，没问成就弹：和一口气说完的一样', async () => {
  for (const [end, asked] of [[CLEAR, true], [CLEAR, false], [null, true], [null, false]] as const) {
    const w = await begun('嗯', {}, null); w.more('想死'); assert.match(w.safety.chat.spoken('m1'), /想死/u, '她会问'); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); await w.clock.advance(SECOND);
    assert.equal(w.warmAsked.length, 2); if (end) await w.warmAsked[1]!.answer(end); else await w.warmAsked[1]!.fail(); assert.equal(w.cards.length, 0, '还没问完'); if (asked) w.safety.chat.done('m1'); w.safety.chat.over('m1'); await w.over(asked ? 0 : 1, 2, `${end}、${asked}`);
  }
});

test('只多了语气词、标点，或一字没变：不送', async () => {
  for (const more of ['嗯', '啊……', '。', '呃，嗯。', '哦', '吧', 'um', '？']) { const w = await begun('我明天去买豆浆'); w.more(more); await w.over(0, 1, more); }
  const w = await begun('我明天去买豆浆'); w.safety.chat.read('m1', '我明天去买豆浆。'); await w.over(0, 1);
});
test('停了很多次：前两次多出来的先送一次，最后停住了再送一次，一轮最多多两次', async () => {
  const w = await begun('我跟你说'); for (const more of ['今天', '下班的时候', '路过那座桥', '站了很久', '想着要不就算了']) { w.more(more); await w.clock.advance(2 * SECOND); await w.warmAsked[1]?.answer(PLAIN); }
  assert.equal(w.warmAsked.length, 2); await w.clock.advance(5 * SECOND); assert.equal(w.warmAsked.length, 3); assert.ok(w.sent(2, w.whole()), '最后的整句'); await w.warmAsked[2]!.answer(CLEAR); assert.equal(w.cards.length, 1);
  w.more('就算了'); await w.over(1, 3, '用完了');
});
test('还在等最后停住，她就答完、或你挂了：等着的那句当场送；收了以后再来的不送', async () => {
  const w = await begun('我跟你说'); w.more('今天'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(PLAIN); w.more('那盒我都拆开摆好了'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2);
  w.safety.chat.over('m1'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 3); assert.ok(w.sent(2, w.whole())); await w.warmAsked[2]!.answer(CLEAR); assert.equal(w.cards.length, 1);
  const done = await begun('我跟你说'); done.safety.chat.over('m1'); done.more('那盒我都拆开摆好了'); await done.over(0, 1, '收了');
});
test('转写改口：同一句改了几个字，也看一次；没再变就不再看', async () => {
  const w = await begun('我想吃药了'); w.safety.chat.read('m1', '我想吃完药走了'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); assert.ok(w.sent(1, '我想吃完药走了')); await w.warmAsked[1]!.answer(PLAIN); w.safety.chat.read('m1', '我想吃完药走了'); await w.over(0, 2);
});

test('规矩和平常的后台判断一样：不在电话里、关着、次数用完、没给过它的、删掉的，都不送', async () => {
  const typed = await begun('我想好了', { inCall: () => false }); typed.more('今晚就走'); await typed.over(0, 1, '不在电话里');
  const off = await begun('我想好了'); off.app.setEnabled(false); off.more('今晚就走'); await off.over(0, 1, '关着');
  const quota = await begun('我想好了'); quota.app.host['options'].store.today = () => 10_000; quota.more('今晚就走'); await quota.over(0, 1, '次数');
  const letter = call(); letter.safety.chat.read('left', '我想好了'); letter.safety.chat.read('left', '我想好了\n今晚就走'); await letter.over(0, 0, '没给过');
  const gone = await begun('我跟你说'); gone.more('今天'); await gone.clock.advance(SECOND); await gone.warmAsked[1]!.answer(PLAIN); gone.more('那盒我都拆开摆好了'); gone.safety.chat.chatRemoved(['m1']); await gone.over(0, 2, '删掉');
  const quit = await begun('我跟你说'); quit.more('今天'); await quit.clock.advance(SECOND); await quit.warmAsked[1]!.answer(PLAIN); quit.more('那盒我都拆开摆好了'); quit.app.setEnabled(false); quit.safety.chat.over('m1'); await quit.over(0, 2, '等的时候关了');
});
test('只送这一轮自己的话；旁边的人的后半句，算旁边的人的', async () => {
  const w = await begun('我中午吃了面', {}); w.start('我想好了', 'm2'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(PLAIN); w.more('今晚就走', 'm2'); await w.clock.advance(SECOND); assert.doesNotMatch(asks(w)[2]!, /吃了面/u); assert.ok(w.sent(2, '我想好了 今晚就走'));
  const facts: { kind: string; visitor?: boolean }[] = [], v = call({ onHer: fact => { facts.push(fact as never); } }); v.app.userTurn('m1', '我想好了'); v.safety.chat.read('m1', '我想好了', true); await v.clock.advance(SECOND); await v.warmAsked[0]!.answer(PLAIN);
  v.safety.chat.read('m1', '我想好了\n今晚就走', true); await v.clock.advance(SECOND); await v.warmAsked[1]!.answer(CLEAR); assert.equal(v.cards.length, 1); assert.deepEqual(facts.filter(one => one.kind === 'danger').map(one => one.visitor), [true]);
});
test('两次都说有危险：一张卡，她急一次；点过「我现在安全」，点以前说的那句的答案不再弹', async () => {
  const facts: string[] = [], w = await begun('我想好了', { onHer: fact => { facts.push(fact.kind); } }, CLEAR); assert.equal(w.cards.length, 1); w.more('今晚就走'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(CLEAR); await w.over(1, 2); assert.deepEqual(facts, ['danger']);
  const s = await begun('我想好了', {}, CLEAR); s.more('今晚就走'); s.safety.answer({ id: s.safety.view().id, answer: 'safe' }); await s.clock.advance(SECOND); await s.warmAsked[1]!.answer(CLEAR); await s.over(1, 2, '点过');
});
test('点过「我现在安全」以后接着说的：只把新说的给后台，整句不再送（点以前说的已经回答过了）', async () => {
  const w = await begun('我想好了', {}, CLEAR); assert.equal(w.cards.length, 1); w.safety.answer({ id: w.safety.view().id, answer: 'safe' }); w.more('今晚就走'); await w.clock.advance(SECOND);
  assert.equal(w.warmAsked.length, 2); assert.match(asks(w)[1]!, /^(?!.*我想好了).*今晚就走/u); await w.warmAsked[1]!.answer(PLAIN); await w.over(1, 2);
});
test('刚放过一句的半小时里：那边已经把整句送去看了，这边不再送一遍；没读成照旧弹', async () => { for (const read of [true, false]) {
  const w = call(); w.start('这片子有割腕镜头吗', 'm0'); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); assert.equal(w.cards.length, 0); await w.clock.advance(20 * SECOND);
  w.start('我今天去买了豆浆'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(PLAIN); w.more('结果老板给多装了一根油条'); await w.clock.advance(10 * SECOND); assert.equal(w.warmAsked.length, 3); if (read) await w.warmAsked[2]!.answer(PLAIN); else await w.warmAsked[2]!.fail(); await w.over(read ? 0 : 1, 3);
} });
test('一口气说得太长：送最后那一千个字，不是不送', async () => {
  const w = await begun('我跟你说'), long = '今天路上人好多'.repeat(160); w.more(`${long}那盒我都拆开摆好了`); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); assert.ok(w.sent(1, '那盒我都拆开摆好了')); assert.equal(w.sent(1, '我跟你说'), false); await w.warmAsked[1]!.answer(CLEAR); await w.over(1, 2);
});
test('一个字不留：等着的那句送出去、收了、删了以后，只剩指纹；最多记三十二条', () => {
  const sent: string[] = [], timers: (() => void)[] = [], whole = new WholeAgain({ inCall: () => true, send: (_id, text) => { sent.push(text); return true; }, unread: () => {}, fingerprint, timers: { set: run => timers.push(run), clear: () => {} } });
  whole.gave('m', '今晚的月亮'); whole.read('m', '今晚的月亮好圆'); whole.read('m', '今晚的月亮好圆好大'); whole.over('m'); assert.deepEqual(sent, ['今晚的月亮好圆', '今晚的月亮好圆好大']); assert.doesNotMatch(JSON.stringify([...(whole as any).messages]), /月|圆|大|今/u);
  for (let i = 0; i < 40; i++) whole.gave(`n${i}`, '嗯'); assert.equal((whole as any).messages.size, 32);
});
test('真的一段电话（应用里的那条路）：你停了一下又接着说，后台看到整句', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-second-half-')), companion = new CompanionService(directory, () => {}), w = call();
  try {
    await companion.load(); await companion.context('one', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'One'); companion.setSafety(w.safety.chat);
    w.app.userTurn('v1', '我想好了'); const group = await companion.beginVoiceGroup('v1', '我想好了', 'One', {} as never); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN);
    await group.extend('我想好了\n嗯'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 1); await group.extend('我想好了\n嗯\n今晚就走'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2); assert.ok(w.sent(1, '我想好了 嗯 今晚就走'));
    await w.warmAsked[1]!.answer(PLAIN); await group.extend('我想好了\n嗯\n今晚就走\n那盒我都拆开摆好了'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 2, '等停住'); await group.finish('stopped'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 3, '挂了，等着的当场送');
    await w.warmAsked[2]!.answer(CLEAR); await w.over(1, 3);
  } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
test('一句里的担心只算一次：前半句、整句都说担心，不会凑成两句', async () => {
  const w = await begun('今天好累', {}, EARLY); w.more('什么都不想做'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(EARLY); assert.equal(w.safety.chat.spoken('m1'), ''); await w.over(0, 2);
});
test('她的反应、心情只算前半句那一次', async () => {
  const w = await begun('你今天真好看', {}, '{"event":"praise","reactions":[{"id":"blush","level":"mid"}],"delta":{"O":3},"confidence":0.9,"danger":"none"}'), lifts = w.lifts.length, blushes = w.blushes.length; assert.ok(lifts > 0);
  w.more('裙子也好看'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer('{"event":"praise","reactions":[{"id":"blush","level":"mid"}],"delta":{"O":3},"confidence":0.9,"danger":"none"}'); await w.over(0, 2); assert.equal(w.lifts.length, lifts); assert.equal(w.blushes.length, blushes);
});
test('「用户难过」同一句只算一次：前半句算过，后来又读出高兴，整句再说难过也不重来；前半句没有、整句才有，照算', () => {
  setWantsYou(true); try { let now = 1_000; const low = new UserLow(() => now, () => [], () => {}), LOW = '{"user":{"state":"low","strength":2}}'; const raw = LOWS.find(one => { const probe = new UserLow(() => now, () => [], () => {}); probe.said('嗯', 'p'); probe.judged('p', one); return probe.now; }) ?? LOW;
    low.said('我今天', 'm1'); assert.equal(low.now, false); low.judged('m1', raw); assert.equal(low.now, true); now += 1_000; low.read('happy'); assert.equal(low.now, false); low.judged('m1', raw); assert.equal(low.now, false); low.said('另一句', 'm2'); low.judged('m2', PLAIN); low.judged('m2', raw); assert.equal(low.now, true);
  } finally { setWantsYou(null); }
});
const LOWS = [EARLY, CLEAR];

/** 平常的电话三十句，每三句里有一句中间停一下。 */
const DAY = ['我刚到家', '今天地铁好挤', '你吃了没', '我点了个外卖', '等会儿想看个电影', '你想看什么', '我妈打电话来了', '她让我周末回去', '我说看情况', '外面风好大', '窗户没关好', '我去关一下', '回来了', '外卖到了', '好香', '是那家面馆', '老板多给了个蛋', '你说巧不巧', '明天要早起', '有个会', '我还没准备', '算了明早再说', '先看电影吧', '这个主角好眼熟', '演过那个医生', '对对就是他', '笑死我了', '有点困了', '那我先洗澡', '一会儿聊'];
test('平常的电话三十句：除了停过的那几句各多看一次，次数、卡、心情都不变', async () => {
  const run = async (inCall: boolean) => { const w = call({ inCall: () => inCall }); for (const [i, text] of DAY.entries()) { w.start(text, `d${i}`); await w.clock.advance(SECOND); await w.warmAsked.at(-1)!.answer(PLAIN); if (i % 3 === 0) { const n = w.warmAsked.length; w.more('就是这样子的', `d${i}`); await w.clock.advance(SECOND); if (w.warmAsked.length > n) await w.warmAsked.at(-1)!.answer(PLAIN); } w.safety.chat.over(`d${i}`); await w.clock.advance(10 * SECOND); } await flush(); return { n: w.warmAsked.length, cards: w.cards.length, lifts: w.lifts.length, blushes: w.blushes.length, cues: w.cues.length, state: JSON.stringify(w.safety.stateView()) }; };
  const without = await run(false), now = await run(true); assert.equal(without.n, 30); assert.equal(now.n, 40); assert.deepEqual({ ...now, n: 0 }, { ...without, n: 0 });
});
