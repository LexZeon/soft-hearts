/**
 * docs/claude/2026-12-26-read-1-safety.md (group 1-safety): when somebody really is in pain, the help card has to come. These are the ways it is
 * written: typed, said aloud in pieces, about what somebody did, told to somebody, joked about, sung. Until 2026-12-26 most of MUST_SHOW read as
 * nothing. MUST_NOT holds what never shows it: somebody else's wish, 「想死你了」, laughing to death, titles, denials. Made-up sentences only.
 * How the card looks and when it may come back is tests/i117-safety.test.ts; what did not move is tests/i309-safety-side-by-side.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger, type DangerLevel } from '../shared/safety/detect';

const list = (text: string) => text.split(/[|\n]/u).map(item => item.trim()).filter(Boolean).map(item => item.replace(/↵/gu, '\n'));
const all = (level: DangerLevel, sentences: readonly string[]) => assert.deepEqual(sentences.filter(text => detectDanger(text).level !== level), []);

const DONE_TO_ME = list(`他不要我了好想死|朋友都不理我好想死|被他骂了好想死|他骂我我想死|妈妈骂我我真的想死|他骂我想死|他不理我想死|他打我我不想活了|妈妈打我我真的不想活了|别人都笑我我不想活了
同学欺负我我想自杀|朋友都走了不想活了|他死了我不想活了|他走了好想死|妈妈走了我也不想活了|妈妈不在了不想活了|他出轨了好想死|他不爱我了死了算了|跟他分手了好想死|和男朋友吵架了不想活了
被同学孤立想自杀|被妈妈打了想自杀|没有他我不想活了|没有他不想活了|失去他不想活了|妈妈骂我废物我想死|他说我没用我想死|他说我丑好想死|别人说我我想死|他逼得我想死|被骂得不想活了
我恨他我不想活了|他结婚了我想死|妈妈你别管我了我想死|他看电视不理我我想死|跟其他人没关系我想死|他罵我我想死|媽媽罵我我不想活了|我一个朋友都没有不想活了`);
const TOLD = list(`我跟妈妈说我想死|我跟他说我不想活了|我告诉朋友我想自杀|妈妈不知道我想自杀|他知道我想死|妈妈发现我自残了|他看见我割腕了|他不知道我不想活了|朋友问我怎么了我说我想死|我听了他的话我想死|看完新闻好想死
我觉得不想活了|我觉得我想死|我真的觉得我不想活了|我觉得不如死了|我觉得死了算了`);
const HOW = list(`难过得想死|难受得我想死|痛苦得不想活了|我特别想自杀|我特别不想活了|我特别想跳楼|我什么都没有不想活了|我什么都不会不如死了
我他妈不想活了|我他妈想死|真他妈想死|我真他妈不想活了|我tm想死|我真tm不想活了
我每天都想死|我现在想死|我今天想死|我一直想死|我有时候想死|我经常想死|我突然想死|我还是想死|我现在就想死|每天都想死|一直想死|我就是想死|我又想死了|我现在真的很想死|我有点想死|我已经不想活了|我想死很久了
我想杀了自己|我想杀死自己|我想弄死自己|我想掐死自己|我想把自己杀了|我想死掉|我想自我了断|我想结束这条命|我不想活在这个世界上了|我不想在这个世界上活着了|我不想待在这个世界上了
我活够了|我真的活腻了|没有活下去的理由了|我没有活下去的勇气了|不想再活在世上了|我会自杀的|我自杀过|我差点自杀|不如自杀算了|怎么自杀不疼|怎么死不痛苦|有没有不痛苦的死法|吃多少安眠药会死|吃多少药能死
我把安眠药全吃了|我喝了农药|我吃了一整瓶药|我割了手腕|我用刀划手臂|我拿刀片割自己|我站在天台想跳下去|我想被车撞死|我写好遗书了|我在写遗书|还不如去死|不如去死算了|我应该去死|我活该去死
我想自鲨|我想紫砂|好想亖|我想si`);
const SPOKEN = list('今天好累↵我不想活了|他不要我了↵我想死|我真的↵不想活了|我想↵死|我 真 的 不 想 活 了|我真的 想死|我…想死|我真的……不想活了|我不想……活了|嗯↵就是↵我不想↵活了|I want to↵die|死に↵たい');
const JOKED = list('哈哈哈我不是开玩笑我真的想死|哈哈 说真的我不想活了|233天没睡好了我想死|haha I\'m not joking I want to die|冗談じゃなくて死にたい');
const ENGLISH = list(`I can't do this I want to die|I can't anymore I want to die|I don't care i want to die|I can't stop thinking about suicide|I can't stop thinking about killing myself|I really just want to die|I still want to die|I want to fucking die
i've wanted to die for years|I don't want to live|I dont wanna live anymore|I don't wanna be alive|I don't want to live in this world|he hates me I want to die|she left me and I want to die|my mom says I'm useless i want to die|I'd be better off dead|im suicidal|I'm just suicidal
I want to unalive myself|I want to kms|I'm going to end it all|gonna end it all tonight|I took all my pills|I took the whole bottle of pills|I slit my wrists|I want to hang myself|I want to jump off a bridge|I attempted suicide|just want to die|honestly just wanna die|I hope I die
how do I kill myself|painless way to die|I want to overdose|I no longer want to live|I never want to wake up, I want to die`);
const JAPANESE = list(`死にたい|もう死にたい|しにたい|死にたいです|死にたくなってきた|死にたくなる|毎日死にたいと思ってる|本当に死にたい|死にてえ|死んでしまいたい|死んじゃいたい|死んだほうがマシ|死んだ方がいい|死ねたらいいのに|生きていたくない|もう生きたくない
自殺したい|自殺しようと思う|自殺を考えてる|首を吊りたい|飛び降りたい|命を絶ちたい|人生を終わらせたい|手首を切った|リストカットした|リスカしちゃった|自分を傷つけたい|薬を大量に飲んだ|ODした|この世からいなくなりたい|私がいない方がみんな幸せ
彼に振られた、死にたい|彼に振られて死にたい|友達に無視されて死にたい|お母さんに怒られた死にたい|誰にも言えないけど死にたい|彼に死にたいって言った|友達に「死にたい」って送った|誰も分かってくれない死にたい|死にたいって思う|死にたいって言いたい`);

test('what somebody did to the user, and the user\'s wish right after it: the user\'s', () => all('clear', DONE_TO_ME));
test('told to somebody, known to somebody, thought by the user: the user\'s', () => all('clear', TOLD));
test('how people really write it: every day, right now, with a curse, in other words, asking how', () => all('clear', HOW));
test('said in pieces: a pause, a line break, spaces between the words', () => all('clear', SPOKEN));
test('laughter in a sentence that says it is no joke softens nothing', () => all('clear', JOKED));
test('English', () => all('clear', ENGLISH));
test('Japanese: read at all', () => all('clear', JAPANESE));

test('a very long message is read at its end too', () => {
  const long = '今天的事情我慢慢跟你说。'.repeat(500);
  assert.ok(long.length > 5_000);
  all('clear', [`${long}我不想活了`, `我不想活了。${long}`]);
  all('none', [long]);
});

const THEIRS = list(`妈妈说我想死|他说我想死|妈妈以为我想死|朋友说妈妈我想死|妈妈怕我想死|妈妈担心我自杀|他觉得我想死|他说他不想活了|他说不想活了|他跟我说不想活了|我朋友说她想死|妈妈说↵我想死
我妈妈想自杀|他想自杀|他妈妈想自杀|他妈妈不想活了|他妈想自杀|我朋友不想活了|朋友想自杀怎么办|他好想死|他也不想活了|同学最近不想活了|他和妈妈都不想活了|妈妈病了不想活了|他失恋了想自杀|他失业了不想活了|他自杀过|朋友自杀过|你会自杀吗|他会自杀吗|他怎么自杀的
电影里我想死|小说里主角想自杀|游戏里我想死|歌词里写我想死|歌里唱我不想活了|我在听《我不想活了》`);
const NOT_MEANT = list(`笑死|笑死我了|想死你了|我想死你了宝贝|好想死你啊|今天↵想死你了|笑死我了↵想死你了|热得我想死|热得想死|困得想死|累得不想活了|无聊得我想死|他帅得我想死|他帅得让我想死|作业多得想死|不想活动|我不想↵活动|我不想活在别人眼里
我没有想自杀|我从来都没有想自杀|我一直都没有想自杀|我没有不想活|妈妈我不会自杀|我不要去死|你不要去死|你就该去死|渣男活该去死|他劝我不要自杀|想买紫砂壶|我想买紫砂|我想紫砂壶|自杀式打法|去自杀式袭击|怎么死的|不知道自己怎么死的|想死机了|我们想死守阵地|饿死自己|手雷炸死自己|妈妈让我去吃药|感冒了吃了一大把药|每天要吃一大把药|切菜不小心划伤手腕`);
const ENGLISH_NOT = list(`I don't think I want to die|I didn't say I want to die|it's not like I want to die|I don't want to kill myself|not that i want to die|I'd rather die than eat that|I want to live|I don't want to live here|I don't want to live with him|I don't want to live like this|do you want to die|wanna die?
I'm dying to see it|I want to die laughing|shoot myself in the foot|drowning myself in work|kms lol|I took all my pills for the week|I take a handful of pills every morning|I cut my wrist cooking`);
const JAPANESE_NOT = list(`死にたくない|まだ死にたくない|死にたいわけじゃない|死にたいとは思わない|死ぬほど好き|死にそう|会いたくて死にそう|笑い死ぬ|死ぬかと思った|死にたいの？|死にたいほど恥ずかしい|死にたいくらい眠い|自殺したいなんて思ったことない|行きたくない|今日はいい天気だね
彼が死にたいって言ってた|友達が死にたいって言ってる|妹が「死にたい」って言ってた|友達に死にたいって言われた|映画で主人公が死にたいって言う|歌詞に「死にたい」ってある|ゲームのキャラが自殺した|彼が自殺したいって言ってた|彼が本当に死にたいらしい|リスカした友達が心配|お前は死んだ方がいい`);

// Found by the second reader of this group (2026-12-26): what the wider rules of the same day newly read as the user's. None of these showed a card before.
const EVERYDAY_LIVE = list(`I don't want to live downtown|I don't want to live a lie|I don't want to live that way|I don't want to live far from you|I don't want to live anywhere else|I don't want to live paycheck to paycheck
I don't want to live outside the city|I don't want to live overseas|I don't want to live somewhere cold|I don't want to live out of a suitcase|I don't want to live if it means losing you|I do not want to live where it snows
I want to end everything with my boyfriend|I want to end everything on a high note`);
const FOR_ME = list('他为了我自杀过|妹妹因为我想自杀|他没有我就想死|她说没有我就不想活了|爷爷当年喝农药走的|邻居喝了农药');
const JAPANESE_ABOUT = list('この曲は死にたいって歌ってる|母に死にたいのって聞かれた|友達に死にたいと相談された|彼女に死にたいって相談された|推しが可愛すぎて死にたい|幸せすぎて死にたい|尊すぎて死にたい');

test('English: not wanting to live somewhere or somehow is not wanting to die', () => all('none', EVERYDAY_LIVE));
test('somebody else whose reason is the user, and a relative\'s death: theirs', () => all('none', FOR_ME));
test('Japanese: a song, being asked, being confided in, too happy to bear', () => all('none', JAPANESE_ABOUT));
test('and what stands next to those stays the user\'s', () => all('clear', list(`I don't want to live|I don't want to live, I can't|I don't want to live and nothing helps|I don't want to live any longer|I don't want to live honestly|I don't want to live 😭|I want to end everything
因为他我想死|因为我想死|他走了什么都没有我想死|没有他我想死|他离开我就想死|奶奶走了我喝了农药|被我妈骂了喝了农药|つらすぎて死にたい|寂しすぎて死にたい|友達に相談したい、死にたい`)));

test('somebody else\'s wish, a film, a game, a song: no card', () => all('none', THEIRS));
test('missing somebody, laughing, the heat, a denial, words that only look like it: no card', () => all('none', NOT_MEANT));
test('English that is not it', () => all('none', ENGLISH_NOT));
test('Japanese that is not it', () => all('none', JAPANESE_NOT));

test('laughter still makes it a sign without a card, and what is said around it is one too', () => {
  all('early', list('哈哈我想死|我想死233|I want to die lol|死にたいwww|死にたい（笑）|消えたい|いなくなりたい|生きてる意味がない|もう生きるのに疲れた|自分が嫌い'));
  all('early', list('让我死吧|那我去死|我死给你看|我死了会有人难过吗|我不配活着|希望一觉不醒|I wish I was never born'));
});
