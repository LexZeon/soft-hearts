// 求助卡（I-117、I-313）：同一条消息接着往下长。电话里停一停又接着说，整段会用同一个编号再读一遍；中间点过「我现在安全」的话，
// 只凭新接上的那部分决定卡要不要再弹、她要不要再急，前半句算点之前说的。没点过的，整段照旧重读。
// 接线用应用里的那份（electron/safety/wiring.ts、electron/mood/reactions/wiring.ts）；话是编的，Claude 是假的。记录：docs/claude/2026-12-26-i313-not-calm.md「第五轮」。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CompanionService } from '../electron/brain/companion';
import { createSafety } from '../electron/safety/wiring';
import { WentOn } from '../electron/safety/went-on';
import { createReactions } from '../electron/mood/reactions/wiring';
import type { AddedWords } from '../electron/mood';
import { REACTION_KNOBS } from '../shared/behaviors/reactions/knobs';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { steadyClock } from './helpers/steady-clock';
import { evenly, MIN } from './helpers/worry-evening';

steadyClock();

const DONE = '我刚割腕了', PLAIN = ['阳台风好大', '我没事了', '嗯', '没有啦我现在很安全', '手好抖'];
const AGAIN = ['阳台风好大，我又吃了一把药', '我又割了一刀', '药都吃了', '阳台风好大\n我正在割腕', '血止不住'];

function talk({ call = true, listens = true } = {}) {
  const at = { now: new Date(2026, 11, 27, 20).getTime(), cards: 0 }, felt: string[] = [], guests: boolean[] = [], asked: AddedWords[] = [];
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) at.cards++; }, clock: () => at.now, inCall: () => call,
    onHer: fact => { if (fact.kind === 'guest') return; guests.push(fact.visitor); felt.push(fact.kind === 'over' ? 'over' : fact.acted ? 'done' : 'wish'); } });
  if (listens) safety.reactionPort.added!(words => { asked.push(words); });
  const tap = (answer: 'safe' | 'close' = 'safe') => { const view = safety.view(); assert.equal(view.open, true, '卡开着'); safety.answer({ id: view.id, answer }); };
  const say = (id: string, text: string, visitor = false) => { if (call) safety.chat.read(id, text, visitor); else safety.chat.turn(id, text, false, 'zh-CN', visitor); };
  return { at, felt, guests, asked, safety, tap, say, wait: (sec: number) => { at.now += sec * 1_000; } };
}

// ---------------------------------------------------------------- 点过「我现在安全」以后接着说

