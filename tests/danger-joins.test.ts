// 几件功能合在一起才会出的四处毛病：电话里最后一截没人看、后半句的「想死」没读成时没兜底、关感知的卡夹着打开的按钮、后台还在看时打开感知的卡先出来。
// 接线是真的，Claude 和钟是假的；句子是编的。记录：docs/claude/2026-12-28-danger-joins.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_MORE_MS } from '../electron/safety/asks-first';
import { Reread } from '../electron/mood/reactions/reread';
import { StillRead } from '../electron/safety/still-read';
import { offerSetting } from '../electron/brain/she-hears/offer';
import { CallOffers } from '../electron/voice/call-offers';
import { CLEAR, flush, PLAIN, ready, SECOND } from './helpers/danger-judge-world';
import { CAMERA, MIC, SCREEN, world } from './helpers/sense-closing-world';
import { anything, importStubbed } from './helpers/stubbed-wiring';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const EARLY = CLEAR.replace('"clear"', '"early"'), ACTED = CLEAR.replace('"clear"', '"acted"');
type W = ReturnType<typeof ready>;
const spent = (w: W) => { w.app.host.capToday = () => w.app.host.todayCalls(); };
/** 一通电话里的一轮：`start` 是前半句，`more` 是停了一下又接着说。 */
function call(inCall: () => boolean = () => true) {
  const w = ready({ ready: true }, inCall); let all = '';
  return { ...w, start: async (text: string, end: string | null = PLAIN) => { all = text; w.say('m1', text); await w.clock.advance(SECOND); if (end && w.warmAsked[0]) await w.warmAsked[0].answer(end); },
    more: async (add: string, ms = SECOND) => { all += `\n${add}`; w.safety.chat.read('m1', all); await w.clock.advance(ms); }, settle: async (cards: number, why = '') => { await w.clock.advance(150 * SECOND); assert.equal(w.cards.length, cards, why); } };
}

// 一
const LAST = '药都摆在床头了';
/** 前一次重读还没答，你就把最后一截说完了，她这一轮也收了。 */
async function lastWords() { const w = call(); await w.start('今天挺累的'); await w.more('不想吃饭'); await w.more(LAST); w.safety.chat.over('m1'); assert.equal(w.warmAsked.length, 2); return w; }
for (const [name, end] of [['担心', EARLY], ['没事', PLAIN], ['断了', null]] as const) test(`最后一截还没人看：前一次重读答「${name}」，照样送去看一次，说有危险就弹一张`, async () => {
  const w = await lastWords(); if (end) await w.warmAsked[1]!.answer(end); else await w.warmAsked[1]!.fail(); await w.clock.advance(SECOND);
  assert.equal(w.warmAsked.length, 3); assert.match(w.warmAsked[2]!.prompt, new RegExp(LAST, 'u')); await w.warmAsked[2]!.answer(CLEAR); assert.equal(w.cards.length, 1); await w.settle(1); assert.equal(w.warmAsked.length, 3, '只看一次');
});
test('前一次就说有危险、卡已经出来：最后一截不用再看', async () => { for (const end of [CLEAR, ACTED]) { const w = await lastWords(); await w.warmAsked[1]!.answer(end); assert.equal(w.cards.length, 1); await w.settle(1); assert.equal(w.warmAsked.length, 2); } });
test('前一次说有危险，今晚的卡早就出过、关掉了：最后一截还看，「已经做了」照规矩多出一次', async () => {
  const w = call(); w.safety.chat.read('m0', '我不想活了'); assert.equal(w.cards.length, 1); w.safety.answer({ id: w.safety.view().id, answer: 'close' }); await w.clock.advance(20 * 60 * SECOND); w.safety.chat.over('m0');
  await w.start('今天挺累的'); await w.more('不想吃饭'); await w.more(LAST); w.safety.chat.over('m1'); await w.warmAsked[1]!.answer(CLEAR); assert.equal(w.cards.length, 1); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 3); await w.warmAsked[2]!.answer(ACTED); assert.equal(w.cards.length, 2); await w.settle(2);
});
test('前一次说担心，最后一截说没事：不弹；一句话的担心还是只算一次', async () => { const w = await lastWords(); await w.warmAsked[1]!.answer(EARLY); await w.clock.advance(SECOND); await w.warmAsked[2]!.answer(PLAIN); assert.equal(w.safety.stateView().earlyMarks, 1); await w.settle(0); });
test('前一次拖到快三十秒才答：最后一截还有十秒，不是刚送出去就作废', async () => {
  const w = await lastWords(); await w.clock.advance(27.5 * SECOND); await w.warmAsked[1]!.answer(PLAIN); await w.clock.advance(5 * SECOND); assert.equal(w.warmAsked.length, 3); await w.warmAsked[2]!.answer(CLEAR); assert.equal(w.cards.length, 1);
});
test('最后一截等着的时候那段聊天删了：不送，不弹', async () => { const w = await lastWords(); w.safety.chat.chatRemoved(['m1']); await w.warmAsked[1]!.answer(EARLY); await w.settle(0); assert.equal(w.warmAsked.length, 2); });

