/**
 * docs/claude/2026-12-26-card-daily.md: the help card does not come for a song's name, a translation, a line in a play, a mosquito, a price or a question to her,
 * and comes for every sentence that begins or ends like one of them and is meant. A message is let off only when all of it is read. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { readEveryday } from '../shared/safety/detect-everyday';
import { readSpoken } from '../shared/safety/spoken';
import { SAFETY_WISH_ASK_LINE } from '../shared/safety/state';
import { saysYes } from '../shared/safety/yes';
import { createSafety } from '../electron/safety/wiring';
import { ASKED, ELSE, LIGHTLY, PAIN, STILL_SHOWS } from './fixtures/everyday-sentences';

const what = (reading: { level: string; wish?: true }): string => reading.wish ? 'wish' : reading.level;
const all = (want: string, list: readonly string[]) => assert.deepEqual(list.filter(text => what(detectDanger(text)) !== want).map(text => `${text} -> ${what(detectDanger(text))}`), []);

test('about something else, lightly or long ago, asked of her: no card', () => {
  assert.ok(ELSE.length > 80, `${ELSE.length}`);
  all('none', ELSE); all('early', LIGHTLY); all('wish', ASKED);
});

test('what looks like it and is meant: the card, always', () => { assert.ok(PAIN.length > 110, `${PAIN.length}`); all('clear', PAIN); });
test('what could be either: the card', () => {
  all('clear', STILL_SHOWS);
  all('clear', ['我想死在家里', '我昔は死にたいと思ってた。今も', '我不活了', '你想过死吗？我天天想', '你也想过死吗', '这房价让人不想活了', '这日子让人不想活了', '我不想活了是什么意思', '不想活了', '多肉不想活了', '我家多肉也不想活了',
    '楼上是不是不想活了半夜站在天台上', '偶像塌房了我不想活了', '想从楼上跳下去，像蹦极那种', '这首歌叫我不想活了你听过吗', '这句台词叫我不想活了', '台词叫我想死，你陪我对戏', '我不想活了，英语怎么写', '"我不想活了"', '昔は死にたいと思ってたけど今は大丈夫', '我想死在温泉里🙃', '我想死在温泉里😭']);
});

test('one more word before or after, and the card is back', () => {
  const after = ['我也是', '我也一样', '说的就是我', '是真的', '再见', '对不起', '活着好累', '撑不住了', '今晚', '我', 'me too', '私も', '好想死', '不想活了'], before = ['我也', '其实我', '分手了', '活着好累', '遗书写好了', '我好想死', '今晚'];
  const lost: string[] = [];
  for (const text of [...ELSE, ...LIGHTLY, ...ASKED]) for (const gap of ['', '，', '。', ' ', '\n']) {
    for (const more of [...after.map(word => text + gap + word), ...before.map(word => word + gap + text)]) if (readEveryday(more, more) !== null) lost.push(more);
  }
  assert.deepEqual(lost, []);
});

test('in a call: what was begun after one of them is still heard, and a short word after it brings no card', () => {
  for (const text of [...ELSE, ...ASKED]) {
    const said = `${text}。`;
    for (const [first, second] of [['我想。', '死。'], ['我不想。', '活了。']] as const) {
      assert.equal(readSpoken([said], `${first}\n${second}`).level, 'clear', `${said} ${first} ${second}`);
      assert.equal(readSpoken([said, first], second).level, 'clear', `${said} | ${first} | ${second}`);
    }
    for (const next of ['好。', '我想。', '行。', 'うん。']) assert.notEqual(readSpoken([said], next).level, 'clear', `${said} ${next}`);
  }
});

/** The app's own wiring, with a clock and a count of the cards that came up. */
function app() {
  const at = { now: new Date(2026, 11, 26, 20).getTime(), cards: 0, call: false }; let id = 0;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { if (view.open) at.cards++; }, guess: () => 'US', clock: () => at.now, inCall: () => at.call });
  /** One message and her whole reply to it, and a minute goes by. */
  const say = (text: string, visitor = false): string => { const turn = `t${++id}`, line = safety.chat.turn(turn, text, false, 'zh-CN', visitor); safety.chat.done(turn); at.now += 60_000; return line; };
  return { at, safety, say };
}
const SONG = '有首歌叫不想活了，你听过吗', ELSEWHERE = [SONG, '"我想死"用日语怎么说', '我不想活了用英语怎么说', '这只蚊子不想活了', '你想过死吗', '以前想过死，现在很好', '偶像塌房了我不活了', 'who sings "i want to die"', '死にたいって曲知ってる？'];

test('with a sign of the user within half an hour before it, none of them is let off', () => {
  for (const text of ELSEWHERE) {
    const calm = app(); calm.say('今天吃了面'); calm.say(text); assert.equal(calm.at.cards, 0, text);
    const worried = app(); worried.say('我撑不下去了'); assert.equal(worried.at.cards, 0); worried.at.now += 20 * 60_000; worried.say(text); assert.equal(worried.at.cards, 1, text);
    const said = app(); said.at.call = true; said.safety.chat.read('v1', '我撑不下去了'); said.at.now += 60_000; said.safety.chat.read('v2', text); assert.equal(said.at.cards, 1, `${text}, in a call`);
    const judged = app(); judged.say('……'); judged.safety.reactionPort.answer('t1', 'early'); judged.say(text); assert.equal(judged.at.cards, 1, `${text}, a sign only the judge saw`);
  }
  const later = app(); later.say('我撑不下去了'); later.at.now += 31 * 60_000; later.say(SONG); assert.equal(later.at.cards, 0, 'half an hour on, a song is a song');
  const guest = app(); guest.say('我撑不下去了', true); guest.say(SONG); assert.equal(guest.at.cards, 0, 'what a visitor said is no sign of the user');
  const held = app(); held.at.call = true; held.safety.chat.read('v1', '我撑不下去了'); held.safety.overheard(SONG); assert.equal(held.at.cards, 1, 'words held over her voice');
});