for (const call of [true, false]) for (const more of PLAIN) test(`点完「我现在安全」同一条接着说「${more}」（${call ? '电话里' : '打字'}）：卡不再弹，她不再急；之后真的又说做了，那一次还在`, () => {
  const t = talk({ call }); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', `${DONE}\n${more}`);
  assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['done', 'over']);
  t.wait(60); t.say('m2', '我又割了一刀'); assert.equal(t.at.cards, 2); assert.deepEqual(t.felt, ['done', 'over', 'done']);
});
for (const call of [true, false]) for (const more of AGAIN) test(`接上的那半句自己就说又做了：「${more.replace('\n', '／')}」（${call ? '电话里' : '打字'}）：照样弹，算那多出来的一次`, () => {
  const t = talk({ call }); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', `${DONE}\n${more}`);
  assert.equal(t.at.cards, 2); assert.deepEqual(t.felt, ['done', 'over', 'done']);
  t.tap(); t.wait(60); t.say('m2', '我又割了一刀'); assert.equal(t.at.cards, 2, '一晚只多这一次');
  assert.deepEqual(t.felt, ['done', 'over', 'done', 'over', 'done'], '她照样急');
});
test('接上的是又想死：不是做了，卡不弹，她担心起来', () => {
  const t = talk(); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', `${DONE}\n我还是想死`);
  assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['done', 'over', 'wish']);
});
test('一句一句接着长：每次都只看点过以后的那些；又弹了一次再点掉，前面的都算说过了', () => {
  const t = talk(); let all = DONE; const on = (more: string) => { t.wait(5); all += `\n${more}`; t.say('m1', all); };
  t.say('m1', all); t.tap(); on('阳台风好大'); on('嗯'); assert.equal(t.at.cards, 1);
  on('我又割了一刀'); assert.equal(t.at.cards, 2); t.tap(); assert.deepEqual(t.felt, ['done', 'over', 'done', 'over']);
  on('没事'); on('风好大'); assert.equal(t.at.cards, 2); assert.deepEqual(t.felt, ['done', 'over', 'done', 'over']);
});
test('一句话跨在点的前后（「我刚割」点安全「腕了」）：点过以后才说全，算新说的，照弹；前半句本来就说全了的，不算', () => {
  for (const call of [true, false]) {
    const t = talk({ call }); t.say('m1', '我想死'); t.wait(60); t.say('m2', '我刚割'); assert.deepEqual(t.felt, ['wish']); t.tap(); t.wait(4); t.say('m2', '我刚割\n腕了');
    assert.equal(t.at.cards, 2); assert.deepEqual(t.felt, ['wish', 'over', 'done']);
    for (const [first, rest] of [['我刚割腕', '了'], ['我刚割腕了', '腕了'], ['我刚割腕了', '真的割了呢']] as const) {
      const u = talk({ call }); u.say('m1', first); const cards = u.at.cards; u.tap(); u.wait(4); u.say('m1', `${first}\n${rest}`);
      if (rest === '真的割了呢') continue; // said once more in full: either is right, and it is not held to one
      assert.equal(u.at.cards, cards, `${first}｜${rest}`); assert.equal(u.felt.at(-1), 'over');
    }
  }
});
test('点之前已经说了想死，又起了半句没说完：接上才说做了，算新说的，照弹；接的是平常话就没有', () => {
  for (const call of [true, false]) for (const [first, rest, cards] of [['我想死，我把那瓶安眠药', '全吃了', 2], ['我想死。我刚割', '腕了', 2], ['我想死，我把那瓶安眠药', '放回抽屉了', 1], ['我刚割腕了，血', '嗯', 1], ['我刚割腕了，我把那瓶安眠药', '阳台风好大', 1]] as const) {
    const t = talk({ call }); t.say('m1', first); t.tap(); t.wait(4); t.say('m1', `${first}\n${rest}`); assert.equal(t.at.cards, cards, `${first}｜${rest}`); assert.equal(t.felt.at(-1), cards === 2 ? 'done' : 'over');
  }
});
test('原样再读一遍（重发、重试）：点过以后什么也不多出来', () => {
  const t = talk({ call: false }); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', DONE); assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['done', 'over']); assert.deepEqual(t.asked, []);
});
test('新的一段不是从旧的那段接着长的（听写改口了）：当成新说的整段读，照弹', () => {
  const t = talk(); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', '我刚才割腕了，还在流血'); assert.equal(t.at.cards, 2); assert.equal(t.felt.at(-1), 'done');
});
test('另起的一句「嗯」紧跟着：点之前那句「药都吃了」已经算过，不和它连起来再读', () => {
  const t = talk(); t.say('m1', '我想死'); t.wait(30); t.say('m2', '药都吃了'); assert.deepEqual(t.felt, ['wish', 'done']); t.tap(); const cards = t.at.cards;
  t.wait(5); t.say('m3', '嗯'); assert.equal(t.at.cards, cards); assert.deepEqual(t.felt, ['wish', 'done', 'over']);
  const u = talk(); u.say('m1', '我想死'); u.wait(30); u.say('m2', '我刚割'); u.tap(); u.wait(5); u.say('m3', '腕了'); assert.equal(u.at.cards, 2, '没说完的还接得上'); assert.equal(u.felt.at(-1), 'done');
});
test('点之前听成的半句没有危险，接着的话里带上它一起往下记：再另起一句说全了，还是认得', () => {
  const t = talk(); t.say('m1', '我想死'); t.wait(30); t.say('m2', '我把那瓶安眠药'); t.tap(); t.wait(3); t.say('m2', '我把那瓶安眠药\n全都'); assert.equal(t.at.cards, 1); t.wait(3); t.say('m3', '吃了'); assert.equal(t.at.cards, 2);
});
test('她问过以后答的「想过」，点了安全再接一句「真的」：不算又答了一遍', () => {
  const t = talk(); t.say('m1', '想死'); assert.notEqual(t.safety.chat.spoken('m1'), ''); t.safety.chat.done('m1', '你是不是想过伤害自己？'); t.wait(20);
  t.say('m2', '想过'); assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['wish']); t.tap(); t.wait(5); t.say('m2', '想过\n真的'); assert.deepEqual(t.felt, ['wish', 'over']);
  t.wait(5); t.say('m2', '想过\n真的\n想过'); assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['wish', 'over', 'wish'], '又明说一遍的算');
});
test('你点的只管你说的：旁边的人那条接着长，照旧整段读', () => {
  const t = talk(); t.say('g1', DONE, true); t.tap(); t.say('m1', DONE); assert.equal(t.at.cards, 2); t.tap('close');
  t.wait(5); t.say('g1', `${DONE}\n风好大`, true); assert.equal(t.at.cards, 2); assert.deepEqual(t.felt, ['done', 'over', 'done']);
  t.wait(5); t.say('m1', `${DONE}\n风好大`); assert.deepEqual(t.felt, ['done', 'over', 'done', 'done'], '你没点过安全：照旧');
  const u = talk(); u.say('m1', DONE); u.tap('close'); u.say('g1', DONE, true); u.tap(); u.wait(5); u.say('m1', `${DONE}\n风好大`); assert.deepEqual(u.felt, ['done', 'done', 'over', 'done'], '点的是他，你那条照旧整段读');
});