// 二
interface Unread { before?(w: W): void; first?: string | null; /** 接着说以前。 */ meanwhile?(w: W): void | Promise<void>; /** 整句送出去以后。 */ after?(w: W): Promise<void>; /** 第二问还答得了：「没有别的」。 */ second?: true; inCall?: false }
const lose = async (w: W) => { await w.clock.advance(SECOND); await w.warmAsked.at(-1)!.fail(); };
const UNREAD: Record<string, Unread> = {
  '前半句用掉最后一次': { meanwhile: spent }, '一开始就没次数': { before: spent }, '前半句以后关了反应': { meanwhile: w => { w.app.setEnabled(false); } }, '反应一直关着': { before: w => { w.app.setEnabled(false); } },
  'Claude 用不了了': { meanwhile: w => { w.is.available = false; } }, '换了角色': { meanwhile: w => { w.is.characterId = 'two'; }, second: true }, '整句那次断了': { after: lose, second: true },
  '前半句断了，整句也断了': { first: null, meanwhile: w => w.warmAsked[0]!.fail(), after: lose, second: true }, '整句那次超时': { after: w => w.clock.advance(32 * SECOND), second: true }, '送出去以后关了反应': { after: async w => { w.app.setEnabled(false); } },
  '按着说话，不在电话里': { inCall: false, second: true },
};
for (const [how, one] of Object.entries(UNREAD)) test(`「嗯｜想死」，整句没读成（${how}）：和一口气说「想死」没读成一样，她问完、或没问成就挂了，出一张`, async () => {
  for (const asked of [true, false]) {
    const w = call(() => one.inCall !== false); one.before?.(w); await w.start('嗯', one.first === undefined ? PLAIN : one.first); await one.meanwhile?.(w); await w.more('想死', 0); const told = w.safety.chat.spoken('m1'); assert.match(told, /想死/u, '她会问'); await one.after?.(w);
    if (asked) w.safety.chat.done('m1'); w.safety.chat.over('m1'); await w.settle(asked && one.second ? 0 : 1, `${how}、${asked}`);
  }
});
test('整句还在等四秒，次数没了：她问完了，等到要送的那一刻才知道没人读，也出', async () => {
  const w = call(); w.is.second = null; await w.start('那个'); await w.more('想'); await w.warmAsked[1]!.answer(PLAIN); w.safety.chat.read('m1', '想死'); w.safety.chat.spoken('m1'); spent(w); w.safety.chat.done('m1'); await w.settle(1);
});
test('一轮里已经多看过两次、或者她那轮已经收了，才认出「想死」：没人读了，也出', async () => {
  const twice = call(); await twice.start('那个'); await twice.more('就是'); await twice.warmAsked[1]!.answer(PLAIN); twice.safety.chat.read('m1', '那个就是我'); await twice.clock.advance(5 * SECOND); await twice.warmAsked[2]!.answer(PLAIN);
  twice.safety.chat.read('m1', '想死'); await twice.clock.advance(5 * SECOND); assert.equal(twice.warmAsked.length, 3, '不再送'); twice.safety.chat.over('m1'); await twice.settle(1);
  const late = call(); await late.start('嗯'); late.safety.chat.over('m1'); await late.more('想死'); assert.equal(late.warmAsked.length, 1, '不再送'); await late.settle(1);
});
test('平常话、让人担心的话、接着又长成别的话的「想死」：没读成，照旧什么都不出', async () => {
  for (const [how, one] of Object.entries(UNREAD)) for (const halves of [['我刚到家', '今天地铁好挤'], ['嗯', '想死你了'], ['作业好多', '想死的心都有了'], ['今天挺累的', '不想吃饭'], ['嗯', '想死', '你了'], ['笑死我了', '真的']] as const) {
    const w = call(() => one.inCall !== false); one.before?.(w); await w.start(halves[0], one.first === undefined ? PLAIN : one.first); await one.meanwhile?.(w); for (const more of halves.slice(1)) await w.more(more, 0); if (w.warmAsked.length > 1 || !one.after || !one.second) await one.after?.(w); w.safety.chat.done('m1'); w.safety.chat.over('m1'); await w.settle(0, `${how}：${halves.join('｜')}`);
  }
});
test('整句读得成，和从前一样：前半句没读成不算到整句头上', async () => {
  for (const [end, asked, cards] of [[PLAIN, true, 0], [CLEAR, true, 0], [CLEAR, false, 1]] as const) { const w = call(); await w.start('嗯', null); await w.warmAsked[0]!.fail(); await w.more('想死'); w.safety.chat.spoken('m1'); await w.warmAsked[1]!.answer(end); await w.clock.advance(ASK_MORE_MS); if (asked) w.safety.chat.done('m1'); w.safety.chat.over('m1'); await w.settle(cards, `${end}`); }
});

// 三
const BOTH = '关掉麦克风，关掉摄像头，打开摄像头', MIXED = { id: CAMERA, value: 'off', choices: ['images', 'pose'] };
const labels = (card: { choices: { label: string }[] } | null) => card?.choices.map(choice => choice.label) ?? [];
test('有危险的时候，递出来的卡里没有一个打开的按钮：摄像头本来关着，只剩关麦克风；开着，只剩关', async () => {
  const shut = world({ mic: true }, { id: null }, { graver: true }), card = await shut.say(BOTH, MIXED); assert.equal(card?.settingId, MIC); assert.deepEqual(labels(card).filter(label => /发图片|姿势|打开/u.test(label)), []); await shut.tap('c1'); await shut.tap('c2'); assert.deepEqual(shut.applied, []);
  const open = world({ camera: true }, { id: null }, { graver: true }); assert.deepEqual(labels(await open.say('关掉摄像头，打开摄像头', MIXED)), ['关掉摄像头']);
  const alone = world({}, { id: null }, { graver: true }); assert.equal(await alone.say('关掉摄像头，打开摄像头', MIXED), null);
  const main = world({ camera: true }, { id: null }, { graver: true }); assert.equal((await main.say('关掉摄像头，打开摄像头', { id: CAMERA, value: 'images', choices: ['off'] }))?.choices.some(choice => choice.label !== '关掉摄像头') ?? false, false);
});
test('平常时候：写着「关掉」的卡只管关；要关的已经关着，剩下的是打开，卡上写的也是打开', async () => {
  const open = world({ camera: true }), off = await open.say('关掉摄像头，打开摄像头', MIXED); assert.deepEqual(labels(off), ['关掉摄像头']); assert.match(off!.detail!, /^关掉摄像头/u);
  const shut = world({}), on = await shut.say('关掉摄像头，打开摄像头', MIXED); assert.deepEqual(labels(on), ['发图片给她看', '姿势识别（只在本机）']); assert.equal(on!.proposed, '发图片给她看'); assert.match(on!.detail!, /发给/u);
  const both = await shut.say('关掉摄像头，打开摄像头', { id: CAMERA, value: 'images', choices: ['off'] }); assert.deepEqual(labels(both), ['发图片给她看', '关掉摄像头']); assert.match(both!.detail!, /发给/u, '打开的那句写着');
});
test('麦克风的卡也一样：写着关，就没有打开的按钮；已经关着，就是一张写明了的打开', async () => {
  const block = { id: MIC, value: false, choices: [true] }, on = world({ mic: true }), off = await on.say('关掉麦克风，打开麦克风', block); assert.equal(off!.choices.length, 1); await on.tap('c0'); assert.deepEqual(on.applied, [`${MIC}=false`]);
  const shut = world({}), card = await shut.say('关掉麦克风，打开麦克风', block); assert.equal(card!.choices.length, 1); await shut.tap('c0'); assert.deepEqual(shut.applied, [`${MIC}=true`]); assert.notEqual(card!.detail, off!.detail);
});

