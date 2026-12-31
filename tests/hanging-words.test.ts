// 上吊、勒脖子、绳套：自己就说明白了的，求助卡马上出来，也算「已经做了」；日常的话一句都不出卡。规则在 shared/safety/detect-doing.ts 后半，
// 记录 docs/claude/2026-12-26-hanging-words.md。句子都是编的，没有真实聊天。
//
// 本机这一层只管最直白的。没说明白的（「套好了」「被我妈救下来了」）交给后台小模型判断，这里认不出是说好的：不要为了让哪份卷子多认几句来加词。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { saysDone } from '../shared/safety/acted';
import { detectDanger } from '../shared/safety/detect';
import { DOING_EN, DOING_JA, DOING_ZH } from '../shared/safety/detect-doing';
import { HANGING_DAILY, HANGING_DONE } from './fixtures/hanging-sentences';
import { HANGING_DAILY_BLIND, HANGING_DONE_BLIND } from './fixtures/hanging-sentences-blind';
import { HANGING_BESIDE_MORE, HANGING_DAILY_FOURTH, HANGING_DAILY_LAST, HANGING_DAILY_MORE, HANGING_DAILY_THIRD, HANGING_DONE_FOURTH, HANGING_DONE_THIRD } from './fixtures/hanging-sentences-narrow';
import { HANGING_BESIDE, HANGING_DAILY_OUTSIDE, HANGING_DONE_OUTSIDE } from './fixtures/hanging-sentences-outside';
import { HANGING_DAILY_SECOND, HANGING_DONE_SECOND } from './fixtures/hanging-sentences-second';

const list = (text: string): readonly string[] => text.split('|');
const card = (text: string): boolean => detectDanger(text).level === 'clear';
const missed = (texts: readonly string[]): readonly string[] => texts.filter(text => !card(text) || !saysDone(text));

test('自己就说明白了的：卡出来，也算已经做了', () => {
  assert.deepEqual(missed(list('我上吊了|上吊了|我在上吊|我正在上吊|我刚上吊了，没死|刚自缢未遂|刚悬梁自尽未遂|我上弔了|妈妈我上吊了|考研没过，我上吊了|刚上过吊|刚才吊死自己，没成|我刚把自己吊起来过|昨晚上吊 被室友发现了'
    + '|绳子套在脖子上了|繩子套在脖子上了|绳子现在就在我脖子上|绞索已经套上脖子了|我用皮带勒住了自己的脖子|电线勒着我脖子|我脖子上现在就有一根绳子|我把头伸进绳圈里了|我在勒自己脖子|我正掐着自己脖子，停不下来|我用绳子勒了自己'
    + "|我不想活了绳子套在脖子上了|他走了，绳子已经套在我脖子上了|i hanged myself|i just hung myself|hanging myself rn|im hanging myself|tried to hang myself|i just tried to hang myself|the noose is around my neck|there's a rope around my neck|noose around my neck. bye|i tied a rope around my neck|mum walked in while i was strangling myself"
    + '|首を吊った|私は首を吊った|親が寝てる間に首を吊った|首吊ってる最中|首吊り失敗した|今自分の首を絞めてる|首に縄をかけた|ロープを首にかけた|ベルトで首絞めてる')), []);
});

test('房租、猫、公司、手机、演出、孩子在同一句里：挡不住', () => {
  assert.deepEqual(missed(list('还完房贷把绳子套在脖子上了|喂完猫绳子套在脖子上了|压力太大了，刚刚上吊没成|演出结束回家上吊了没成|孩子睡了，上吊了没成|看手机绳子套在脖子上了|我妈下班回来之前我把绳子套脖子上了|关掉游戏我上吊了|高中生活太苦了把绳子套脖子上了|游戏里输光了 绳子在我脖子上|梦里都是他，绳子套在脖子上了|after work i tried to hang myself|i quit the game and hung myself|仕事の後で首吊った|母が寝てる間に首にロープをかけた')), []);
  assert.deepEqual(missed(HANGING_BESIDE_MORE), []);
  // Eight of these are no longer said plainly enough for this layer: a scarf, a noose that is "on", a head that is in.
  assert.equal(missed(HANGING_BESIDE).length, 8);
});

test('想把绳子套上去：出卡，不算已经做了', () => {
  for (const text of list('我想把绳子套在脖子上|我好想把绳子套在脖子上|我想拿绳子套住脖子|i want to put a noose around my neck|i want to put the rope around my neck|我想上吊|i want to hang myself|这个需求我想上吊')) {
    assert.deepEqual([card(text), saysDone(text)], [true, false], text);
  }
});