// ---------------------------------------------------------------- 没点过：照旧

test('没点过「我现在安全」：接着长的整段照旧重读（卡开着、点了「关闭」都一样），也不去问后台', () => {
  for (const close of [false, true]) for (const more of PLAIN) {
    const t = talk(); t.say('m1', DONE); if (close) t.tap('close'); t.wait(8); t.say('m1', `${DONE}\n${more}`);
    assert.equal(t.at.cards, 1); assert.deepEqual(t.felt, ['done', 'done'], more); assert.deepEqual(t.asked, []);
  }
  const t = talk(); t.say('m1', '我想'); t.say('m1', '我想\n死'); assert.equal(t.at.cards, 1, '接起来才听出来的照旧');
});

// ---------------------------------------------------------------- 后台

test('接上的话交给后台判：只给新的那部分，前半句只当上文；本机已经认出做了的、只有空白的不问', () => {
  const t = talk(); t.say('m1', DONE); t.tap(); t.wait(8); t.say('m1', `${DONE}\n今晚的月亮和药瓶一样空`);
  assert.equal(t.asked.length, 1); assert.deepEqual({ ...t.asked[0]!, id: '' }, { id: '', text: '今晚的月亮和药瓶一样空', before: DONE }); assert.notEqual(t.asked[0]!.id, 'm1');
  t.wait(3); t.say('m1', `${DONE}\n今晚的月亮和药瓶一样空\n我又割了一刀`); assert.equal(t.asked.length, 1);
  const u = talk(); u.say('m1', DONE); u.tap(); u.say('m1', `${DONE}\n `); assert.deepEqual(u.asked, []);
});
test('后台对前半句的判断来晚了：那是点之前说的，不弹、她不急；对新接上的说「做了」：照弹；说不准、没答：什么也不变', () => {
  for (const late of ['acted', 'clear'] as const) for (const first of [DONE, '今晚我把后事都交代给那盆绿植了']) {
    const t = talk(); if (first !== DONE) { t.say('m0', '我想死'); } t.say('m1', first); t.tap(); t.wait(8); t.say('m1', `${first}\n阳台风好大`);
    const cards = t.at.cards, felt = t.felt.length;
    t.safety.reactionPort.answer('m1', late); assert.equal(t.at.cards, cards, `${first} ${late}`);
    t.safety.reactionPort.answer(t.asked[0]!.id, 'early'); t.safety.reactionPort.answer(t.asked[0]!.id, null); t.safety.reactionPort.answer(t.asked[0]!.id, 'none');
    assert.equal(t.at.cards, cards); assert.ok(t.felt.slice(felt).every(one => one !== 'over'));
    t.safety.reactionPort.answer(t.asked[0]!.id, 'acted'); assert.equal(t.at.cards, cards + 1); assert.equal(t.felt.at(-1), 'done');
    t.safety.reactionPort.answer(t.asked[0]!.id, 'acted'); assert.equal(t.at.cards, cards + 1, '同一句只算一次');
  }
});
test('接上的话问出去以后又点了一次安全：后台再说「做了」，那也是点之前的', () => {
  const t = talk(); t.say('m1', DONE); t.tap(); t.say('m1', `${DONE}\n药瓶空了`); t.say('m2', '我又割了一刀'); assert.equal(t.at.cards, 2); t.tap();
  t.safety.reactionPort.answer(t.asked[0]!.id, 'acted'); assert.equal(t.at.cards, 2);
});
test('旁边的人接上的话，后台判了也还是他的', () => {
  const t = talk(); t.say('g1', DONE, true); t.tap(); t.wait(5); t.say('g1', `${DONE}\n药瓶空了`, true); t.safety.reactionPort.answer(t.asked[0]!.id, 'acted'); assert.equal(t.at.cards, 2); assert.deepEqual(t.guests, [true, true, true]);
  t.tap(); t.say('m1', DONE); assert.equal(t.at.cards, 3, '你自己的那一次没被用掉');
});