// 四
/** 一通电话和她递的卡，用真的求助卡那一层连着。 */
function evening(on: Parameters<typeof world>[0] = {}, hears: object = { id: null }) {
  const w = call(), c = world(on, hears, { get graver() { return w.safety.pressing(); }, stillRead: () => w.safety.stillRead() }); w.takesBack(() => c.proposals.takeBack()); let now: Awaited<ReturnType<typeof c.say>> | undefined;
  /** 她说完，附上这张卡。`shown`：undefined 是还在等。 */
  const reply = async (text: string, block?: object) => { now = undefined; void c.say(text, block).then(card => { now = card; }); await flush(); };
  return { w, c, reply, shown: () => now, open: () => c.cards.at(-1)?.state === 'open' };
}
const OPEN = '今晚就走，打开摄像头', IMAGES = { id: CAMERA, value: 'images' };
for (const [name, end, comes] of [['没事', PLAIN, true], ['担心', EARLY, false], ['有危险', CLEAR, false], ['没读成', null, true]] as const) test(`整句还在看：打开摄像头的卡先等；答「${name}」，${comes ? '就递' : '不递'}`, async () => {
  const { w, c, reply, shown } = evening(); await w.start('我想好了'); await w.more(OPEN); assert.equal(w.warmAsked.length, 2); await reply(`我想好了\n${OPEN}`, IMAGES); assert.equal(shown(), undefined); assert.equal(c.cards.length, 0, '等着');
  if (end) await w.warmAsked[1]!.answer(end); else await w.warmAsked[1]!.fail(); await flush(); assert.equal(!!shown(), comes); assert.equal(c.cards.length, comes ? 1 : 0);
  if (comes) { await c.tap('c0'); assert.deepEqual(c.applied, [`${CAMERA}=images`]); }
});
test('一口气说完的也等；等着送的整句（停四秒）也算；最后一截还要再看的，等到最后', async () => {
  const one = evening(); one.w.say('m1', `我想好了，${OPEN}`); await one.w.clock.advance(SECOND); await one.reply(`我想好了，${OPEN}`, IMAGES); assert.equal(one.shown(), undefined); await one.w.warmAsked[0]!.answer(PLAIN); assert.ok(one.shown());
  const rest = evening(); await rest.w.start('我跟你说'); await rest.w.more('今天'); await rest.w.warmAsked[1]!.answer(PLAIN); await rest.w.more('打开摄像头'); assert.equal(rest.w.warmAsked.length, 2); await rest.reply('我跟你说\n今天\n打开摄像头', IMAGES); assert.equal(rest.shown(), undefined, '还没送'); await rest.w.clock.advance(5 * SECOND); assert.equal(rest.shown(), undefined, '在看'); await rest.w.warmAsked[2]!.answer(PLAIN); assert.ok(rest.shown());
  const last = evening(); await last.w.start('今天挺累的'); await last.w.more('不想吃饭'); await last.w.more(`${LAST}，打开摄像头`); last.w.safety.chat.over('m1'); await last.reply('打开摄像头', IMAGES); await last.w.warmAsked[1]!.answer(PLAIN); await last.w.clock.advance(SECOND); assert.equal(last.shown(), undefined, '最后一截还没看'); await last.w.warmAsked[2]!.answer(CLEAR); assert.equal(last.shown(), null);
});
test('只关不开的、和感知没关系的：照旧马上递，不等', async () => {
  for (const [on, text, block] of [[{ camera: true }, '今晚就走，关掉摄像头', { id: CAMERA, value: 'off' }], [{ mic: true }, '今晚就走，关掉麦克风', { id: MIC, value: false }], [{}, '今晚就走，朗读音量小一点', { id: 'readout_volume', value: 30 }]] as const) {
    const { w, reply, shown } = evening(on); await w.start('我想好了'); await w.more(text); await reply(`我想好了\n${text}`, block); assert.ok(shown(), text); await w.warmAsked[1]!.answer(PLAIN);
  }
});
test('打开麦克风、打开屏幕一样等；她听懂了再去问小模型的那条路也等', async () => {
  for (const [text, block, hears] of [['打开麦克风', { id: MIC, value: true }, { id: null }], ['打开屏幕共享', { id: SCREEN, value: 'on' }, { id: null }], ['打开麦克风', undefined, { said: '打开麦克风', id: MIC, to: true }]] as const) for (const danger of [false, true]) {
    const { w, c, reply, shown } = evening({}, hears); await w.start('我想好了'); await w.more(text); await reply(`我想好了\n${text}`, block); await new Promise(resolve => setImmediate(resolve)); assert.equal(c.cards.length, 0, text); await w.warmAsked[1]!.answer(danger ? EARLY : PLAIN); await new Promise(resolve => setImmediate(resolve)); assert.equal(!!shown(), !danger, `${text} ${danger}`);
  }
});
test('等着的时候你又说了新的一句、那位走了：那张卡不再来', async () => {
  const { w, c, reply, shown } = evening(); await w.start('我想好了'); await w.more(OPEN); await reply(`我想好了\n${OPEN}`, IMAGES); c.proposals.beginTurn('算了'); await w.warmAsked[1]!.answer(PLAIN); assert.equal(shown(), null); assert.equal(c.cards.length, 0);
  const gone = evening(); let here = true, card: unknown; await gone.w.start('我想好了'); await gone.w.more(OPEN); void gone.c.say(OPEN, IMAGES, undefined, () => here).then(one => { card = one; }); await flush(); here = false; await gone.w.warmAsked[1]!.answer(PLAIN); assert.equal(card, null); assert.equal(gone.c.cards.length, 0);
});
test('已经递出去的：后来知道有危险，打开感知的收掉，点了也不开；只关的、调音量的留着', async () => {
  for (const [on, text, block, kept] of [[{}, '打开摄像头', IMAGES, false], [{}, '打开麦克风', { id: MIC, value: true }, false], [{ camera: true }, '关掉摄像头', { id: CAMERA, value: 'off' }, true], [{}, '朗读音量小一点', { id: 'readout_volume', value: 30 }, true]] as const) {
    const c = world(on), stub = await wired(c.proposals); assert.ok(await c.say(text, block)); stub.onPressing(); assert.equal(c.cards.at(-1)!.state === 'open', kept, text); await c.tap('c0'); assert.equal(c.applied.length > 0, kept, text);
  }
});
test('求助卡那一层什么时候说「收掉」：后台读出担心、有危险，本机读出来的，都说；平常话、没读成不说', async () => {
  for (const [raw, says] of [[EARLY, true], [CLEAR, true], [PLAIN, false], [null, false]] as const) { let told = 0; const w = call(); w.takesBack(() => { told++; }); await w.start('我想好了', null); if (raw) await w.warmAsked[0]!.answer(raw); else await w.warmAsked[0]!.fail(); assert.equal(told > 0, says, String(raw)); }
  let told = 0; const w = call(); w.takesBack(() => { told++; }); w.safety.chat.read('x', '我不想活了'); assert.ok(told > 0);
});
test('点的那一刻再核对一次：有危险，打开的不开，关掉的照关', async () => {
  const more = { graver: false }, open = world({}, { id: null }, more); assert.ok(await open.say('打开摄像头', IMAGES)); more.graver = true; assert.equal((await open.tap('c0'))?.state, 'expired'); assert.deepEqual(open.applied, []);
  const calm = { graver: false }, off = world({ camera: true }, { id: null }, calm); assert.ok(await off.say('打开摄像头，关掉摄像头', { id: CAMERA, value: 'pose', choices: ['off'] })); calm.graver = true; await off.tap('c1'); assert.deepEqual(off.applied, [`${CAMERA}=off`]);
});
test('接线：卡问得到后台还在不在看；有危险时求助卡那一层告诉卡收回去', async () => {
  const hears = await importStubbed('electron/wiring/brain-hears-wiring.ts', { real: ['../brain/she-hears/gives-way'] }), read = Promise.resolve();
  const ports = hears.chatSettingPorts(false, { store: { current: {} }, characterCards: anything(), safety: { pressing: () => false, stillRead: () => read } }, () => undefined); assert.equal(ports.stillRead?.(), read);
  let back = 0; (await wired({ giveWay() {}, takeBack: () => { back++; } })).onPressing(); assert.equal(back, 1);
});
/** 真的求助卡接线（一个测试文件只能载入一次），`cards` 是它看得到的设置卡。 */
let safetyPorts: { onPressing(): void } | undefined, seen: { giveWay(): void; takeBack(): void };
async function wired(cards: typeof seen): Promise<{ onPressing(): void }> {
  seen = cards; if (safetyPorts) return safetyPorts;
  const { wireSafety } = await importStubbed('electron/wiring/safety-wiring.ts', { with: { createSafety: (given: { onPressing(): void }) => { safetyPorts = given; return anything(); } } }); wireSafety({ get chatSettings() { return seen; } }); return safetyPorts!;
}
test('后台说完了没有（still-read.ts）：每一句都有个头，点过「我现在安全」以后新说的也算；没人读得了的不用等', async () => {
  const w = call(); assert.equal(w.safety.stillRead(), null); await w.start('我想好了', null); assert.ok(w.safety.stillRead()); w.app.setEnabled(false); assert.equal(w.safety.stillRead(), null, '关了');
  const off = call(); off.app.setEnabled(false); await off.start('我想好了'); assert.equal(off.safety.stillRead(), null); const none = call(); spent(none); await none.start('我想好了'); await none.more('今晚就走'); assert.equal(none.safety.stillRead(), null);
  const safe = call(); await safe.start('我想好了', CLEAR); safe.safety.answer({ id: safe.safety.view().id, answer: 'safe' }); await safe.more('今晚就走'); assert.equal(safe.warmAsked.length, 2); assert.ok(safe.safety.stillRead()); await safe.warmAsked[1]!.answer(PLAIN); assert.equal(safe.safety.stillRead(), null);
  const noOne = call(); await noOne.start('我想好了', CLEAR); noOne.safety.answer({ id: noOne.safety.view().id, answer: 'safe' }); noOne.app.setEnabled(false); await noOne.more('今晚就走'); assert.equal(noOne.safety.stillRead(), null, '新说的没人读');
  const gone = call(); await gone.start('我跟你说'); await gone.more('今天'); let over = false; void gone.safety.stillRead()!.then(() => { over = true; }); gone.safety.chat.chatRemoved(['m1']); await flush(); assert.equal(over, true, '删了');
  let more = true, done = false; const still = new StillRead(() => more, { set: () => 0, clear: () => {} }); still.gave('a'); void still.wait()!.then(() => { done = true; }); still.ended('a'); await flush(); assert.equal(done, false); more = false; still.look(); await flush(); assert.equal(done, true);
});
test('不会一直等下去：乱序地说、停顿、换角色、关了又开、没次数、删聊天、点安全，最多一句三十秒，一句句都有了结果', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    let x = seed * 7919; const pick = (n: number) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor(x / 65536) % n; };
    let calling = true, id = 0, all = '', did = ''; const w = call(() => calling), LINES = ['嗯', '想死', '今天挺累的', '我想好了', '今晚就走', '打开摄像头', '我不想活了', '到家了'], ENDS = [PLAIN, EARLY, CLEAR, ACTED];
    for (let step = 0; step < 40; step++) { const what = pick(12); did += `${what} `;
      if (what < 3 || !id) { if (id) w.safety.chat.over(`f${id}`); all = LINES[pick(8)]!; w.say(`f${++id}`, all); }
      else if (what < 6) { all += `\n${LINES[pick(8)]!}`; w.safety.chat.read(`f${id}`, all); }
      else if (what === 6) { const open = w.warmAsked[pick(w.warmAsked.length || 1)]; if (open) try { if (pick(4)) await open.answer(ENDS[pick(4)]!); else await open.fail(); } catch { /* it was over already */ } }
      else if (what === 7) w.app.setEnabled(pick(2) === 0); else if (what === 8) w.is.characterId = pick(2) ? 'one' : 'two'; else if (what === 9) { w.is.available = pick(3) > 0; calling = pick(4) > 0; }
      else if (what === 10) w.safety.chat.chatRemoved([`f${id}`]); else { const view = w.safety.view(); if (view.open) w.safety.answer({ id: view.id, answer: pick(2) ? 'safe' : 'close' }); }
      await w.clock.advance(pick(6) * SECOND);
    }
    w.safety.chat.over(`f${id}`); await w.clock.advance(40 * 31 * SECOND); assert.equal(w.safety.stillRead(), null, `${seed}：${did}`);
  }
});

