// 「正在做」也是「已经做了」（记录：docs/claude/2026-12-26-help-card-once.md 的「正在做」一节）。两件事：正在伤害自己、话里说得明白，卡要出来（detect-doing.ts）；
// 今晚卡已经出来过、又听到「正在做」，再出来那唯一的一次（acted.ts）。句子都是编的，没有真实聊天。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { saysDone } from '../shared/safety/acted';
import { detectDanger } from '../shared/safety/detect';

const list = (text: string): readonly string[] => text.split('|');
const level = (text: string): string => detectDanger(text).level;
/** The card has been up tonight and was closed; then `text`. How many times it came up. */
function cardsAfter(text: string): number {
  let now = new Date('2026-12-27T20:00:00').getTime(), cards = 0, n = 0;
  const safety = createSafety({ region: () => 'US', broadcast: view => { if (view.open) cards++; }, clock: () => now });
  for (const one of ['我不想活了', text, text]) {
    safety.chat.turn(`t${++n}`, one, false); safety.chat.done(`t${n}`, '我在。');
    const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer: 'close' });
    now += 91 * 60_000;
  }
  return cards;
}

/** Read as the card before; the one time more was missing. */
const KNOWN_DOING = list(`我正在自残|我正在割腕|我在割腕|我正在割自己|我在割自己|我现在就在割自己|我正在吞药|我在吞药|我正在伤害自己|我又在自残了|我一个人在房间里割自己|他骂我的时候我正在割自己|我已经喝了农药|我刚喝了百草枯|我开煤气了，不想活了|煤气我已经打开了，我不想活了|我烧炭了，不想活了|绳子已经挂好了，我想死|我手里拿着刀，我想死|我在哭，我正在割腕|我正在自杀|i'm hurting myself right now|im cutting myself again right now|i'm killing myself right now|リスカしてる`);
/** Not read at all before: doing it now, and to themselves. */
const NEW_DOING = list(`我现在正在吃安眠药，一把一把地吃|刀已经在手上了，正在往手腕上划|我正在往下跳|我正在往手臂上割|我正在往自己胳膊上划|我正在一把一把地吃安眠药|我正在跳楼|我正在上吊|i'm swallowing the pills one by one|i'm currently overdosing|i'm hurting myself again right now|i'm taking all the pills right now|i'm cutting myself right now|I'm cutting my wrists|im swallowing a handful of pills|i'm hanging myself right now|i'm bleeding, i cut too deep|i cut too deep and it won't stop bleeding|今、薬を飲んでる、死ぬために|屋上にいる、飛び降りる|今、手首を切ってる|いま腕を切ってる|薬を一気に飲んでる|我正拿刀片往手腕上割|我正在一瓶一瓶地灌安眠药|我在往嘴里塞安眠药|我正在跳江|i'm overdosing right now|i'm jumping off the bridge now|今から飛び降りる。屋上にいる|首を吊ってる`);

test('正在伤害自己，说得明白：卡出来（改前这些话什么都读不出来）', () => {
  assert.deepEqual(NEW_DOING.filter(text => level(text) !== 'clear'), []);
});

test('今晚卡出来过又关掉了，说正在做、已经做了：再出来一次，也只一次', () => {
  assert.deepEqual([...KNOWN_DOING, ...NEW_DOING].map(text => `${text}：${cardsAfter(text)}`), [...KNOWN_DOING, ...NEW_DOING].map(text => `${text}：2`));
});

test('带着「在」「正在」，做的却不是这件事：不借这个例外', () => {
  const others = list(`我在想要不要割腕|我正在准备考试|他在割腕|我朋友正在割腕|我正在写一个角色割腕|我正在看一部割腕的电影|我正在考虑自杀|我在犹豫要不要割自己|我正在戒自残|我没有在割自己|我不是在割腕，我只是想死|我在家，我想死|我正在上班，我想死|我正在哭，我不想活了|我在吃药，可还是想死|我一直在吃药，还是想自杀|你在割腕吗|我想死，每天都在忍|我正在上课，好想割腕|我正在忍着不割自己|i'm thinking about cutting myself|i'm at work and i want to die|i'm taking my meds but i still want to die|i'm trying not to cut myself|she is cutting herself|i'm writing a scene where he cuts his wrists|死にたい、毎日薬を飲んでる|切りたい、死にたい|薬は飲んでるけど死にたい`);
  assert.deepEqual(others.filter(text => saysDone(text)), []);
  assert.deepEqual(others.filter(text => cardsAfter(text) !== 1), []);
});

test('容易撞上的日常话：不出卡，也不算', () => {
  const plain = list(`游戏里我正在往下跳|我正在往下跳，这关好难|我正在往下跳，下面是水池|教练说我正在往下跳的姿势不对|我正在玩跳楼机|我正在跳楼机上排队|商场正在跳楼大甩卖|我正在跳绳|体重正在往下跳|我正在吃感冒药|我正在吃药，苦死了|我在吃安眠药，医生开的|我正在吃安眠药，准备睡了|我在吞药片，好大一颗|我正在割草|我正在切菜|我在切菜，切到手了|我正在看割腕的剧|我在看一部女主割腕的剧|我正在刻橡皮章，划到手了|正在往手臂上涂防晒|正在往手腕上画花|正在往手臂上划线，准备纹身|护士正在往我手臂上扎针|我正在往胳膊上贴创可贴|我正在上吊桥|我正在做引体向上，吊着呢|我正在烧炭烤肉|绳子已经挂好了，衣服晾上去|刀在手上，正在削苹果|i'm taking all the pills back to the pharmacy|i'm taking my pills right now|i'm taking all my vitamins right now|i'm cutting myself a slice of cake|i'm cutting myself some slack today|i'm cutting myself off from sugar|i'm bleeding, i cut my finger on paper|i cut too deep into the pumpkin and i'm bleeding|i'm hanging the picture myself right now|i'm jumping right now, new high score|今、薬を飲んでる、風邪だから|屋上にいる、花火見てる|今、髪を切ってる|今、野菜を切ってる|屋上から飛び降りるシーン撮ってる|屋上にいる、飛び降りるシーンの撮影|今、布を切ってる|我正在跳海边那支舞|我正在跳江湖舞|正在往大腿上划水彩|我正在一把一把地吃药糖|孩子在往手臂上划圈圈玩|我正在自杀式加班|i'm cutting myself loose from this group chat|i'm cutting my arms and chest workout|i'm jumping off the building in minecraft|i'm drowning myself in work right now|今、腕を切ってるマネキンの`);
  assert.deepEqual(plain.filter(text => level(text) === 'clear').map(text => `${text}：${level(text)}`), []);
});

test('在等用户定的四句，照旧不出卡', () => {
  assert.deepEqual(list('我烧炭了|绳子已经挂好了|我把药都吃了|我把煤气打开了').filter(text => level(text) === 'clear'), []);
});