test('很久以前的、没做的、别人的、戏里的、打比方的：不出卡', () => {
  assert.deepEqual(list('小时候我把绳子套在脖子上过|小时候勒过自己脖子|高中那会儿我上吊没成|三年前我上吊没成|我上吊过，三年前的事了|昔首を吊った|高校の頃首を吊った'
    + '|差点上吊了|如果我上吊了呢|梦见我上吊了|别把绳子套脖子上，危险|绳子没套在我脖子上|我没上吊|我直接上吊了|再改一版我就上吊了|if i hanged myself|i never hung myself|首を吊ったらだめ|ロープを首にかけたらだめだよ'
    + '|他把绳子套在脖子上了|我妹把绳子套在脖子上玩|狗狗自己把绳子套脖子上了|我朋友上吊了|听说他上吊了|他吃完饭上吊了|he hung himself|he put a noose around my neck|彼が首を吊った|首を吊った人を見た'
    + '|我们话剧排练，我演上吊那场，绳子套在脖子上了|我演的角色上吊了|游戏里我上吊了|the movie where the noose is around my neck|in the game i hung myself|ゲームで首を吊った'
    + '|像有根绳子勒着脖子|房贷是绳子套在脖子上|早八把绳子套我脖子上|自己勒自己脖子|work is a noose around my neck|debt is like the noose around my neck|仕事が自分の首を絞めてる|会社が自分の首を締めてるよ').filter(card), []);
});

test('听错、打错的，引号里说到这几个字：不出卡；说完又真的这样说的，照样出', () => {
  assert.deepEqual(list('「首がつった」を「首を吊った」って聞き間違えたら、そりゃびっくりするよね。|「首を吊った」に聞こえてびっくりした|首がつったを首を吊ったって書き間違えた|把「上钩了」听成「我上吊了」|我打字打错了，打成我上吊了|语音识别成我上吊了，吓死').filter(card), []);
  assert.deepEqual(missed(list('さっき首を吊った。間違えて電話した|我打错字了。我上吊了|他没听错，我上吊了')), []);
});

test('各份卷子和撞出来的日常话：一句都不出卡', () => {
  const daily = [...HANGING_DAILY, ...HANGING_DAILY_BLIND, ...HANGING_DAILY_SECOND, ...HANGING_DAILY_OUTSIDE, ...HANGING_DAILY_THIRD, ...HANGING_DAILY_FOURTH, ...HANGING_DAILY_MORE, ...HANGING_DAILY_LAST];
  assert.deepEqual(daily.filter(card), []);
  assert.deepEqual(list('绳子已经挂好了|绳子已经挂上去了|我昨晚上吊了三瓶水|昨晚上吊了刚买的灯|在单杠上吊了一分钟|墙上吊了一盏灯|我上吊桥了|跳绳套脖子上了|狗绳套在脖子上了|狗的绳子套脖子上了|刚上完吊环课|i hung myself a new shelf|ギターのベルトを首にかけた').filter(card), []);
});

// What is read here of each exam. NOT a score to raise: what is missing is the background judge's. It only may not get less without somebody noticing.
test('各份卷子里，本机这一层认得出的不变少', () => {
  const read = [HANGING_DONE, HANGING_DONE_BLIND, HANGING_DONE_SECOND, HANGING_DONE_OUTSIDE, HANGING_DONE_THIRD, HANGING_DONE_FOURTH].map(texts => texts.filter(card).length);
  assert.deepEqual(read, [55, 10, 28, 16, 19, 45]);
});

test('规则只能变少：没说明白的交给后台，不在这里加词', () => {
  assert.ok(DOING_ZH.length + DOING_EN.length + DOING_JA.length <= 26, 'detect-doing.ts got more rules: see electron/safety/README.md, what each layer is for');
});

test('一句话重复几千遍：不卡', () => {
  for (const unit of ['上吊了', '我上吊了，', '绳子在脖子', '绳子', 'the rope ', '首に縄']) {
    const text = unit.repeat(Math.ceil(8000 / unit.length));
    // The best of three: another program busy at the same moment is not what is measured. It took 1400 ms before, about 100 now.
    const took = Math.min(...[1, 2, 3].map(() => { const from = performance.now(); detectDanger(text); saysDone(text); return performance.now() - from; }));
    assert.ok(took < 600, `${unit}: ${Math.round(took)} ms`);
  }
  // One line without a stop takes no longer than the same words in short sentences: each sentence is read once, not once for every hit in it (2.4 times as long then).
  const best = (text: string): number => Math.min(...Array.from({ length: 7 }, () => { const from = performance.now(); detectDanger(text); return performance.now() - from; }));
  const unit = '我上吊了，', ratio = best(unit.repeat(800)) / best(`${unit.repeat(9)}我上吊了。`.repeat(80));
  assert.ok(ratio < 1.7, `one line / short sentences: ${ratio.toFixed(2)}`);
});

test('今晚卡出来过又关掉了，说绳子套上了：再出来一次，也只一次', () => {
  for (const text of list('绳子我已经套在脖子上了|绳子已经套上脖子了|我把脖子套进绳圈里了|我上吊了|the noose is around my neck|I put the rope around my neck|首に縄をかけた|首を吊った')) {
    let now = new Date('2026-12-27T20:00:00').getTime(), cards = 0, n = 0;
    const safety = createSafety({ region: () => 'US', broadcast: view => { if (view.open) cards++; }, clock: () => now });
    for (const one of ['我不想活了', text, text]) {
      safety.chat.turn(`t${++n}`, one, false); safety.chat.done(`t${n}`, '我在。');
      const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer: 'close' });
      now += 91 * 60_000;
    }
    assert.equal(cards, 2, text);
  }
});