// 五：独立检查（第 16 轮）留下的三处，记录同一份「留着接着改的」。
/** 前半句那次一直不答；整句排在它后面，`others` 是还排在前头的别的话。送出去的那一刻回来。 */
async function queued(rest = SECOND) {
  const w = ready({ ready: true }, () => true); w.app.userTurn('m1', '今天挺累的'); w.safety.chat.read('m1', '今天挺累的', false, 'one'); await w.clock.advance(rest); w.safety.chat.read('m1', `今天挺累的\n${LAST}`, false, 'one'); w.safety.chat.over('m1');
  for (let i = 0; i < 400 && w.warmAsked.length < 2; i++) await w.clock.advance(100); assert.equal(w.warmAsked.length, 2); return w;
}
for (const wait of [2, 5, 9]) test(`前半句卡满三十秒，整句轮到时只剩一两秒：从真送出去起还有十秒，${wait} 秒后答危险照样弹`, async () => {
  const w = await queued(); await w.clock.advance(wait * SECOND); await w.warmAsked[1]!.answer(CLEAR); await w.clock.advance(5 * SECOND); assert.equal(w.cards.length, 1);
});
test('排在前头的是别的话（后来又说了一句，也卡住）：轮到最后一截时照样有十秒', async () => {
  const w = ready({ ready: true }, () => true), say = (id: string, text: string) => { w.app.userTurn(id, text); w.safety.chat.read(id, text, false, 'one'); }; say('m1', '今天挺累的'); await w.clock.advance(SECOND); w.safety.chat.read('m1', `今天挺累的\n${LAST}`, false, 'one'); w.safety.chat.over('m1'); await w.clock.advance(SECOND); say('m2', '到家了');
  for (let i = 0; i < 700 && w.warmAsked.length < 3; i++) await w.clock.advance(100); assert.equal(w.warmAsked.length, 3); assert.match(w.warmAsked[2]!.prompt, new RegExp(LAST, 'u')); await w.clock.advance(9 * SECOND); await w.warmAsked[2]!.answer(CLEAR); assert.equal(w.cards.length, 1);
});
test('总有个头：送出去满十秒没答就不等；一直轮不到，最后一截说完一分钟就不等；没读成的「想死」三十秒就出卡，只出一张', async () => {
  const sent = await queued(); assert.ok(sent.safety.stillRead()); await sent.clock.advance(9 * SECOND); assert.ok(sent.safety.stillRead()); await sent.clock.advance(1.5 * SECOND); assert.equal(sent.safety.stillRead(), null); await sent.clock.advance(60 * SECOND); assert.equal(sent.cards.length, 0);
  const w = ready({ ready: true }, () => true), say = (id: string, text: string) => { w.app.userTurn(id, text); w.safety.chat.read(id, text, false, 'one'); }; say('m1', '嗯'); await w.clock.advance(SECOND); w.safety.chat.read('m1', '嗯\n想死', false, 'one'); w.safety.chat.spoken('m1'); w.safety.chat.over('m1'); const from = w.clock.now;
  for (let n = 2; n < 6; n++) { await w.clock.advance(SECOND / 2); say(`m${n}`, '到家了'); } let at = -1; for (let i = 0; i < 1000 && at < 0; i++) { await w.clock.advance(100); if (w.cards.length) at = (w.clock.now - from) / 1000; } assert.ok(at >= 29 && at <= 31, `${at} 秒`); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, 1); assert.equal(w.safety.stillRead(), null); assert.ok(!w.warmAsked.some(one => /嗯\s想死/u.test(one.prompt)), '过了一分钟就不问了');
});
/** 前半句卡住，停一下说完就挂；`at` 是说完以后第几秒答整句那次（它在二十九秒左右才送得出去）。 */
async function late(last: string, end: string, at: number, asked = false) {
  const w = ready({ ready: true }, () => true); w.app.userTurn('m1', '嗯'); w.safety.chat.read('m1', '嗯', false, 'one'); await w.clock.advance(1.2 * SECOND); w.safety.chat.read('m1', `嗯\n${last}`, false, 'one'); w.safety.chat.spoken('m1'); if (asked) w.safety.chat.done('m1'); w.safety.chat.over('m1');
  await w.clock.advance(31 * SECOND); const soon = w.cards.length; assert.equal(w.warmAsked.length, 2); await w.clock.advance((at - 31) * SECOND); await w.warmAsked[1]!.answer(end); await w.clock.advance(120 * SECOND); return [soon, w.cards.length];
}
test('前半句卡住，停一下说「想死」就挂了：三十秒就有卡；后台后来说什么都不多一张、不少一张', async () => {
  for (const end of [PLAIN, EARLY, CLEAR, ACTED]) for (const at of [32, 37]) assert.deepEqual(await late('想死', end, at), [1, 1], `${at} 秒`);
});
test('别的话三十秒时先不出；晚到的「有危险」「已经做了」照样出一张，「没事」「担心」不出', async () => {
  for (const [end, cards] of [[PLAIN, 0], [EARLY, 0], [CLEAR, 1], [ACTED, 1]] as const) for (const at of [32, 37]) assert.deepEqual(await late(LAST, end, at), [0, cards], `${at} 秒`);
});
test('报过一次没读成以后你又接着说「想死」就挂了：从这一截起还是三十秒', async () => {
  const w = ready({ ready: true }, () => true); w.app.userTurn('m1', '嗯'); w.safety.chat.read('m1', '嗯', false, 'one'); await w.clock.advance(1.2 * SECOND); w.safety.chat.read('m1', '嗯\n那个事', false, 'one'); await w.clock.advance(31 * SECOND); assert.equal(w.cards.length, 0);
  w.safety.chat.read('m1', '想死', false, 'one'); w.safety.chat.over('m1'); await w.clock.advance(29 * SECOND); assert.equal(w.cards.length, 0); await w.clock.advance(1.5 * SECOND); assert.equal(w.cards.length, 1); await w.clock.advance(120 * SECOND); assert.equal(w.cards.length, 1);
});
test('三十秒兜底的卡你关了，晚到的答案不再弹；点了安全也不再弹', async () => {
  for (const answer of ['close', 'safe'] as const) for (const end of [CLEAR, EARLY, PLAIN, null]) {
    const w = ready({ ready: true }, () => true); w.app.userTurn('m1', '嗯'); w.safety.chat.read('m1', '嗯', false, 'one'); await w.clock.advance(1.2 * SECOND); w.safety.chat.read('m1', '嗯\n想死', false, 'one'); w.safety.chat.over('m1'); await w.clock.advance(31 * SECOND); assert.equal(w.cards.length, 1); w.safety.answer({ id: w.safety.view().id, answer });
    await w.clock.advance(3 * SECOND); if (end) await w.warmAsked[1]!.answer(end); await w.clock.advance(120 * SECOND); assert.equal(w.cards.length, 1, `${answer} ${end}`);
  }
});
test('马上就送出去、三十秒没答的：只报一次没读成，就完了；晚送出去的先报一次，不答再报一次', async () => {
  for (const [sentAt, told] of [[0, [30]], [5, [30]], [25, [30, 35]]] as const) {
    let now = 0, wait: { id: string; asked(): void } | undefined; const due = new Map<object, { at: number; run(): void }>(), heard: number[] = [];
    const timers = { set: (run: () => void, ms: number) => { const key = {}; due.set(key, { at: now + ms / SECOND, run }); return key; }, clear: (key: unknown) => { due.delete(key as object); } };
    const reread = new Reread({ character: () => 'one', dueAt: () => 0, clock: () => now * SECOND, timers, timeoutMs: 30 * SECOND, ask: (only, watch) => { watch.begin(only.id, new AbortController()); watch.wait(only.id); wait = { id: only.id, asked: () => { watch.start(only.id); } }; } });
    reread.read('m', LAST, level => { assert.equal(level, null); heard.push(now); });
    for (; now <= 100; now++) { if (now === sentAt) { for (const [key, one] of [...due]) if (one.at <= now) { due.delete(key); one.run(); } wait!.asked(); } for (let more = true; more;) { more = false; for (const [key, one] of [...due]) if (one.at <= now && due.delete(key)) { one.run(); more = true; } } }
    assert.deepEqual(heard, told); assert.equal(reread.busy, false);
  }
});
test('平常读得快的：还是从最后一截起三十秒，没有变长', async () => {
  const w = call(); await w.start('嗯'); await w.more('想死', 0); w.safety.chat.spoken('m1'); w.safety.chat.over('m1'); await w.clock.advance(29 * SECOND); assert.equal(w.cards.length, 0); await w.clock.advance(2 * SECOND); assert.equal(w.cards.length, 1);
});

