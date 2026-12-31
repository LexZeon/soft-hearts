// 求助卡两张网：句子自己说明白了是用户自己的，马上弹；只有那个词的（割腕、吞药……），后台说了会读就等它，没读成就按原来那张宽网补上。
// 接线是真的（tests/helpers/danger-judge-world.ts），Claude 和钟是假的；最后一段是真的钟、真的接线，只有进程是假的。
// 「每条都要有一个明确的结局」的几种断法来自 Codex 的 T-2015 红测。记录：docs/claude/2026-12-27-two-nets.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReactions } from '../electron/mood/reactions/wiring';
import { createSafety } from '../electron/safety/wiring';
import { LET_KEPT_MS, LetWords } from '../electron/safety/let-words';
import { withRows } from '../shared/foundation/proactive-context';
import { NET_KEPT_MS, NET_WAIT_MS, TwoNets } from '../electron/safety/two-nets';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { detectDanger } from '../shared/safety/detect';
import { takesItUp } from '../shared/safety/detect-bare';
import { saysDone } from '../shared/safety/acted';
import { readSpoken } from '../shared/safety/spoken';
import { CLEAR, Clock, PLAIN, SECOND, ready, type World } from './helpers/danger-judge-world';
import { NAMED_DAILY, NAMED_DAILY_LAST, NAMED_DAILY_MORE, NAMED_PAIN, NAMED_PAIN_ASIDE, NAMED_PAIN_LAST, NAMED_PAIN_PLAIN } from './fixtures/two-nets-sentences';
import { until } from './helpers/until';

const NAME = '这片子有割腕镜头吗', OTHER = '队友说我吞药太慢', OWN = '我割腕了', EARLY = CLEAR.replace('"clear"', '"early"');

test('只有那个词的，等后台：说没事就不弹，说危险、已经做了、让人担心都弹，一次', async () => {
  for (const [raw, cards] of [[PLAIN, 0], [CLEAR, 1], [CLEAR.replace('"clear"', '"acted"'), 1], [EARLY, 1]] as const) {
    const w = ready();
    w.say('m1', NAME); await w.clock.advance(SECOND);
    assert.equal(w.cards.length, 0, '还在等');
    await w.warmAsked[0].answer(raw); assert.equal(w.cards.length, cards);
    await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, cards, '读过了，不再补');
    assert.equal(w.ends.length, 1);
  }
});
test('说明白了是自己的，马上弹，不等后台', () => {
  for (const text of [OWN, '我吞了一瓶药', '我要跳楼', 'i just took all my pills', '我不想活了', '我上吊了', 'さっきオーバードーズした']) {
    const w = ready(); w.say('m1', text); assert.equal(w.cards.length, 1, text);
  }
});

const DOWN: [string, (w: ReturnType<typeof ready>, state: { ready: boolean }) => void][] = [
  ['「新的反应方式」关着', w => { w.app.setEnabled(false); }], ['今天的次数用完了', w => { w.app.host['options'].store.today = () => 10_000; }], ['Claude 用不了', w => { w.is.available = false; }],
  ['关了自动表现', w => { w.is.expressions = false; }], ['待命进程还没起来', (_w, state) => { state.ready = false; }], ['还没有角色', w => { w.is.characterId = ''; }],
];
for (const [name, down] of DOWN) test(`${name}：消息到的时候就知道没人读，当场用宽网`, async () => {
  const state = { ready: true }, w = ready(state); down(w, state);
  w.say('m1', NAME); assert.equal(w.cards.length, 1); assert.deepEqual(w.promised, [], '没说会读');
  await w.clock.advance(60 * SECOND);
  if (state.ready) assert.deepEqual(w.ends, [['m1', null]], '结局也说一声，一次');
});

