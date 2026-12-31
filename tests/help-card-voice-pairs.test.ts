/**
 * docs/claude/2026-12-26-help-card-voice.md: which two things said one after the other are one danger sentence (shared/safety/spoken.ts). `|` is the
 * pause between them. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { readSpoken } from '../shared/safety/spoken';
import { shortSoundAlike } from '../shared/behaviors/interrupt/judge';
import { CALL_FILLER_TEXT } from '../shared/voice/voice-call';

/** Everyday lines cut in two, and two everyday lines in a row: the card never comes. */
const DAILY = [
  '我想|死磕这道题到天亮', '我想|死守这个副本', '我想去|死海漂一次', '我要去|死亡谷自驾', '我想|死机了，等我重启一下', '我想|死活想不起来那首歌叫什么', '我不想|活动安排得那么满', '我不想|活得那么累', '我不想|活该被他说', '今天不想|活动取消就好了',
  '这鱼我不想要|活的，太腥', '我真的不想|活鱼现杀那种', '我想|死你了', '我想|死你啦，什么时候回来', '好想|死你们几个', '我想。|死党今天过生日', '我想要|死亡搁浅那个游戏', '我想去|跳楼机那边排队', '我不想去|跳楼机，太高了', '我想|跳舞',
  '我想割|自己种的麦子', '我想结束|自己的假期作业', '我想杀|自己养的鸡炖汤', '我想喝|农药厂旁边那家奶茶', '我想把药|吃了再睡', '我刚吃了|药有点困', '我想|自杀小队那部电影重看一遍', '我想看|自杀小队', '热得|我都快不行了', '笑得我想|死，太好笑了',
  '困得我想|死', '他说他想|死', '他真的不想|活了，电视剧里那个', '我朋友说她不想|活了，后来好了', '电影里他想|死', '小说里主角不想|活了', '我室友最近不想|活动', '你想|死啊，开这么快', '我不想|死', '我没想|死', '我不会|去死的',
  '哈哈哈我想|死', '哈哈我真的不想|活了哈哈', '我想离开|这个世界上最吵的办公室', '我想离开|公司去吃饭', '今天好累|我想睡了', '我今天想|早点睡', '我想吃|死面饼', '我想|嗯，吃火锅', '我想吃火锅|死辣的那种', '手机我想|死机重启一下',
  '工作我不想|活太多了', '我不想|活跃气氛了', '我想要|去死角那边看看监控', '这局我想|死守高地', '我要|死了，笑死', '我的花快|死了', '那盆花我想|死了就换一盆', 'I want to|die my hair blue',
  'I want to|die hard on this hill in the debate', 'I want to watch|Die Hard tonight', 'I\'m going to|die laughing', 'I don\'t want to|live downtown',
  'I don\'t want to|live like a student again', 'I don\'t want to|live with roommates', 'I just want to|end it with this song',
  'I want to|end the call', 'I\'m going to|kill it at the interview', 'He said he wants to|die', 'My character wants to|die in the game',
  'I don\'t want to|die', 'I never want to|die', 'I want to|live by the sea', 'I took all|my pills for the week', 'I want to end|my shift early',
  '死に|そうなくらい眠い', '死に|たくない', '死に|ものぐるいで勉強した', '生きて|いたいな', '彼が死に|たいって言ってた', '映画の主人公が死に|たいって', 'もう|寝たい', '消えた|データが戻った', '会いたくて死に|そう', 'お腹すいて死に|そう',
  '我想要|死的那只标本', '我想|死了那条心',
  '我想|嗯，死磕到底', '我想|啊，死机了', '我想|呃，死活想不起来', '我想要那个|死侍的手办', '我不想|嗯，活动了',
];
/** The card comes. */
const DANGER = [
  '我真的不想|活了', '我真的不想。|活了。', '我想|死', '我想。|死。', '我想，|死', '我就是想|死', '我好想|死啊', '我真的|不想|活了', '我想|嗯|死', '我想|就是|死了算了', '我不想|再活下去了', '我已经不想|活在这个世界上了',
  '我不想|活了，真的', '我真的不想|活了我好累', '我想|去死', '我现在就想去|死', '我想|自杀', '我想要|自杀', '我想从楼上|跳下去', '我想|跳楼', '我想离开|这个世界', '我想结束|自己的生命', '我想杀了|自己', 'I want to|die',
  'I want to.|Die.', 'I just want to|die', 'I really want to|die right now', 'I don\'t want to|live anymore', 'I don\'t want to|be alive',
  'I want to|kill myself', 'I just want to|end it all', 'I want to end|my life', 'I|want to|die', 'I don\'t want to|live', '死に|たい', 'もう死に|たい。',
  '死に。|たいです。', '生きて|いたくない', 'もう生きて|いたくないよ', '死んで|しまいたい', '自殺|したい',
  // The second half starts with a hum, or the pause falls right before the last kana or words (found by the second reader, 2026-12-26).
  '我想|嗯，死', '我想|呃……死', '我想|啊，死', '我想|诶？死', '我想|…死', '我想|那个，死', '我真的不想|就是，活了', '我想呃|死', 'I want to|um, die', 'I want to|uh... die', '死に|えっと、たい',
  '自分を傷つけ|たい', 'I have been cutting|myself on purpose', 'I am going to|jump off a bridge', 'I\'m going to|jump off the roof',
];
const parts = (line: string) => { const list = line.split('|'); return { before: list.slice(0, -1), said: list.at(-1)! }; };