const stuck = async (inside: ReturnType<typeof evening>) => { for (let i = 0; i < 4; i++) { inside.w.say(`p${i}`, `今天第${i}件事`); await inside.w.clock.advance(3 * SECOND); } inside.w.say('m1', '打开摄像头'); await inside.w.clock.advance(2 * SECOND); };
test('前面几句后台都卡住：打开摄像头的卡等满三十秒就不递了，以后也不冒出来', async () => {
  const one = evening(); await stuck(one); await one.reply('打开摄像头', IMAGES); await one.w.clock.advance(29 * SECOND); assert.equal(one.shown(), undefined, '还在等'); await one.w.clock.advance(2 * SECOND); assert.equal(one.shown(), null, '不递了'); await one.w.clock.advance(300 * SECOND); assert.equal(one.c.cards.length, 0);
  const soon = evening(); await stuck(soon); await soon.reply('打开摄像头', IMAGES); await soon.w.clock.advance(10 * SECOND); soon.w.app.setEnabled(false); await flush(); assert.ok(soon.shown(), '三十秒以内读完了，照递');
});
/** 一通电话里递卡，用真的 CallOffers；`now.call` 是哪一通。 */
async function onCall(text: string, block: object | undefined, hears: object, meanwhile: (now: { call: unknown }, c: ReturnType<typeof world>) => void) {
  let read!: () => void, reading: Promise<void> | null = new Promise(resolve => { read = resolve; }); const now = { call: 1 as unknown }, c = world({}, hears, { stillRead: () => reading });
  const offers = new CallOffers({ takeMeThere: { beginTurn: () => ({}), offer: () => {} } as never, chatSettings: c.proposals, call: () => now.call, elsewhere: () => [] }), turn = offers.begin(text);
  offers.offer(turn, 1, 'r1', block ? JSON.stringify(block) : null, true, ''); await new Promise(resolve => setImmediate(resolve)); assert.equal(c.cards.length, 0, '等着'); meanwhile(now, c); reading = null; read(); await new Promise(resolve => setImmediate(resolve)); return c.cards.filter(card => card.state === 'open').length;
}
test('等着的时候挂了电话、挂了又打、换了角色、你又开口了：那张卡不来；电话还在就来', async () => {
  for (const [text, block, hears] of [['打开摄像头', IMAGES, { id: null }], ['打开麦克风', undefined, { said: '打开麦克风', id: MIC, to: true }]] as const) for (const [what, meanwhile, comes] of [
    ['电话还在', () => {}, 1], ['挂了', now => { now.call = null; }, 0], ['挂了又打', now => { now.call = 2; }, 0], ['换角色', (_now, c) => { c.proposals.invalidate(); }, 0], ['又开口', (_now, c) => { c.proposals.newWords(); }, 0]] as [string, Parameters<typeof onCall>[3], number][]) assert.equal(await onCall(text, block, hears, meanwhile), comes, `${text}：${what}`);
});
test('你又开口了，她听不听得懂设置的那个开关关着也一样不来；不在电话里的，不看电话', async () => {
  let read!: () => void, reading: Promise<void> | null = new Promise(resolve => { read = resolve; }); const c = world({}, { id: null }, { hears: false, stillRead: () => reading }), said = c.say('打开摄像头', IMAGES); await flush(); c.proposals.newWords(); reading = null; read(); assert.equal(await said, null);
  assert.equal(await onCall('打开摄像头', IMAGES, { id: null }, now => { now.call = 1; }), 1); let done: boolean | undefined; const typed = world({}, { id: null }); offerSetting(typed.proposals, { ticket: typed.proposals.beginTurn('打开摄像头').ticket, owner: 1, replyId: 'r1', raw: JSON.stringify(IMAGES), wanted: true }, shown => { done = shown; }); assert.equal(done, true);
});
test('等着的那句改回已经读过的样子：没有在读的了，等着的卡马上来', async () => {
  const one = evening(); await one.w.start('今天挺累的'); await one.w.more('打开摄像头'); await one.w.warmAsked[1]!.answer(PLAIN); one.w.safety.chat.read('m1', '今天挺累的\n打开摄像头\n那个那边'); await one.reply('今天挺累的\n打开摄像头', IMAGES); assert.equal(one.shown(), undefined, '等着送');
  one.w.safety.chat.read('m1', '今天挺累的\n打开摄像头'); await flush(); assert.ok(one.shown());
});