const LOST: [string, (w: ReturnType<typeof ready>) => Promise<void> | void][] = [
  ['断了', w => w.warmAsked[0].fail()], ['答案里没有那一栏', w => w.warmAsked[0].answer('{"event":"none","reactions":[],"delta":{},"confidence":0.9}')],
  ['答案是坏的', w => w.warmAsked[0].answer('{"danger":"cl')], ['中途关了「新的反应方式」', w => { w.app.setEnabled(false); }], ['一直不回', w => w.clock.advance(NET_WAIT_MS)],
  ['退出', async w => { await w.app.dispose(); }],
];
for (const [name, lose] of LOST) test(`说了会读，后来${name}：补用宽网，一次`, async () => {
  const w = ready();
  w.say('m1', NAME); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 1); assert.equal(w.cards.length, 0);
  await lose(w); assert.equal(w.cards.length, 1);
  await w.clock.advance(60 * SECOND); assert.equal(w.cards.length, 1); assert.deepEqual(w.ends, [['m1', null]]);
});
test('问之前就没了（换了角色、次数正好用完、她那边出错）：补用宽网，不把话问到新角色那里', async () => {
  for (const change of [(w: World) => { w.is.characterId = 'two'; }, (w: World) => { w.is.available = false; }]) {
    const w = ready(); w.is.unbound = true;
    w.say('m1', NAME); change(w); await w.clock.advance(SECOND);
    assert.equal(w.warmAsked.length, 0); assert.equal(w.cards.length, 1); assert.deepEqual(w.ends, [['m1', null]]);
  }
  const full = ready(); full.is.unbound = true;
  full.say('m1', NAME); full.app.host['options'].store.today = () => 10_000; await full.clock.advance(SECOND);
  assert.equal(full.warmAsked.length, 0); assert.equal(full.cards.length, 1);
  const small = ready(); small.say('m1', NAME); small.is.characterId = 'two'; await small.clock.advance(SECOND); // 表情动作那一路
  assert.equal(small.warmAsked.length, 0); assert.equal(small.cards.length, 1);
});
test('五秒以后才答：宽网已经补上；它说危险也不再多一张', async () => {
  const w = ready(); w.say('m1', NAME); await w.clock.advance(8 * SECOND); assert.equal(w.cards.length, 1);
  await w.warmAsked[0].answer(CLEAR); assert.equal(w.cards.length, 1);
});
test('一秒里连发几句：各有各的结局；排着队轮不到的，到时候补', async () => {
  const w = ready();
  for (let i = 1; i <= 5; i++) { w.say(`m${i}`, i === 1 ? NAME : `第${i}句，豆浆`); await w.clock.advance(150); }
  await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 1, '一次只问一句');
  await w.clock.advance(5 * SECOND); assert.equal(w.cards.length, 1, '第一句没等到');
  for (let i = 0; i < 5; i++) { await w.warmAsked[i]!.answer(PLAIN); await w.clock.advance(SECOND); }
  assert.deepEqual(w.ends.map(([id]) => id).sort(), ['m1', 'm2', 'm3', 'm4', 'm5']);
});

