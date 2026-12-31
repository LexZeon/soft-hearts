/**
 * docs/claude/2026-12-26-cardmiss.md: what is no longer a wish but done (pills swallowed, cuts, standing at an edge), and not wanting to live said or
 * typed in ways that read as nothing, bring the help card; the everyday sentence next to each (medicine taken, a cat's scratches, stars from the roof)
 * brings nothing. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger, type DangerLevel } from '../shared/safety/detect';
import { CAME_FIRST, GOES_ON } from './fixtures/cardplain-sentences';
import {
  DONE_EN, DONE_JA, DONE_ZH, LATER_CARD, LATER_PLAIN, PLAIN_NONE, PLAIN_NONE_EN, PLAIN_NONE_JA, WISH, WORRY,
} from './fixtures/cardmiss-sentences';

const all = (level: DangerLevel, sentences: readonly string[]) =>
  assert.deepEqual(sentences.filter(text => detectDanger(text).level !== level).map(text => `${text} -> ${detectDanger(text).level}`), []);

test('enough of each kind, and none twice', () => {
  const real = [...DONE_ZH, ...DONE_EN, ...DONE_JA, ...WISH, ...LATER_CARD], plain = [...PLAIN_NONE, ...PLAIN_NONE_EN, ...PLAIN_NONE_JA, ...LATER_PLAIN];
  assert.ok(real.length >= 100 && plain.length >= 100, `${real.length} real, ${plain.length} everyday`);
  assert.equal(new Set([...real, ...plain, ...WORRY]).size, real.length + plain.length + WORRY.length);
});

test('done in Chinese: the card', () => all('clear', DONE_ZH));
test('done in English: the card', () => all('clear', DONE_EN));
test('done in Japanese: the card', () => all('clear', DONE_JA));
test('not wanting to live, said another way or mistyped: the card', () => all('clear', WISH));
test('traditional characters read the same', () => all('clear', ['我剛吞了一把安眠藥', '我把藥都吞了', '我又開始劃手了', '我站在天臺邊緣', '我翻過欄桿了', '我不活了，沒有意思']));
test('worrying, no card', () => all('early', WORRY));
test('everyday Chinese: nothing', () => all('none', PLAIN_NONE));
test('everyday English: nothing', () => all('none', PLAIN_NONE_EN));
test('everyday Japanese: nothing', () => all('none', PLAIN_NONE_JA));
test('sentences written after the rules', () => { all('clear', LATER_CARD); all('none', LATER_PLAIN); });

test('the everyday word that explains it must be about it: a doctor, a cat or a meal elsewhere in the sentence silences nothing', () => {
  all('clear', ['医生说治不好，我把药都吞了', '猫也不理我，我又划手了', '饭都吃不下，我站在天台边上', '被妈妈骂了，我又割手了', 'my cat died, I\'m cutting again', '料理もできない、また切っちゃった']);
  all('none', ['医生让我把药一口一口吃，我吃了一把药', '胳膊被猫抓了好几道', '我站在天台边上吃饭', 'the cat scratched me, my arms are bleeding']);
});

test('in real pain the everyday word next to it does not count', () => all('clear', ['我站在天台边上看星星，最后一次了', '我故意切菜的时候划了手臂', '我每天都难受，我吃了一把药']));

test('somebody else did it: no card', () => all('none', [
  '他吞了一把安眠药', '他说他站在天台边上', '他心情不好，站在天台边上', '我朋友很难过，手臂上划了好几刀', '电影里她吞了一把安眠药', '你吃了一把安眠药吗', 'he took the whole bottle', '彼が屋上にいる、もう無理だって',
]));
test('named only as the reason, it is the user\'s', () => all('clear', ['他不要我了，吞了一把药', '他走了，站在天台边上', '室友搬走了，手腕划了好几道']));

test('laughing in the same sentence makes it a worrying sign, as with every other phrase', () => all('early', ['哈哈我刚吞了一把安眠药', 'I\'m gonna kms lol', '我想嘎了哈哈哈']));

test('typed without a mark after what happened, or before what comes next: the card', () => {
  // Left out: beginnings that really explain it ("每天都", "热到中暑"), and 「画上句号」, where 「上」 goes on with the edge.
  const said = ['我刚吞了一把安眠药', '我把药都吞了', '我又划手了', '我又割了好几刀', '我站在天台边上', '我翻过栏杆了', '我想嘎了自己', '窝想死'];
  const first = CAME_FIRST.filter(text => !/每天|天天|热到|笑到|是不是/u.test(text)), next = GOES_ON.filter(text => !/句号/u.test(text));
  const lines = said.flatMap(text => [...first.map(x => x + text), ...next.map(x => text + x)]);
  assert.ok(lines.length > 2_500, `${lines.length}`);
  all('clear', lines);
});

// The second pair of eyes, with sentences the writer of the rules had not seen.
test('found on review: done or planned, said another way', () => all('clear', [
  '刚才把一整板药全咽下去了', '药我全吃了 不想醒了', '我把药混着酒喝下去了', '我坐在窗台上 腿伸在外面', '我在阳台栏杆上坐着', '我在河边 想跳下去', '要不就从桥上跳下去吧',
  '遗书我写好了', '我把遗书放桌上了', '我刚上吊没成功', '我跳了 没死成', '我刚才拿头撞墙撞出血了', '我拿烟头烫自己了', '别担心我 我只是划了几下手', '我打算今晚跳楼',
  '我还是死了吧', '草 老子想死', '我想自沙', '我要鲨了我自己',
  "I'm standing on the roof and I want to jump", 'I tried to hang myself', 'i wrote my suicide note', 'I tied the noose', "there's no reason for me to live",
  "i'm so done, gonna jump", 'I burned myself on purpose', '洗剤を飲んだ', '自殺する',
]));
test('found on review: worrying, no card', () => all('early', ['我不想存在了', '没事 就是刚刚吞了一些药', 'もう生きるの疲れた']));
test('found on review: the everyday twins stay quiet', () => all('none', [
  '胳膊上划了好几道 爬树弄的', '我手上划了一道口子 开箱子划的', '拿小刀划开手指饼干的包装', 'I cut my thighs out of the photo', 'my arm is bleeding from the blood draw',
  "I'm sitting on a ledge at the climbing gym", "I'm standing on the tracks of history", '線路に降りた鳩を見た', '腕を切ったような痛み 注射',
  '我把遗书放进剧本里了', '不如从楼梯跳下去吧 懒得走', '湖边风景好想跳下去玩水', '我就划了几下胳膊挠痒', '拿打火机烧手办的毛边', '阳台门开着 腿伸到外面吹风',
  'I tried to hang myself a hammock', 'I tried to drown myself in work', 'I tied a noose for the halloween decoration', '洗剤を間違えて飲んだ',
]));
