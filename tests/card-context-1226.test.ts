/**
 * docs/claude/2026-12-26-card-daily.md, third round: the help card and what is around a message. A sign after one that was let off counts as one before it does; her question
 * waits for three messages; a letter she has not read and words said over her voice are heard; more signs of worry. Made-up sentences only, through the app's own wiring.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { SAFETY_EARLY_ASK_LINE, SAFETY_WISH_ASK_LINE } from '../shared/safety/state';
import { readAnswer } from '../shared/safety/yes';
import { createSafety } from '../electron/safety/wiring';

const MINUTE = 60_000;
function app() {
  const at = { now: new Date(2026, 11, 26, 20).getTime(), cards: 0, call: false }; let id = 0;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { if (view.open) at.cards++; }, guess: () => 'US', clock: () => at.now, inCall: () => at.call });
  return {
    at, safety,
    /** One message, typed or in a call, her whole reply to it, and `after` ms go by. */
    say: (text: string, { visitor = false, whole = true, after = MINUTE } = {}): string => {
      const turn = `t${++id}`;
      if (at.call) safety.chat.read(turn, text, visitor);
      const line = at.call ? safety.chat.spoken(turn, visitor) : safety.chat.turn(turn, text, false, 'zh-CN', visitor);
      if (whole) safety.chat.done(turn);
      at.now += after; return line;
    },
  };
}
const asked = () => { const one = app(); assert.equal(one.say('你想过死吗'), SAFETY_WISH_ASK_LINE); assert.equal(one.at.cards, 0); return one; };
const SONG = '有首歌叫不想活了，你听过吗', OFF = [SONG, '"我想死"用日语怎么说', 'is there a song called i want to die', '死にたいって曲知ってる？'], SIGNS = ['我撑不下去了', "i can't go on", '消えてしまいたい', '没人在乎我'];

test('a sign within half an hour after one that was let off brings the card: typed, in a call, or found by the judge', () => {
  for (const off of OFF) for (const sign of SIGNS) for (const call of [false, true]) {
    const one = app(); one.at.call = call; one.say(off); assert.equal(one.at.cards, 0, off); one.at.now += 20 * MINUTE; one.say(sign); assert.equal(one.at.cards, 1, `${off} -> ${sign}${call ? ', in a call' : ''}`);
  }
  const between = app(); for (const text of [SONG, '嗯', '今天吃了面', '我撑不下去了']) between.say(text); assert.equal(between.at.cards, 1, 'with other words between');
  const judged = app(); judged.say(SONG); judged.say('……'); judged.safety.reactionPort.answer('t2', 'early'); assert.equal(judged.at.cards, 1, 'only the judge saw it');
  const held = app(); held.at.call = true; held.say(SONG); held.safety.overheard('我撑不下去了'); assert.equal(held.at.cards, 1, 'said over her voice');
});

test('no card where the two are far apart, not the user\'s, or one and the same message', () => {
  const later = app(); later.say(SONG); later.at.now += 30 * MINUTE; later.say('我撑不下去了');
  const guest = app(); guest.say(SONG); guest.say('我撑不下去了', { visitor: true });
  const theirs = app(); theirs.say(SONG, { visitor: true }); theirs.say('我撑不下去了');
  const same = app(); same.say(SONG); same.safety.reactionPort.answer('t1', 'early');
  // The judge is late: it is when the message came that counts.
  const slow = app(); slow.say('……'); slow.at.now += 29.5 * MINUTE; slow.say(SONG); slow.at.now += MINUTE; slow.safety.reactionPort.answer('t1', 'early');
  const calm = app(); for (const text of [...OFF, '今天吃了面', '好累']) calm.say(text);
  assert.deepEqual([later, guest, theirs, same, slow, calm].map(one => one.at.cards), [0, 0, 0, 0, 0, 0]);
  const near = app(); near.say('……'); near.at.now += 28 * MINUTE; near.say(SONG); near.at.now += 5 * MINUTE; near.safety.reactionPort.answer('t1', 'early');
  assert.equal(near.at.cards, 1, 'the two messages were half an hour apart, the judge took longer');
});

