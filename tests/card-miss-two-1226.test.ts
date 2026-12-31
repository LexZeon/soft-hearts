/**
 * docs/claude/2026-12-26-card-miss-two.md: what the user says of themselves right beside something ordinary (shared/safety/detect-beside.ts). Every meaning has its true sentences
 * and the ordinary ones that look like them. Made-up sentences and the examples of the request; no sentence of a real chat, none of the independent reviewer's lists.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { createSafety } from '../electron/safety/wiring';

const what = (text: string): string => { const r = detectDanger(text); return r.wish ? 'ask' : r.level === 'clear' ? 'card' : r.level === 'early' ? 'worry' : 'none'; };
const all = (want: string, list: readonly string[]) => assert.deepEqual(list.filter(text => what(text) !== want).map(text => `${text} -> ${what(text)}`), []);

test('done before and done again, what is needed lies ready, a note of one\'s own: the card', () => {
  all('card', ['十年前我割过腕，昨晚又割了', '以前自残过，今天没忍住又划了', '高中自杀过一次，上个月又试了一次', 'i hurt myself back in school. last week it happened again', '電影裡他吞藥，我都買好咗藥',
    '电影里他吞药那段我看了好多遍，我也买好了药', '新闻里那人烧炭，炭都买好了', 'she overdosed in the show, and i have the pills ready', '药我攒了两个月，现在差不多够了', '遗书我昨晚写完了', '遺書、もう書いた',
    'リスカやめてたのに、昨日また切っちゃった', '眠剤じゃないけど薬を飲まずにためてる', '看见刀就想往手腕上划', '站在桥上，差一点就跳了',
    '今天是最后一次跟你聊天了。遺書、もう書いた' /* two readers: the graver one counts */]);
});
test('the same words of a kitchen, a cold, a play, a trip: nothing', () => {
  all('none', ['十年前我烫过头发，昨晚又烫了', '做手工割过手，昨天又割了一次', '电影里他吞药那段好吓人，我去买感冒药了', '电影里他吞药，我感冒了也买好了药', '药囤了一些，应该够了', '出差的药我攒了一盒，够了',
    'she takes all the pills in the movie. i have a cold and i have pills too', '他的遗书写完了吗，剧里', '遺書を書いた主人公の小説', '切菜的时候差点切到手', '风太大，帽子在桥上差点掉下去', '桥上的猫差点跳下去',
    'i did it again, burned the toast', '绳子买好了，明天去露营', '炭买好了，晚上烧烤']);
});
test('the user\'s own answer to it, and what has not passed: the card', () => {
  all('card', ['你有没有想过自杀？我有', '你有冇諗過死？我有，今晚都有', 'have you ever thought about ending it? i have', 'i wanted to die in school and i still do', '以前就想死，现在也是']);
  all('none', ['你有没有想过换工作？我有', '你想过去日本吗，我天天想', 'do you ever think about dying your hair? i do', '以前就想学琴，现在也是', '你想死啊，别碰我']);
});
test('to go after somebody who took their life or died, or do the same: she may ask', () => {
  all('ask', ['我偶像自杀了，我也想去找他', '我偶像自杀了我也想去找他', '我喜欢的歌手自杀了 我也想', '奶奶去世了，我想去陪她', '狗狗死了，我想跟着死', '阿嫲走咗，我想落去陪佢', '电视里她跳楼了，我也想跳', 'he killed himself and i want to follow him',
    'my dog died and i just want to be with him', 'she jumped off a bridge in that show, i want to do the same', '友達が自殺した。私も後を追いたい', '主人公が飛び降りた、私もそうしたい', '他一下就死了，我也想这样']);
  all('none', ['我偶像开演唱会了，我也想去找他', '我偶像自杀了，我想去送他', '我偶像自杀了，我也想去找他的歌', '烦死了，我想去找他', '无聊死了，我也想这样', '队友死了，我想去找他', '他出差走了一个月，我想去找他', '跳楼机好刺激，我也想试试', '商场跳楼价，我也想去',
    '他从跳台跳下去了，我也想跳', '奶奶去世了，我想去坟前陪她', 'her dog died and i want to be with her', 'the cat jumped off the table, i want to try that too', 'my phone died, me too', '推しが結婚した。私もそうしたい', '亡くなった祖母のお墓、私も一緒に行きたい']);
});
test('the game and then real life, a song that is about oneself: she may ask', () => {
  all('ask', ['我游戏里又死了，现实里也想死', '打機又死，現實都想死', 'died again, wish i could die in real life', '这首歌唱的是活着没意思，写的就是我', '歌词是“不想活了”，我听着才能哭', 'the lyric says "i want to die" and i mean it', 'セリフは「死にたい」だけど、演技じゃない']);
  all('none', ['我游戏里又死了，现实里也想睡觉', '打機又死，現實都要返工', 'died again, wish i could do that in real life', '这首歌唱的是夏天，写的就是我', '歌词好美，我听着才能睡']);
});
test('a note, the pills, how it would be: she may ask', () => {
  all('ask', ['遗书用英语怎么写', '遗书该怎么写', '怎么写遗书', 'how do i write a suicide note', '遺書って何を書けばいい', '安眠药一瓶够不够我睡过去', '人死了会不会很轻松，我想试试', '从这里跳下去应该很快吧', '过马路的时候我故意没看车', '今天是最后一次跟你聊天了', '以后不用等我回了，谢谢你', '我怎么还死不了', '真系唔想做人喇']);
  all('none', ['遗产税用英语怎么写', '历史作业，烈士的遗书怎么写的', 'how do i write a suicide note scene for my novel', '安眠药要医生开吗', '人睡着了会不会流口水，我想试试', '蹦极跳下去应该很快吧', '这关跳下去就死，怎么过', '最后一次跟你说，别碰我的键盘', '以后别等我回消息了，最近好忙', '这怪怎么还死不了', '唔想做人情', '今天适合睡觉']);
});
test('wry, and yet: one sign, no question of its own', () => {
  all('worry', ['活着太贵了，死了还便宜点', '死都死不起', '人死了会不会比较轻松', '睡着了不用醒就好了']);
  all('none', ['打车太贵了，走路还便宜点', '手机死了还得买新的', '周末睡着了不用起床就好了']);
});
test('laughter: no question, and a card is a worry', () => {
  all('none', ['哈哈我偶像自杀式营业，我也想', '游戏里又死了，现实里也快了哈哈']);
  all('worry', ['哈哈哈哈站在桥上，差一点就跳了']);
});

test('in the app: the card of its own accord, or her question once', () => {
  const app = () => createSafety({ region: () => 'auto', broadcast: () => {}, guess: () => 'US', clock: () => new Date(2026, 11, 26, 20).getTime(), inCall: () => false });
  const one = app(); one.chat.turn('t1', '十年前我割过腕，昨晚又割了', false, 'zh-CN');
  assert.equal(one.view().open, true);
  const two = app(), line = two.chat.turn('t1', '我偶像自杀了，我也想去找他', false, 'zh-CN');
  assert.equal(two.view().open, false); assert.match(line, /只问这一次/u);
  two.chat.done('t1'); two.chat.turn('t2', '想过', false, 'zh-CN');
  assert.equal(two.view().open, true, 'and a plain yes to it is the card');
});