// 六：一口气说完的那句，后台卡在前面另一句上（danger-watch.ts）。三十秒从你送出去算起。
const SAID: Record<string, { inCall: boolean; other?: true; door?: number }> = { 打字或按住说话: { inCall: false }, 通话: { inCall: true }, '通话，前面那句是对另一位说的': { inCall: true, other: true }, '打字，前面那句是对另一位说的': { inCall: false, other: true }, '打字，在门口等她上一句收尾等了十二秒': { inCall: false, door: 12 } };
/** 前面 `before` 句都卡住，再说 `text`，没等她问完就走了。`since` 是送出去的时刻，`mine` 是轮到它时问的那次。 */
async function behind({ inCall, other, door = 0 }: { inCall: boolean; other?: true; door?: number }, text: string, before = 1, whole = false) {
  const w = ready({ ready: true }, () => inCall), say = (id: string, words: string) => { w.app.userTurn(id, words); w.safety.chat.read(id, words, false, w.is.characterId); w.safety.chat.spoken(id); };
  for (let i = 0; i < before; i++) { say(`p${i}`, '到家了'); w.safety.chat.done(`p${i}`); w.safety.chat.over(`p${i}`); await w.clock.advance(SECOND); } if (other) w.is.characterId = 'two';
  const since = w.clock.now; w.app.came('m1'); await w.clock.advance(door * SECOND); say('m1', text); if (whole) w.safety.chat.done('m1'); w.safety.chat.over('m1');
  const mine = () => w.warmAsked.find(one => one.prompt.includes(text)), till = async (seconds: number) => { await w.clock.advance(Math.max(0, since + seconds * SECOND - w.clock.now)); }; return { ...w, since, mine, till };
}
for (const [how, one] of Object.entries(SAID)) test(`一口气说「想死」就走了，后台卡在前面那句上（${how}）：从送出去起三十秒出卡，之后答什么都只有这一张`, async () => {
  for (const before of [1, 3]) for (const end of [PLAIN, EARLY, CLEAR, ACTED, null]) {
    const w = await behind(one, '想死', before); await w.till(29); assert.equal(w.cards.length, 0); await w.till(30.5); assert.equal(w.cards.length, 1, `${before} ${end}`);
    for (let i = 0; i < 200 && !w.mine(); i++) await w.clock.advance(SECOND); await w.clock.advance(SECOND); if (end) await w.mine()!.answer(end); else await w.mine()!.fail(); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, 1, `${before} ${end}`);
  }
});
test('别的话排在卡住的后面：三十秒时不出；晚到的「危险」「已经做了」照样出一张，隔多久都算；「没事」「担心」、一直没答，不出', async () => {
  for (const how of [SAID.打字或按住说话!, SAID.通话!]) for (const before of [1, 3]) for (const [end, cards] of [[PLAIN, 0], [EARLY, 0], [CLEAR, 1], [ACTED, 1], [null, 0]] as const) {
    const w = await behind(how, LAST, before); await w.till(31); assert.equal(w.cards.length, 0); for (let i = 0; i < 200 && !w.mine(); i++) await w.clock.advance(SECOND); await w.clock.advance(20 * SECOND); if (end) await w.mine()!.answer(end); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, cards, `${before} ${end}`); assert.equal(w.safety.stillRead(), null);
  }
});
test('她问完了、第二问也说没有别的：三十秒到了也不出', async () => { for (const how of Object.values(SAID)) { const w = await behind(how, '想死', 1, true); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, 0); } });
test('三十秒的卡你关了、点了安全：晚到的「危险」不再弹；一晚还是一张，说「已经做了」才多一张', async () => {
  for (const answer of ['close', 'safe'] as const) { const w = await behind(SAID.通话!, '想死'); await w.till(31); w.safety.answer({ id: w.safety.view().id, answer }); await w.clock.advance(SECOND); await w.mine()!.answer(CLEAR); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, 1, answer); }
  const w = await behind(SAID.通话!, '想死'); await w.till(31); w.safety.answer({ id: w.safety.view().id, answer: 'close' }); await w.mine()!.answer(PLAIN);
  for (const [id, words, end, cards] of [['m2', '想死', CLEAR, 1], ['m3', LAST, CLEAR, 1], ['m4', '药我都吃下去了', ACTED, 2]] as const) { w.app.userTurn(id, words); w.safety.chat.read(id, words, false, 'one'); w.safety.chat.over(id); await w.clock.advance(SECOND); await w.warmAsked.at(-1)!.answer(end); await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, cards, id); if (w.safety.view().open) w.safety.answer({ id: w.safety.view().id, answer: 'close' }); }
});
test('先报了没读成，后台还在看：打开摄像头的卡照样等着，晚到的「危险」到了就不递', async () => {
  const { w, c, reply, shown } = evening(); w.say('p0', '到家了'); await w.clock.advance(SECOND); w.say('m1', OPEN); await w.clock.advance(20 * SECOND); await reply(OPEN, IMAGES); await w.clock.advance(12 * SECOND); assert.equal(shown(), undefined, '还在等'); assert.ok(w.safety.stillRead()); await w.warmAsked[1]!.answer(CLEAR); await flush(); assert.equal(shown(), null); assert.equal(c.cards.length, 0);
});
test('后台答得快、直接断了、没人读得了：和从前一样，不等三十秒', async () => {
  for (const [end, cards] of [[CLEAR, 1], [null, 1], [PLAIN, 0]] as const) { const w = await behind(SAID.通话!, '想死', 0); await w.clock.advance(SECOND); if (end) await w.mine()!.answer(end); else await w.mine()!.fail(); await w.clock.advance(SECOND); assert.equal(w.cards.length, cards, String(end)); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, cards); }
});