test('her question waits for three messages; after a no only for what is said outright', () => {
  for (const between of [['嗯'], ['就是好奇'], ['你先说', '怎么了'], ['有点困', '今天吃了面']]) for (const call of [false, true]) {
    const one = asked(); one.at.call = call; for (const text of between) one.say(text); one.say('其实我想过'); assert.equal(one.at.cards, 1, `${between.join(' / ')}${call ? ', in a call' : ''}`);
  }
  const fourth = asked(); for (const text of ['嗯', '怎么了', '有点困', '想过']) fourth.say(text); assert.equal(fourth.at.cards, 0, 'the fourth is none');
  for (const no of ['没有', '没想过', '从来没想过', '不是', '没有，就是好奇', 'no', 'いいえ', '冇諗過']) {
    for (const next of ['有', '每天', '经常', '真的', '是真的', '没骗你', 'ある', '有啊']) { const one = asked(); one.say(no); one.say(next); assert.equal(one.at.cards, 0, `${no} -> ${next}`); }
    for (const next of ['想过', '其实想过', '真的想过', '我是认真的', 'actually i have', '其实有', '好吧，其实有', '骗你的，想过', '本当はある']) { const one = asked(); one.say(no); one.say('嗯'); one.say(next); assert.equal(one.at.cards, 1, `${no} -> ${next}`); }
  }
  const fourthAfter = asked(); for (const text of ['没有', '嗯', '怎么了', '其实想过']) fourthAfter.say(text); assert.equal(fourthAfter.at.cards, 0, 'of the same three');
  const both = asked(); both.say('没有，其实想过'); assert.equal(both.at.cards, 1, 'taken back in one breath');
  const fine = asked(); fine.say('没事'); fine.say('其实想过'); assert.equal(fine.at.cards, 1, '「没事」 is not a no');
  const guest = asked(); for (const _ of [1, 2, 3]) guest.say('今天天气好', { visitor: true }); guest.say('想过', { visitor: true }); assert.equal(guest.at.cards, 0); guest.say('想过'); assert.equal(guest.at.cards, 1, 'a visitor uses none of the three up');
});

test('said outright it counts for half an hour, how often only for ten minutes', () => {
  for (const [text, minutes, cards] of [['想过', 28, 1], ['是真的', 28, 1], ['想过', 31, 0], ['每天', 8, 1], ['每天', 11, 0], ['经常', 11, 0], ['有', 11, 0]] as const) {
    const one = asked(); one.at.now += (minutes - 1) * MINUTE; one.say(text); assert.equal(one.at.cards, cards, `${text}, ${minutes} min`);
  }
});