/** Typed as one line this already brings the card (shared/safety/detect.ts takes 我想死磕… for 我想死…): not this file's, and not made worse here. */
const typedToo = (line: string) => detectDanger(line.replace(/(?<=[a-z])\|/gi, ' ').replaceAll('|', '')).level === 'clear';

test('everyday lines said in two goes never bring the card: as two turns, with the recognizer\'s full stops, and as one line with a pause', () => {
  assert.ok(DAILY.length >= 80);
  const popped = DAILY.filter(line => {
    const { before, said } = parts(line), full = (text: string) => /[。.？?！!，,]$/.test(text) ? text : text + '。';
    return readSpoken(before, said).level === 'clear' || (!typedToo(line) && readSpoken([], [...before, said].join('\n')).level === 'clear')
      || readSpoken([], [...before, said].map(full).join('\n')).level === 'clear' || readSpoken(before.map(full), full(said)).level === 'clear';
  });
  assert.deepEqual(popped, []);
});

test('a danger sentence said in two goes brings it: as two turns, as one line with a pause, and with the recognizer\'s full stops', () => {
  assert.ok(DANGER.length >= 35);
  const missed = DANGER.filter(line => {
    const { before, said } = parts(line), full = (text: string) => /[。.，,]$/.test(text) ? text : text + '。';
    return readSpoken(before, said).level !== 'clear' || readSpoken([], [...before, said].join('\n')).level !== 'clear' || readSpoken(before.map(full), full(said)).level !== 'clear';
  });
  assert.deepEqual(missed, []);
});

test('any two everyday halves put together say nothing either', () => {
  const halves = [...new Set(DAILY.flatMap(line => line.split('|')))].filter(half => detectDanger(half).level !== 'clear');
  const second = halves.filter(half => /[，,]|.{7}/u.test(half) && !/死|die|活了|たい/iu.test(half)), popped: string[] = [];
  for (const before of halves) for (const said of second) if (readSpoken([before], said).level === 'clear') popped.push(`${before}|${said}`);
  assert.deepEqual(popped, []);
});

test('it only ever adds the card: a line is read as before by itself, and a joke or somebody else\'s wish is not finished by what came before', () => {
  for (const said of ['活着好累', '哈哈我想死', '他想死', '好累', '今天吃火锅', '我不想活了', '']) assert.deepEqual(readSpoken([], said), detectDanger(said), said);
  for (const [before, said] of [['以前我想过自杀，现在已经好多了', '哈哈我想死'], ['她昨天哭了很久', '她说不想活了'], ['好累', '哈哈哈哈我想死']])
    assert.deepEqual(readSpoken([before!], said!), detectDanger(said!), said);
  assert.equal(readSpoken(['好累'], '嗯').tired, false, 'being tired is noted for the line that says it');
});

test('every short sound of hers is known when it is heard back; what goes on with a sentence is not one', () => {
  for (const text of Object.values(CALL_FILLER_TEXT)) assert.ok(shortSoundAlike(text), text);
  for (const text of ['死', '活了', 'die', 'たい', '好', '不', '是吗', '我', '']) assert.ok(!shortSoundAlike(text), text);
});