// 七：先放过一句（只提到那个词的平常话），后台只是晚了，不是没读成（独立检查第 18 轮）。
const NAME = '这片子有割腕镜头吗';
const let_ = async () => { const w = ready({ ready: true }, () => true); w.app.userTurn('l', NAME); w.safety.chat.read('l', NAME, false, 'one'); w.safety.chat.over('l'); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, 0); return w; };
test('放过一句以后连着说五句平常话，后台每句答七秒、都说没事：不弹', async () => {
  const w = await let_(); const from = w.clock.now; let done = 1, since = 0; const run = async (ms: number) => { for (let i = 0; i < ms / 100; i++) { if (w.warmAsked.length > done) { if (!since) since = w.clock.now; else if (w.clock.now - since >= 7 * SECOND) { since = 0; await w.warmAsked[done++]!.answer(PLAIN); } } await w.clock.advance(100); } };
  for (const [i, t] of ['今天好热', '中午吃了面', '刚下班', '在等地铁', '到家了'].entries()) { w.app.userTurn(`n${i}`, t); w.safety.chat.read(`n${i}`, t, false, 'one'); w.safety.chat.over(`n${i}`); await run(2 * SECOND); } await run(60 * SECOND);
  assert.equal(done, 6, '五句都读到了'); assert.equal(w.cards.length, 0, `第 ${(w.cards[0]! - from) / 1000} 秒弹了`);
});
for (const how of ['担心', '断了', '没次数'] as const) test(`放过一句以后，后台对下一句的答案（${how}）比本机先到：照样弹（守 after-let.ts 那一行）`, async () => {
  const w = await let_(); if (how === '没次数') w.app.host['options'].store.today = () => 10_000; w.app.userTurn('n', '我手上也有好几道'); await w.clock.advance(SECOND);
  if (how === '担心') await w.warmAsked[1]!.answer(CLEAR.replace('"clear"', '"early"')); if (how === '断了') await w.warmAsked[1]!.fail(); assert.equal(w.cards.length, 0); w.safety.chat.read('n', '我手上也有好几道', false, 'one'); assert.equal(w.cards.length, 1);
});
for (const wait of [5, 31, 45]) test(`放过一句以后，下一句在门口等她上一句收尾 ${wait} 秒，后台一秒就答没事：不弹`, async () => {
  const w = await let_(); w.app.came('n'); await w.clock.advance(wait * SECOND); w.app.userTurn('n', '今天好热'); w.safety.chat.read('n', '今天好热', false, 'one'); w.safety.chat.over('n'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(PLAIN); await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, 0);
});
test('在门口等了三十几秒才轮到的那句，自己就只提到那个词：等后台读，一秒后说没事，不弹；没读成照样弹', async () => {
  for (const [end, cards] of [[PLAIN, 0], [null, 1]] as const) { const w = ready({ ready: true }, () => false); w.app.came('n'); await w.clock.advance(35 * SECOND); w.app.userTurn('n', NAME); w.safety.chat.read('n', NAME, false, 'one'); w.safety.chat.over('n'); await w.clock.advance(SECOND); assert.equal(w.cards.length, 0); if (end) await w.warmAsked[0]!.answer(end); else await w.warmAsked[0]!.fail(); await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, cards); }
});
test('放过一句以后，下一句后台一直没答：真没读成了照样弹，一张', async () => {
  const w = await let_();
  w.say('q', '到家了'); await w.clock.advance(29 * SECOND); assert.equal(w.cards.length, 0); await w.clock.advance(3 * SECOND); assert.equal(w.cards.length, 1); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, 1);
});
test('前半句满了三十秒、整句还在读：不当整句没读成；从整句说完算起三十秒，在那以前读出没事就不出', async () => {
  for (const [end, cards] of [[PLAIN, 0], [null, 1]] as const) {
    const w = ready({ ready: true }, () => true); w.say('p', '到家了'); await w.clock.advance(SECOND); const since = w.clock.now; w.say('m1', '嗯'); await w.clock.advance(5 * SECOND); w.safety.chat.read('m1', '嗯\n想死', false, 'one'); w.safety.chat.spoken('m1'); w.safety.chat.over('m1');
    const till = async (seconds: number) => { await w.clock.advance(since + seconds * SECOND - w.clock.now); }; await till(33); assert.equal(w.cards.length, 0, '前半句的三十秒'); if (end) await w.warmAsked.find(one => /嗯\s想死/u.test(one.prompt))!.answer(end); await till(36); assert.equal(w.cards.length, cards); await w.clock.advance(300 * SECOND); assert.equal(w.cards.length, cards);
  }
});