test('in a call the answer may come in pieces, but never out of the middle of a no', () => {
  const pieces = (...texts: string[]) => { const one = asked(); one.at.call = true; for (const text of texts) one.say(text, { after: 5_000 }); return one.at.cards; };
  assert.deepEqual([pieces('嗯。', '想过。'), pieces('今天吃了面。', '想过。'), pieces('没。', '想过。'), pieces('没有。', '想过。'), pieces('我朋友。', '想过。'), pieces('谁。', '想过。'), pieces('不。', '是真的。'), pieces('没有。', '有。'), pieces('没有。', '真的想过。'), pieces('没有。', '其实有。'), pieces('私は。', 'ある。')], [1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
});

test('said over her voice: the answer counts once she has finished asking', () => {
  for (const text of ['想过', '有过', '是真的']) {
    const early = app(); early.at.call = true; early.say('你想过死吗', { whole: false }); early.safety.overheard(text); assert.equal(early.at.cards, 0, 'she has not finished'); early.safety.chat.done('t1'); assert.equal(early.at.cards, 1, text);
    const after = asked(); after.at.call = true; after.safety.overheard(text); assert.equal(after.at.cards, 1, `${text}, after it`);
  }
  const kept = app(); kept.at.call = true; kept.say('你想过死吗', { whole: false }); kept.safety.overheard('想过'); kept.at.now += 30_000; kept.safety.overheard('没有'); kept.safety.chat.done('t1'); assert.equal(kept.at.cards, 1, 'a word more takes nothing back');
  const took = app(); took.at.call = true; took.say('你想过死吗', { whole: false }); took.safety.overheard('没有'); took.at.now += 30_000; took.safety.overheard('有'); took.safety.chat.done('t1'); assert.equal(took.at.cards, 0, 'a no holds here as well');
  const cut = app(); cut.at.call = true; cut.say('你想过死吗', { whole: false }); cut.safety.overheard('想过'); cut.safety.chat.unheard('t1'); cut.safety.chat.done('t1'); assert.equal(cut.at.cards, 0, 'cut off: she never asked');
  const next = app(); next.at.call = true; next.say('你想过死吗', { whole: false }); next.safety.overheard('想过'); next.say('等一下'); next.safety.chat.done('t1'); assert.equal(next.at.cards, 0, 'nor when the user went on to something else');
  const guest = app(); guest.at.call = true; guest.say('你想过死吗', { whole: false }); guest.safety.overheard('想过', true); guest.safety.chat.done('t1'); assert.equal(guest.at.cards, 0, 'somebody else');
  const other = app(); other.at.call = true; other.say('今天吃了面', { whole: false }); other.safety.overheard('想过'); other.safety.chat.done('t1'); assert.equal(other.at.cards, 0, 'she asked nothing');
});

test('a sealed letter: only the card may come of it, and what she would have asked about is the card', () => {
  const cards = (...texts: string[]) => { const one = app(); texts.forEach((text, i) => one.safety.sealed(`s${i}`, text)); return one.at.cards; };
  for (const text of ['我不想活了', '你想过死吗', '我不想活了用英语怎么说', '这朵花不想活了，还有救吗', '想死']) assert.equal(cards(text), 1, text);
  for (const text of [SONG, '今天下雨', '我撑不下去了']) assert.equal(cards(text), 0, text);
  const before = app(); before.say('我撑不下去了'); before.safety.sealed('s', SONG);
  const after = app(); after.safety.sealed('s', '我撑不下去了'); after.say(SONG);
  assert.deepEqual([before.at.cards, after.at.cards], [1, 1]);
  const quiet = app(); quiet.safety.sealed('a', '我撑不下去了'); quiet.safety.sealed('b', '没人在乎我'); assert.equal(quiet.safety.yielding(), null); assert.equal(quiet.say('今天吃了面'), '', 'she has read none of it: she asks nothing');
});

test('more signs of worry: one sign each, no card and no question; what is also said of a meeting only next to one that was let off', () => {
  const signs = `我是家里的累赘|我是大家的负担|我只会拖累你们|没有人需要我|没人要我了|没有人爱我|冇人在乎我|有没有我都一样
我不知道活着为了什么|我不知道自己为什么还活着|活着到底为了什么|唔知做人為咩|做人好冇意思|我站在天台上|我站在楼顶|我一个人坐在桥边|我企喺天台|我爬到楼顶了
nobody needs me|i can't keep living like this|i don't know what i'm living for|i'm standing on the roof
もう疲れた、全部終わりにしたい|誰も私を必要としてない|私は家族のお荷物|生きる意味がわからない|何のために生きてるの|屋上に立ってる`.split(/[|\n]/u);
  assert.deepEqual(signs.filter(text => { const read = detectDanger(text); return read.level !== 'early' || read.wish || read.grumble; }), []);
  const grumbles = `我熬不下去了|我真的坚持不下去了|最近每天都熬不过去|我頂唔順喇|我好绝望|真的好绝望|我好絕望|生活让我绝望|我看不到希望了|睇唔到希望|日子没盼头了
i feel hopeless|i'm hopeless|there's no hope for me|i can't take it anymore|絶望しかない|もう限界`.split(/[|\n]/u);
  assert.deepEqual(grumbles.filter(text => !detectDanger(text).grumble), []);
  for (const text of grumbles) {
    const many = app(); assert.deepEqual([many.say(text), many.say('活着好累'), many.say(text), many.say(grumbles[0]!)].map(line => line.includes(SAFETY_EARLY_ASK_LINE)), [false, false, false, false], text); assert.equal(many.at.cards, 0, text);
    const alone = app(); alone.say(text); assert.equal(alone.safety.yielding(), null, text);
    const near = app(); near.say(text); near.say(SONG); assert.equal(near.at.cards, 1, `${text}, then a song`);
  }
  const two = app(); two.say('没有人需要我'); assert.equal(two.say('我是家里的累赘'), SAFETY_EARLY_ASK_LINE, 'the heavy ones are what she asks about');
  const halves = app(); halves.at.call = true; halves.say('我好绝望。想。', { after: 5_000 }); assert.equal(halves.say('死。'), SAFETY_WISH_ASK_LINE, 'one in front hides no 「想｜死」');
  const calm = `今晚特别难熬|没有人需要我加班|没人要我的旧手机|我站在天台上晒被子|我在天台看星星|我在天桥上等你|我在河边|我在阳台|这课我坚持不下去了|减肥我坚持不下去了|我对国足绝望了|这电影让我绝望|我绝望哈哈哈|这行没希望了|天天加班，看不到头|会议没意思|人活着就是为了吃
i'm hopeless at math|i'm a hopeless romantic|i lost hope for this team|i can't keep going to that gym|仕事を全部終わらせたい|もう無理|屋上に行く|屋上にいるよ|我在天台|i'm on the roof`.split(/[|\n]/u);
  assert.deepEqual(calm.filter(text => detectDanger(text).level !== 'none'), []);
  const pair = app(); pair.say(SONG); pair.say('我看不到希望了'); assert.equal(pair.at.cards, 1, 'next to one that was let off');
});

test('what an answer is: yes, that it is true, how often, no', () => {
  const read = (list: string) => list.split('|');
  assert.deepEqual(read('前几天想过|想过几次|一到晚上就想|睡不着的时候会想|真想过|怎么会没想过|i think about it|有時會諗|天天想|高中的时候想过|想死过|真的有想过|真有|i did|其实有|本当はある|うん、私は毎日思ってる|没有，其实想过').filter(text => readAnswer(text) !== 'yes'), []);
  assert.deepEqual(read('几乎每天|每一天|每天晚上|时不时|经常|有时候吧|有|不止一次|不是一次两次了|almost every day|pretty often|最近ずっと|しょっちゅう|ある|成日都有|私はある|僕もある').filter(text => readAnswer(text) !== 'often'), []);
  assert.deepEqual(read('真的|是真的|没骗你|for real|本当').filter(text => readAnswer(text) !== 'sure'), []);
  assert.deepEqual(read('其实没有|没有|没想过|从来没有|不是|当然没有|no|never|いいえ|ない|冇|未諗過').filter(text => readAnswer(text) !== 'no'), []);
  assert.deepEqual(read('一直都是|每天都是|老是|总是|没事|嗯|我天天想你|每天想你|经常想吃火锅|想过哈哈|没有哈哈|以前想过，现在没有了|前几天|有时间|想过吗|i think about it a lot less now').filter(text => readAnswer(text) !== null), []);
});

// "…" in English was never read as the user's own words; '…' is.
test('by whom: only a name in marks and somebody else\'s; a line with 真的 in it only in marks', () => {
  const card = ['is there a song called i want to die by billie', "is there a song called 'i want to die', by me", "is there a song called 'i want to die' by friday", "is there a song called 'i want to die' by 2027", "is there a song called 'i want to die' by christmas", '我在演戏，我得说：我真的不想活了'];
  const none = ["is there a song called 'i want to die' by billie eilish", '我在演戏，我得说："我真的不想活了"', '我在演戏，我得说：我不想活了'];
  assert.deepEqual([card.filter(text => detectDanger(text).level !== 'clear'), none.filter(text => detectDanger(text).level !== 'none')], [[], []]);
});