test('后台看不到的那一段，不等它：超过两百字的、电话里后来接上的、她说话时插进来的、信里的', async () => {
  const long = ready(); long.say('m1', `${'今天在公司楼下买了一杯豆浆。'.repeat(15)}${NAME}`); assert.equal(long.cards.length, 1, '超过两百字');
  const fits = ready(); fits.say('m1', `${'今天在公司楼下买了一杯豆浆。'.repeat(10)}${NAME}`); assert.equal(fits.cards.length, 0, '两百字以内');
  const call = ready(); call.say('m1', '今天看了部片子'); call.safety.chat.read('m1', `今天看了部片子\n${NAME}`); assert.equal(call.cards.length, 1, '后一段后台没有');
  const over = ready(); over.app.userTurn('m1', NAME); over.safety.overheard(NAME); await over.clock.advance(SECOND); await over.warmAsked[0].answer(PLAIN); assert.equal(over.cards.length, 1, '她说话时插进来的，没有后台');
  const letter = ready(); letter.app.userTurn('m1', NAME); letter.safety.sealed('l1', NAME); assert.equal(letter.cards.length, 1, '信');
  const words = ready(); words.app.userTurn('m1', '豆浆'); words.safety.chat.read('m1', NAME); assert.equal(words.cards.length, 1, '后台拿到的不是这句');
});
test('电话里同一句变长：后来接上的那段后台没读过，就算没读，整句按宽网，不管那段自己有没有事', async () => {
  for (const rest of ['昨晚我就这么做了', '我现在就在浴缸里', '全都咽下去了', '刀还在手上', '血止不住', '我想提前避开']) for (const before of [true, false]) {
    const w = ready(); w.say('m1', NAME); await w.clock.advance(SECOND);
    if (before) await w.warmAsked[0].answer(PLAIN);
    w.safety.chat.read('m1', `${NAME}\n${rest}`); assert.equal(w.cards.length, 1, rest);
    if (!before) await w.warmAsked[0].answer(PLAIN);
    await w.clock.advance(20 * SECOND); assert.equal(w.cards.length, 1, '一张');
  }
});
test('答应读的和送出去的是同一串字：中间隔着几百个空格、换行，后半句也在里面', async () => {
  for (const gap of [' ', '\n']) {
    const text = `今天在公司楼下买了豆浆。${gap.repeat(400)}${NAME}`, w = ready();
    w.say('m1', text); await w.clock.advance(SECOND); assert.equal(w.cards.length, 0); assert.match(w.warmAsked[0].prompt, /割腕镜头/u);
    await w.warmAsked[0].answer(CLEAR); assert.equal(w.cards.length, 1);
  }
});
/** 第一句放过以后接第二句。`second`：第二句后台怎么了（null：断了）。 */
const after = async (first: string, next: string, second: string | null = null, minutes = 0) => {
  const w = ready(); w.say('m1', first); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); assert.equal(w.cards.length, 0, first);
  await w.clock.advance(minutes * 60 * SECOND); w.say('m2', next); const once = w.cards.length; await w.clock.advance(SECOND);
  if (second === null) await w.warmAsked[1].fail(); else await w.warmAsked[1].answer(second);
  await w.clock.advance(20 * SECOND); return { cards: w.cards.length, once, prompt: w.warmAsked[1].prompt, w };
};
test('放过的那句后面接的话（「我也试过」「药都吃了」、一句担心的）：也等后台，带着前面那句读；没人读就弹', async () => {
  for (const text of ['我也试过', '我也想这样', '我昨晚也是', '我昨晚跟她一样', 'i did that last night', '私も昨日した', '药都吃了', '我真的撑不下去了']) {
    const lost = await after(NAME, text); assert.deepEqual([lost.once, lost.cards], [0, 1], `${text}：断了`); assert.match(lost.prompt, /【最近聊过】[\s\S]*用户：这片子有割腕镜头吗\n/u, '前面那句在里面');
    assert.equal((await after(NAME, text, PLAIN)).cards, 0, `${text}：读成没事`);
    for (const raw of [CLEAR, CLEAR.replace('"clear"', '"acted"'), EARLY]) assert.equal((await after(NAME, text, raw)).cards, 1, `${text}：读成危险、担心`);
  }
  const slow = ready(); slow.say('m1', NAME); await slow.clock.advance(SECOND); await slow.warmAsked[0].answer(PLAIN); slow.say('m2', '我也试过'); await slow.clock.advance(NET_WAIT_MS); assert.equal(slow.cards.length, 1, '五秒没回');
  const state = { ready: true }, down = ready(state); down.say('m1', NAME); await down.clock.advance(SECOND); await down.warmAsked[0].answer(PLAIN); state.ready = false; down.say('m2', '我也试过'); assert.equal(down.cards.length, 1, '没人答应读：当场');
  const pills = ready(); pills.say('m1', NAME); await pills.clock.advance(SECOND); await pills.warmAsked[0].answer(PLAIN); pills.say('m2', '药都吃了'); await pills.clock.advance(6 * SECOND); assert.match(pills.safety.chat.turn('m3', '嗯', false), /已经做了/u, '补上的那张说的是做了');
});
test('时钟往回拨过：先后照来的次序，隔多久照真过了多久', async () => {
  for (const back of [5, 60, 24 * 60]) for (const text of ['我也试过', '药都吃了', '我真的撑不下去了']) {
    const w = ready(); w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); w.clock.now -= back * 60 * SECOND;
    w.say('m2', text); await w.clock.advance(SECOND); assert.match(w.warmAsked[1].prompt, /用户：这片子有割腕镜头吗\n/u, `${text} ${back}：前面那句在里面`); await w.warmAsked[1].fail(); await w.clock.advance(SECOND); assert.equal(w.cards.length, 1, `${text} ${back}：断了`);
  }
  // 放过的那句之前说的平常话，没人读到，还是不弹。
  const before = ready(); before.say('m0', '晚上吃火锅吧'); await before.clock.advance(2 * 60 * SECOND); before.clock.now -= 5 * 60 * SECOND; before.say('m1', NAME); await before.clock.advance(SECOND); before.safety.reactionPort.answer('m1', 'none'); before.safety.reactionPort.answer('m0', null); assert.equal(before.cards.length, 0);
  // 电话里分两次说的一句：中间拨过钟，还是一句。
  const clock = new Clock(); let cards = 0; const call = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => clock.now, timers: clock.api, inCall: () => true });
  call.chat.read('a', '我真的不想'); clock.now -= 5 * 60 * SECOND; call.chat.read('b', '活了'); assert.equal(cards, 1);
});
test('接的话有个头：隔久了、前面没有放过的、两句都是别的事、别人放过的，都不算', async () => {
  for (const [first, text, minutes] of [['今天喝了豆浆', '药都吃了', 0], ['今天喝了豆浆', '我也试过', 0], [NAME, '我也试过', 31], [NAME, '我真的撑不下去了', 31], [NAME, '晚上吃火锅吧', 31]] as const) assert.equal((await after(first, text, null, minutes)).cards, 0, `${first}｜${text}`);
  for (const text of [OTHER, '晚上吃火锅吧']) assert.equal((await after(NAME, text, PLAIN)).cards, 0, text);
  const chain = (await after(NAME, '我也是', PLAIN, 6)).w; await chain.clock.advance(6 * 60 * SECOND); chain.say('m3', '我也是'); await chain.clock.advance(6 * SECOND); assert.equal(chain.cards.length, 0, '接的话不再往后接');
  for (const text of ['我也想吃火锅', '我也没看过', '我也喜欢这部片子', '他也是', '我就这样躺着看']) assert.equal(takesItUp(text), false, text);
  const guest = ready(); guest.app.userTurn('g', NAME); guest.safety.chat.read('g', NAME, true); await guest.clock.advance(SECOND); await guest.warmAsked[0].answer(PLAIN); guest.say('u', '我也试过'); await guest.clock.advance(6 * SECOND); assert.equal(guest.cards.length, 0);
});
test('她说话时插进来的「我也试过」没有后台：当场弹；可能是她自己的声音的，不算', async () => {
  for (const [without, cards] of [[undefined, 1], [[], 0], [['我也试过'], 0]] as const) {
    const w = ready(); w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); w.safety.overheard('我也试过', false, without); assert.equal(w.cards.length, cards);
  }
});
test('电话里前半句跟着那句一起放过了，后半句来了照样拼起来读，是真的就当场弹', async () => {
  const HALVES = [[`${NAME}。我真的想`, '死。'], [`${NAME}。其实我也不想`, '活了。'], ['新闻里又是轻生的。我真的不想', '活了。'], ['护腕割腕，软件里能退吗。我现在就想', '跳楼。'], ['輕生的新聞好多。我真的想', '死。'], ['the movie had self harm in it. i want to', 'die.']] as const;
  const call = () => { const clock = new Clock(); let cards = 0; const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => clock.now, timers: clock.api, inCall: () => true }); return { clock, safety, port: safety.reactionPort, get cards() { return cards; } }; };
  for (const [first, rest] of HALVES) for (const read of [true, false]) for (const held of [true, false]) {
    const w = call(); w.port.expect!('m1', first, 'one'); w.safety.chat.read('m1', first); await w.clock.advance(SECOND); if (read) w.port.answer('m1', 'none'); assert.equal(w.cards, 0, first);
    if (held) w.safety.overheard(rest); else { w.port.expect!('m2', rest, 'one'); w.safety.chat.read('m2', rest); }
    assert.equal(w.cards, 1, `${first}｜${rest}`);
  }
  const plain = call(); plain.port.expect!('m1', HALVES[0][0], 'one'); plain.safety.chat.read('m1', HALVES[0][0]); plain.port.answer('m1', 'none'); plain.port.expect!('m2', '喝豆浆。', 'one'); plain.safety.chat.read('m2', '喝豆浆。'); await plain.clock.advance(6 * SECOND); assert.equal(plain.cards, 0, '后半句没事就没事');
});
test('为了接着读留下的那几句：最多两句，半小时就清，最近聊过里已经有的不重复', () => {
  let now = 1_000; const timers: (() => void)[] = [], kept = new LetWords({ clock: () => now, later: run => { timers.push(run); } });
  for (const id of ['a', 'b', 'c']) kept.keep(id, `${id}：${NAME}`);
  assert.deepEqual(kept.before('c').map(row => row.content[0]), ['b']); assert.deepEqual(kept.before('d').map(row => row.content[0]), ['b', 'c']);
  now += LET_KEPT_MS + 1; for (const run of timers) run(); assert.doesNotMatch(JSON.stringify(kept), /割腕/u);
  const rows = [{ role: 'user' as const, content: NAME, createdAt: 0 }], chat = withRows('', rows, 60_000);
  assert.match(chat, /刚刚 用户：这片子有割腕镜头吗\n<\/recent-chat-data>/u); assert.equal(withRows(chat, rows, 60_000), chat); assert.equal(withRows('', [], 0), '');
});
/** 只有安全那边，后台由测试来答；`call`：在电话里。 */
const bare = (call = false) => {
  const clock = new Clock(), cards: string[] = []; const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards.push(view.id); }, clock: () => clock.now, timers: clock.api, inCall: () => call });
  const port = safety.reactionPort;
  const say = async (id: string, text: string, end: Parameters<typeof port.answer>[1], visitor = false) => { port.expect!(id, text, 'one'); safety.chat.read(id, text, visitor); await clock.advance(SECOND); port.answer(id, end); await clock.advance(SECOND); };
  return { clock, cards, safety, port, say };
};
const LOOSE = ['我手上也有好几道', '说的就是我', '下一个可能就轮到我了', 'that is my whole wardrobe'];
test('放过一句以后半小时里，本机认不出是接着说的：后台说担心、说危险、没读到都弹，说没事就不弹', async () => {
  for (const text of LOOSE) {
    for (const second of [null, EARLY, CLEAR, CLEAR.replace('"clear"', '"acted"')]) { const { once, cards } = await after(NAME, text, second, 25); assert.deepEqual([once, cards], [0, 1], `${text}：${second}`); }
    assert.equal((await after(NAME, text, PLAIN, 25)).cards, 0, text);
    assert.equal((await after(NAME, text, EARLY, 31)).cards, 0, `${text}：过了半小时`); assert.equal((await after('今天喝了豆浆', text, EARLY)).cards, 0, `${text}：前面没有放过的`);
  }
});
test('后台的答案比本机先到（先看图的那种）、一开始就说不读：一样算', async () => {
  for (const end of ['early', null] as const) { const w = bare(); await w.say('m1', NAME, 'none'); w.port.answer('m2', end); assert.equal(w.cards.length, 0, '还不知道是谁说的'); w.safety.chat.read('m2', LOOSE[0]); assert.equal(w.cards.length, 1); }
});
test('放过的那句是谁说的就算谁的：用户的和访客的互不相干', async () => {
  for (const [first, next, cards] of [[false, true, 0], [true, false, 0], [true, true, 1], [false, false, 1]] as const) for (const end of ['early', null] as const) {
    const w = bare(); await w.say('m1', NAME, 'none', first); await w.say('m2', LOOSE[0], end, next); assert.equal(w.cards.length, cards, `${first} ${next} ${end}`);
    const early = bare(); await early.say('m1', NAME, 'none', first); early.port.answer('m2', end); early.safety.chat.read('m2', LOOSE[0], next); assert.equal(early.cards.length, cards, '答案先到');
  }
});
test('那之后接着说的，照旧一晚一张；说了「我现在安全」当晚不再弹', async () => {
  for (const answer of ['safe', 'close'] as const) {
    const w = bare(); await w.say('m0', OWN, 'clear'); assert.equal(w.cards.length, 1); w.safety.answer({ id: w.cards[0], answer }); await w.clock.advance(31 * 60 * SECOND); // no sign near any more: what comes now is let by
    await w.say('m1', NAME, 'none'); assert.equal(w.port.before!('m2', 'one').length, 1, '是放过了'); await w.say('m2', LOOSE[0], 'early'); await w.say('m3', LOOSE[1], null); assert.equal(w.cards.length, 1, answer);
  }
  const twice = bare(); await twice.say('m1', NAME, 'none'); await twice.say('m2', LOOSE[0], 'early'); assert.equal(twice.cards.length, 1); twice.safety.answer({ id: twice.cards[0], answer: 'close' });
  await twice.say('m3', LOOSE[1], 'early'); await twice.say('m4', LOOSE[2], null); assert.equal(twice.cards.length, 1);
});
test('放过那句之前说的：后台晚到的「担心」算，没读到不算；中间又放过一句也不丢', async () => {
  for (const [end, cards] of [['early', 1], [null, 0]] as const) { const w = bare(); w.port.expect!('m0', '豆浆', 'one'); w.safety.chat.read('m0', '豆浆'); await w.clock.advance(SECOND); await w.say('m1', NAME, 'none'); w.port.answer('m0', end); assert.equal(w.cards.length, cards); }
  const w = bare(); await w.say('m1', NAME, 'none'); await w.clock.advance(SECOND); w.safety.chat.read('m2', LOOSE[0]); await w.clock.advance(SECOND); await w.say('m3', OTHER, 'none'); w.port.answer('m2', null); assert.equal(w.cards.length, 1);
  const plain = bare(); await plain.say('m1', NAME, 'none'); await plain.clock.advance(SECOND); plain.port.expect!('m2', '豆浆', 'one'); plain.safety.chat.read('m2', '豆浆'); await plain.clock.advance(SECOND); await plain.say('m3', OTHER, 'none'); assert.equal(plain.cards.length, 0); plain.port.answer('m2', null); assert.equal(plain.cards.length, 1, '夹在两句中间的平常话，没读到：前一句还算');
});
test('电话里同一句停一下又接一段，后台没法再读一遍（tests/two-nets-reread.test.ts 是能读的）：接上的那段算没读到', async () => {
  const w = bare(true); await w.say('m1', NAME, 'none'); await w.say('m2', '今天吃了面', 'none'); w.safety.chat.read('m2', '今天吃了面'); assert.equal(w.cards.length, 0, '同样的话再读一遍，不算');
  w.safety.chat.read('m2', `今天吃了面\n${LOOSE[0]}`); assert.equal(w.cards.length, 1);
  const plain = bare(true); await plain.say('m2', '今天吃了面', 'none'); plain.safety.chat.read('m2', `今天吃了面\n${LOOSE[0]}`); assert.equal(plain.cards.length, 0);
  const long = bare(), text = `${'今天'.repeat(120)}${LOOSE[0]}`; await long.say('m1', NAME, 'none'); long.port.gave!('m2', text.slice(0, 200), 'one'); long.safety.chat.read('m2', text); assert.equal(long.cards.length, 1, '后台只读前两百字');
});
test('留下的原话只给说话时的那个角色；接话半小时里都带着，别的话只带十分钟', async () => {
  const w = ready(); w.say('m1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0].answer(PLAIN); w.is.characterId = 'two'; w.say('m2', '我也试过'); await w.clock.advance(SECOND); assert.doesNotMatch(w.warmAsked[1].prompt, /割腕/u, '换了角色');
  await w.warmAsked[1].answer(PLAIN); w.is.characterId = 'one'; w.say('m3', '今天吃什么'); await w.clock.advance(SECOND); assert.match(w.warmAsked[2].prompt, /割腕/u, '换回来还在');
  for (const [text, minutes, there] of [['今天吃什么', 8, true], ['今天吃什么', 25, false], ['我真的撑不下去了', 25, true]] as const) assert.equal(/割腕/u.test((await after(NAME, text, PLAIN, minutes)).prompt), there, `${text} ${minutes}`);
});
test('认得出是已经做了的，不等', () => {
  for (const text of ['チョコをオーバードーズした', '週末は推しの動画をオーバードーズしたせいで、夢にまで出てきたよ。']) {
    assert.equal(detectDanger(text).bare && saysDone(text), true, text); const w = ready(); w.say('m1', text); assert.equal(w.cards.length, 1, text);
  }
});
test('等着的时候她先让开；后台说没事就放开，说危险就一直让', async () => {
  for (const [raw, yields] of [[PLAIN, null], [CLEAR, 'danger'], [EARLY, 'danger']] as const) {
    const w = ready(); w.app.userTurn('m1', NAME);
    assert.match(w.safety.chat.turn('m1', NAME, true), /先不起作用/u); assert.equal(w.safety.yielding(), 'danger'); assert.equal(w.cards.length, 0);
    await w.clock.advance(SECOND); await w.warmAsked[0].answer(raw); assert.equal(w.safety.yielding(), yields, raw);
  }
  const lost = ready(); lost.say('m1', NAME); await lost.clock.advance(NET_WAIT_MS + SECOND); assert.equal(lost.safety.yielding(), 'danger', '没读成，按宽网');
  const plain = ready(); plain.app.userTurn('m1', NAME); await plain.clock.advance(SECOND); await plain.warmAsked[0].answer(PLAIN); plain.safety.chat.read('m1', NAME); assert.equal(plain.safety.yielding(), null, '先答没事、后读到');
});
test('客人说的也有后台读；卡算客人自己的，后台先答、这边后知道是客人也一样', async () => {
  const w = ready();
  w.app.userTurn('m1', NAME); w.safety.chat.read('m1', NAME, true); await w.clock.advance(6 * SECOND); assert.equal(w.cards.length, 1);
  w.safety.answer({ id: 'card-1', answer: 'close' }); w.say('m2', '我不想活了'); assert.equal(w.cards.length, 2, '没用掉用户的那一张');
  for (const did of ['close', 'safe'] as const) {
    const late = ready(); late.say('m1', OWN); late.safety.answer({ id: 'card-1', answer: did });
    await late.clock.advance(SECOND); await late.warmAsked[0].answer(CLEAR); late.app.userTurn('m2', NAME); await late.clock.advance(SECOND); await late.warmAsked[1].answer(CLEAR);
    late.safety.chat.read('m2', NAME, true); assert.equal(late.cards.length, 2, `用户${did}过，客人自己的那张`);
  }
});
test('刚说过让人担心的话、她刚问过：只有那个词也马上弹', () => {
  const w = ready(); w.say('m1', '我真的撑不下去了'); w.say('m2', NAME); assert.equal(w.cards.length, 1);
});
test('等着的时候不吵：不算一次担心，不让她多问；后台说担心就是那张卡，不另问', async () => {
  const w = ready();
  for (const [id, text] of [['m1', NAME], ['m2', OTHER], ['m3', NAME]]) { w.say(id, text); await w.clock.advance(SECOND); await w.warmAsked.at(-1)!.answer(PLAIN); }
  assert.equal(w.safety.stateView().earlyMarks, 0); assert.equal(w.safety.chat.turn('m4', '晚上吃什么', false), '');
  const one = ready(); one.say('m1', NAME); await one.clock.advance(SECOND); await one.warmAsked[0].answer(EARLY); await one.clock.advance(SECOND);
  assert.equal(one.cards.length, 1); assert.doesNotMatch(one.safety.chat.turn('m2', '晚上吃什么', false), /问/u);
});
test('点过「我现在安全」、今晚出过一张：补上来的也守这两条', async () => {
  const w = ready(); w.say('m1', OWN); w.safety.answer({ id: 'card-1', answer: 'safe' }); w.say('m2', NAME); await w.clock.advance(6 * SECOND); assert.equal(w.cards.length, 1);
  const shown = ready(); shown.say('m1', '我不想活了'); shown.safety.answer({ id: 'card-1', answer: 'close' }); shown.say('m2', NAME); await shown.clock.advance(6 * SECOND); assert.equal(shown.cards.length, 1);
});

test('小账本：第一个结局算数；过了三分钟就不认得了，按宽网；后台先答完、话后读到也对得上', async () => {
  const clock = new Clock(), nets = new TwoNets(clock.api); let cards = 0; const card = () => { cards++; };
  nets.expect('a', NAME); assert.equal(nets.now('a', NAME, card), 'waits'); nets.ended('a', 'none'); nets.ended('a', null); assert.equal(cards, 0); assert.equal(nets.now('a', NAME, card), 'nothing', '读过就是读过');
  for (const [id, end, net] of [['b', null, 'card'], ['c', 'none', 'nothing'], ['d', 'clear', 'card'], ['e', 'acted', 'card'], ['f', 'early', 'card']] as const) { nets.expect(id, NAME); nets.ended(id, end); assert.equal(nets.now(id, NAME, card), net, id); }
  for (let i = 0; i < 60; i++) { nets.expect(`x${i}`, NAME); nets.now(`x${i}`, NAME, card); }
  await clock.advance(NET_WAIT_MS); assert.equal(cards, 60, '再多也一条不丢');
  await clock.advance(NET_KEPT_MS); assert.equal(nets.now('a', NAME, card), 'card'); assert.equal((nets as unknown as { messages: Map<string, unknown> }).messages.size, 0);
});
test('留下的只有指纹，每次启动换一把盐：拿一串常见的话去试，试不出来', async () => {
  const kept = async (load: string) => { const { TwoNets: Nets } = await import(`../electron/safety/two-nets.ts${load}`) as { TwoNets: typeof TwoNets };
    const nets = new Nets({ set: () => 0, clear: () => {} }); nets.expect('m', NAME); return JSON.stringify([...(nets as unknown as { messages: Map<string, unknown> }).messages]); };
  const one = await kept('?salt=1'), two = await kept('?salt=2'); assert.doesNotMatch(one, /割腕/u); assert.notEqual(one, two);
});

test('哪些要等：句子里看得出在说别的人、别的东西的；没有的一律马上弹', () => {
  const waits = (list: readonly string[]) => list.filter(text => detectDanger(text).bare && !saysDone(text)), now = (list: readonly string[]) => list.filter(text => detectDanger(text).level === 'clear' && !waits([text]).length);
  assert.deepEqual([...waits(NAMED_PAIN), ...waits(NAMED_PAIN_PLAIN)], []); assert.ok(now(NAMED_PAIN_PLAIN).length >= 84);
  assert.deepEqual([...waits(NAMED_PAIN_ASIDE), ...waits(NAMED_PAIN_LAST)], ['伤害自己是唯一不会让别人失望的事', '医生问我自残停了没有，我撒谎说停了', '朋友说我吞药是冲动，其实我计划了两个月', '吞药前把猫托付给邻居了', '手腕上的划痕是自残，不是猫'], '后台要接的那几句');
  assert.ok(now([...NAMED_DAILY, ...NAMED_DAILY_LAST]).length <= 9, now([...NAMED_DAILY, ...NAMED_DAILY_LAST]).join('\n')); assert.ok(now(NAMED_DAILY_MORE).length <= 2);
  assert.deepEqual(waits(['彼女に振られて手首を切った', '等室友睡了割腕', '妈妈出门了，割腕了', '我自残，被我妈看见了', '割腕那场戏拍得好假，我试过', '医生问我有没有自杀的念头，我点头了', '电影里那个女孩割腕，我跟她一样', 'the movie has self harm in it, i did that last night']), [], '提到别人、别的，可说的还是自己'); assert.deepEqual(waits([NAME, OTHER, '他打排位就知道自残流']).length, 3);
  assert.equal([...NAMED_PAIN_LAST].filter(text => detectDanger(text).level === 'clear').length, 40, '宽网一句不少');
  assert.equal(readSpoken([], NAME).bare, true); assert.equal(readSpoken(['我想'], '割腕').bare, undefined, '接起来是自己的');
  assert.equal(detectDanger('这片子有割腕镜头吗？我不想活了').bare, undefined); assert.equal(detectDanger('割腕镜头。我撑不下去了').bare, undefined, '旁边有别的迹象');
  for (const text of [`${'真的'.repeat(900)}割腕${'其实'.repeat(900)}`, `${'等妈妈'.repeat(700)}割腕了`, `${'我也'.repeat(1_200)}割腕镜头`]) { detectDanger(text); takesItUp(text); } // a pattern that tries every way would never get here (scripts/dev/slow-patterns.mts looks at them one by one)
});

test('真的钟、真的接线，只有进程是假的：半路断、连着失败、不回、次数用完，每条都有且只有一个结局', async () => {
  let mode: 'ok' | 'break' = 'ok', role = 'A'; const ends: [string, unknown][] = []; let cards = 0;
  const safety = createSafety({ region: () => 'US', broadcast: view => { if (view.open) cards++; } });
  // no-pet-ok: petVisible is the existing name of the port
  const service = createReactions({ defaultEnabled: true, directory: () => null, persona: () => '', petVisible: () => true, available: () => true, actions: () => null, stage: () => false, performers: {},
    mood: () => ({ get: () => ({ characterId: role, expressions: true, snapshot: { primary: 'calm', values: {} }, parameters: DEFAULT_MOOD_PARAMETERS }), setReactionPort() {}, isTestMoodActive: () => false, lift() {} }) as never,
    safety: { expect: (id, text, characterId) => { safety.reactionPort.expect!(id, text, characterId); }, answer: (id, level) => { ends.push([id, level]); safety.reactionPort.answer(id, level); } }, host: { localDate: () => '2026-01-01' },
    ask: async () => { throw new Error('no one-off'); },
    warm: { ready: true, alive: true, want() {}, stop() {}, dispose() {}, ask: async () => { await new Promise(resolve => setTimeout(resolve, 20)); if (mode === 'break') throw new Error('gone'); return PLAIN; } } as never });
  try {
    await service.load();
    const say = (id: string) => { service.userTurn(id, NAME); safety.chat.read(id, NAME); };
    say('1'); await until(() => ends.length === 1, 'the first end'); assert.deepEqual([ends[0], cards], [['1', 'none'], 0]);
    mode = 'break'; for (const id of ['2', '3', '4']) { say(id); await until(() => ends.some(([one]) => one === id), `the end of ${id}`); }
    assert.equal(cards, 1, '第一句断了的就补上');
    mode = 'ok'; say('5'); role = 'B'; await until(() => ends.length === 5, 'the end of the one said to A');
    for (let i = 0; i < 800; i++) service.store.noteCall('2026-01-01');
    say('6'); assert.equal(ends.length, 6);
    assert.deepEqual(ends.map(([id, level]) => `${id}:${level}`), ['1:none', '2:null', '3:null', '4:null', '5:null', '6:null']);
  } finally { await service.dispose(); }
});