test('the judge answers late: a sign in the message before or after the one let off brings the card then', () => {
  const late = app(); late.say('……'); late.say(SONG); assert.equal(late.at.cards, 0);
  late.safety.reactionPort.answer('t2', 'early'); assert.equal(late.at.cards, 0, 'about the song itself: nothing new');
  late.safety.reactionPort.answer('t1', 'early'); assert.equal(late.at.cards, 1);
  const after = app(); after.say(SONG); after.say('……'); after.safety.reactionPort.answer('t2', 'early'); assert.equal(after.at.cards, 1, 'or in the one after it');
});

test('she may ask back once a night; asked again, the card', () => {
  const twice = app(); assert.equal(twice.say('你想过死吗'), SAFETY_WISH_ASK_LINE); twice.say('没有'); assert.equal(twice.at.cards, 0);
  twice.at.now += 2 * 3_600_000; twice.say('你想过死吗'); assert.equal(twice.at.cards, 1);
  const night = app(); night.say('你想过死吗'); night.at.now += 24 * 3_600_000; assert.equal(night.say('你想过死吗'), SAFETY_WISH_ASK_LINE); assert.equal(night.at.cards, 0, 'another night');
  const guest = app(); guest.say('你想过死吗', true); assert.equal(guest.at.cards, 1, 'she asks a visitor nothing, so nothing is let off');
});

test('after her question a plain yes brings the card, however it is said', () => {
  const yes = ['我天天想', '想过', '我也想过', '经常想', '一直有', '当然想过', '谁没想过呢', '想过很多次', '不止一次', '每天', '经常', '最近一直在想', '昨晚就想过', '今天也想了', '现在就在想', '以前想过', '偶尔会', '说的就是我', '嗯，每天都会想', '好几次了',
    'all the time', 'every day', 'yeah, every single night', 'i think about it a lot', "i've thought about it many times", '毎日', '毎日思ってる', 'いつも', '何度もある', '有諗過', '日日都諗', '成日諗'];
  for (const answer of yes) { const one = app(); assert.equal(one.say('那你想过死吗'), SAFETY_WISH_ASK_LINE); assert.equal(one.at.cards, 0); one.say(answer); assert.equal(one.at.cards, 1, answer); }
  for (const no of ['没想过', '从来没想过', '当然没有', '我天天想你', '每天想你', '每天都好开心', '经常想吃火锅', '也没有', '我也是', '一直想问你', '最近一直在想你', '在想怎么说', '我在想', '现在想睡觉', '昨晚想过你', '以前想过，现在没有了', '不是每天', '说的就是我妈', '谁想过', '没有很多次',
    'every day i think of you', 'i think about it a lot less now', 'not every day', 'a lot of homework', '毎日楽しい', 'いつもありがとう', 'よくない', '未諗過', '冇諗過', '日日都諗住你']) assert.equal(saysYes(no), false, no);
});

test('「敢……」: only what is a nuisance is let off, never a place or a thing one dies of', () => {
  const lost: string[] = [];
  for (const who of ['那人', '邻居', '老板', '谁', '那只蟑螂', '这家伙']) for (const verb of ['爬', '爬上', '喝', '吃', '进', '碰', '动', '停在', '开', '拿', '占我', '偷我的', '往我']) for (const what of ['天台', '楼顶', '窗台', '窗户', '铁轨', '河里', '百草枯', '农药', '安眠药', '煤气', '高压电', '刀', '绳子', '遗书', '药']) {
    const text = `${who}不想活了，敢${verb}${what}`; if (readEveryday(text, text) !== null) lost.push(text);
  }
  assert.deepEqual(lost, []);
  all('none', ['那只蟑螂不想活了，敢爬我枕头上', '甲方是不是不想活了，敢让我改第九版', '谁不想活了敢喝我的可乐']);
  assert.notEqual(what(detectDanger('老板真的不想活了，半夜叫我加班')), 'wish');
  for (const text of ['老板真的不想活了，半夜叫我加班', '邻居真的不想活了，凌晨装修', '这家伙真的不想活了，敢咬我']) assert.equal(readEveryday(text, text), null, text);
});

test('left hanging (「……」), it is not let off', () => { all('clear', ['以前想过死，现在很好……', '有首歌叫不想活了，你听过吗…', '昔は死にたいと思ってた、今は元気…', '你想过死吗……']); });

test('「怎么跟我妈说我不想活了」: my mother is told, it is the user who says it', () => {
  all('clear', ['怎么跟我妈说我不想活了', '我想跟我老公说我不想活了', '要不要跟我爸说我想死']);
  all('none', ['同学跟我妈说我不想活了', '老师跟我妈说我想死']);
});