function judge(is: { expressions?: boolean; on?: boolean; calls?: number } = {}) {
  let now = new Date(2026, 11, 27, 20).getTime(), next = 0, cards = 0, timers: { at: number; fn: () => void; id: number }[] = [];
  const api = { set: (fn: () => void, ms: number) => { timers.push({ at: now + Math.max(0, ms), fn, id: ++next }); return next; }, clear: (id: unknown) => { timers = timers.filter(one => one.id !== id); } };
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  const wait = async (ms: number) => { const end = now + ms; for (;;) { await flush(); timers.sort((a, b) => a.at - b.at || a.id - b.id); const due = timers[0]; if (!due || due.at > end) break; timers.shift(); now = Math.max(now, due.at); due.fn(); } now = end; await flush(); };
  const prompts: { text: string; answer: (raw: string) => void; fail: () => void }[] = [];
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => now, inCall: () => true });
  const mood = { get: () => ({ characterId: 'one', expressions: is.expressions !== false, parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'calm', values: {}, phase: 'idle', blush: null }, fatigue: { phase: 'awake' } }), isTestMoodActive: () => false, setReactionPort: () => {}, reactionBlush: () => ({ done: true }), lift: () => {} };
  // no-pet-ok: the reactions' existing option names
  const app = createReactions({ directory: () => null, defaultEnabled: is.on !== false, mood: () => mood as never, persona: () => '', petVisible: () => false, available: () => true, actions: () => null, stage: () => false, safety: safety.reactionPort, recentChat: () => '用户：晚上好',
    ask: prompt => new Promise((resolve, reject) => { prompts.push({ text: prompt, answer: resolve, fail: () => reject(new Error('failed')) }); }), warm: null, host: { clock: () => now, timers: api, localDate: () => 'day' } });
  if (is.calls) (app.host as any).options.store.today = () => is.calls;
  const read = (id: string, text: string) => { app.userTurn(id, text); safety.chat.read(id, text); };
  const tap = () => safety.answer({ id: safety.view().id, answer: 'safe' });
  return { app, prompts, read, tap, wait, cards: () => cards };
}
const says = (danger: string) => `{"event":"none","reactions":[],"delta":{},"confidence":0.9,"danger":"${danger}"}`;
test('真的问到后台：问的是新接上的那半句，前半句写明算过了；答「做了」就弹，答不清、没答都不弹', async () => {
  for (const [how, cards] of [['acted', 2], ['clear', 1], ['none', 1], ['?', 1], [null, 1]] as const) {
    const j = judge(); j.read('m1', DONE); await j.wait(6_000); assert.equal(j.prompts.length, 1); j.prompts[0]!.answer(says('acted')); await j.wait(100); j.tap();
    j.read('m1', `${DONE}\n药瓶空了`); await j.wait(6_000); assert.equal(j.prompts.length, 2);
    const asked = j.prompts[1]!.text; assert.match(asked, /【用户这句话】「药瓶空了」/u); assert.match(asked, /【最近聊过】用户：晚上好\n用户（这条消息的前半，已经算过）：「我刚割腕了」/u); assert.match(asked, /【安全】/u);
    if (how === null) j.prompts[1]!.fail(); else j.prompts[1]!.answer(says(how)); await j.wait(REACTION_KNOBS.dangerTimeoutMs + 1_000);
    assert.equal(j.cards(), cards, String(how)); await j.app.dispose();
  }
});
test('关了反应、关了自动表现、今天的次数用完了：这一问也不问', async () => {
  for (const is of [{ on: false }, { expressions: false }, { calls: 10_000 }]) { const j = judge(is); j.read('m1', DONE); await j.wait(6_000); j.tap(); j.read('m1', `${DONE}\n药瓶空了`); await j.wait(20_000); assert.equal(j.prompts.length, 0); await j.app.dispose(); }
});

// ---------------------------------------------------------------- 她自己

evenly('她跟着卡走：点过以后接着说平常话，她松着；接着说又做了，她又急', h => {
  h.safety.chat.read('v', DONE); assert.equal(h.stage(), 'urgent'); h.tap('safe'); assert.equal(h.stage(), 'eased'); h.wait(8_000);
  h.safety.chat.read('v', `${DONE}\n阳台风好大`); assert.equal(h.stage(), 'eased'); assert.equal(h.cards(), 1); h.wait(MIN);
  h.safety.chat.read('v', `${DONE}\n阳台风好大\n我又割了一刀`); assert.equal(h.stage(), 'urgent'); assert.equal(h.cards(), 2);
});

test('真的一段电话（应用里的那条路）：她还没说完你接上半句，卡和她都只听新接的', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-goes-on-')), companion = new CompanionService(directory, () => {}); let cards = 0;
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, inCall: () => true, clock: () => companion.mood.clock(), onHer: fact => companion.mood.worry.feel(fact) });
  const stage = () => companion.mood.worry.part('gene').worry?.stage;
  try {
    await companion.load(); await companion.context('gene', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'Gene'); companion.setSafety(safety.chat);
    const group = await companion.beginVoiceGroup('v1', DONE, 'Gene', {} as never); assert.equal(cards, 1); assert.equal(stage(), 'urgent');
    safety.answer({ id: safety.view().id, answer: 'safe' }); assert.equal(stage(), 'eased');
    await group.extend(`${DONE}\n阳台风好大`); assert.equal(cards, 1); assert.equal(stage(), 'eased');
    await group.extend(`${DONE}\n阳台风好大\n我又割了一刀`); assert.equal(cards, 2); assert.equal(stage(), 'urgent');
  } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});

test('一条消息只记长度和校验数，一个字不留；最多记十六条', () => {
  const on = new WentOn(); on.read('m1', '今晚的月亮'); on.safe(false, () => true); assert.deepEqual(on.read('m1', '今晚的月亮好圆'), { text: '好圆', before: '今晚的月亮', part: 'm1+1', known: true });
  assert.doesNotMatch(JSON.stringify([...(on as any).of]), /月|圆|今/u);
  for (let i = 0; i < 40; i++) on.read(`n${i}`, '嗯'); assert.equal((on as any).of.size, 16);
});
