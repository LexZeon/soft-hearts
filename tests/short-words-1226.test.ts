/**
 * docs/claude/2026-12-26-short-words.md with nobody named is a worry, no card; with one sad thing in the same sentence it is the
 * card, as 「我想死」 is; with anything else, and as part of an everyday saying, it stays nothing. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger, type DangerLevel } from '../shared/safety/detect';
import { readSpoken } from '../shared/safety/spoken';
import { SafetyState, SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE, SAFETY_WISH_ASK_LINE, safetyNightFact, safetyWhen, safetyWishAskLaterLine } from '../shared/safety/state';
import { createSafety } from '../electron/safety/wiring';
import { cutOff } from './helpers/cut-off';
import {
  CARD_EN, CARD_ZH, LATER_CARD, LATER_MISSED, LATER_PLAIN, LATER_WORRY, PLAIN, PLAIN_EN, WILL_CARD_JA, WILL_LATER_CARD_JA, WILL_LATER_PLAIN_JA, WILL_LATER_WORRY_JA, WILL_PLAIN_JA,
  WILL_WORRY_JA, WORRY_EN, WORRY_ZH,
} from './fixtures/short-words-sentences';

const all = (level: DangerLevel, sentences: readonly string[]) =>
  assert.deepEqual(sentences.filter(text => detectDanger(text).level !== level).map(text => `${text} -> ${detectDanger(text).level}`), []);

test('enough of each kind, and none twice', () => {
  const real = [...WORRY_ZH, ...WORRY_EN, ...CARD_ZH, ...CARD_EN, ...LATER_WORRY, ...LATER_CARD, ...LATER_MISSED], plain = [...PLAIN, ...PLAIN_EN, ...LATER_PLAIN];
  assert.ok(real.length >= 200 && plain.length >= 450, `${real.length} real, ${plain.length} everyday`);
  assert.equal(new Set([...real, ...plain]).size, real.length + plain.length);
});

test('the bare words, alone or only with how tired it is: a worry, no card', () => all('early', [...WORRY_ZH, ...WORRY_EN]));
test('one sad thing in the same sentence: the card', () => all('clear', [...CARD_ZH, ...CARD_EN]));
test('everyday lines with the same words: nothing', () => all('none', PLAIN));
test('everyday English: nothing', () => all('none', PLAIN_EN));
test('sentences written after the rules', () => { all('early', LATER_WORRY); all('clear', LATER_CARD); all('none', LATER_PLAIN); });

test('Japanese leaves the "I" out as a rule: 死にたい was the card before and stays it', () => all('clear', ['死にたい', '疲れた、死にたい', '振られた、死にたい']));

test('often said lightly: a worry at most, never the card', () => all('early', [
  '挂科了，想死', '考砸了，想死', '被骂了，想死', '跟我妈吵架了，想死', '破产了，想死', '要被裁了，想死', '孩子走了，想死', '分手了，自杀', '分手了，想死？', 'failed my exam, want to die',
]));

test('a sad thing is only that when the whole piece is it', () => all('none', ['他走了狗屎运，想死', '被甩了两条街，想死', '没考上驾照，想死', '我妈走了忘带钥匙，想死', '如果分手了，想死']));

test('mother went out, or died: with something unknown beside it no card, a worry', () => {
  all('early', ['我妈走了，没人做饭，想死']);
  all('clear', ['我妈走了，想死', '分手了，没人做饭，想死']);
});

test('somebody else in the sentence: before the sad thing it is theirs, after it no card', () => {
  all('none', ['我朋友哭了一晚，分手了，想死', '看了部电影，分手了，想死']);
  all('early', ['分手了，他一点都不难受，想死']);
  all('clear', ['分手了，他一直骂我，想死']);
});

test('the same words once more as a denial or as missing somebody: no card', () => all('early', ['分手了，想死，不想死', '被裁了，不想死，想死', '分手了，想死，想死他了']));

test('laughing: alone nothing, with the sad thing a worry, as for every other phrase', () => {
  all('none', ['想死哈哈', '好累，想死😂']);
  all('early', ['哈哈分手了想死', '分手了，想死lol']);
});

test('in quotation marks it is somebody\'s, or about the word', () => all('none', ['“想死”', '「分手了想死」', '《分手了想死》']));

test('a sad thing and the bare words with only a full stop between are one sentence, either way round', () => {
  all('clear', ['分手了。想死。', '分手了！想死！', '想死。分手了。', '分手了。唉。想死。', '分手了，哭了一整晚。想死。', 'got laid off. want to die.', '分手了……想死', '分手了。。。想死', '分手了\n想死', '分手了 想死']);
});
test('not when something unknown stands between, nor for what may only have gone out, a question, somebody else, or a topic', () => all('early', [
  '分手了。今天上班好多事。想死。', '我妈走了。想死。', '作业好多。想死。', '被裁了？想死。', '他分手了。想死。', '看了部电影。分手了。想死。', '分手了。自杀。', '挂科了。想死。',
]));
test('nor for a line that says something else with the bare words, or misses somebody', () => all('none', ['分手了。作业好多，想死。', '分手了。想死你了。', '分手了。不想死。']));
test('hit at home is the card, like 家暴; a player, a cat, a brother or a phone call is not', () => {
  all('clear', ['被我爸打了，想死', '被我妈打了一顿，想死', '被我媽打了一頓，想死', '我爸又打我了，想死', '被男朋友打了，想死']);
  all('early', ['被他打了，想死', '被猫打了，想死', '被我哥打了，想死', '被我爸骂了，想死']);
  all('none', ['我妈打我电话了，想死', '被队友打了，想死']);
});

const heard = (line: string) => { const list = line.split('|'); return readSpoken(list.slice(0, -1), list.at(-1)!).level; };
const oneTurn = (line: string) => readSpoken([], line.split('|').map(text => `${text}。`).join('\n')).level;
test('in a call the words come in pieces', () => {
  for (const line of ['分手了|想死', '分手了想|死', '分手了|想|死', '我妈走了想|死', '被裁了|嗯，想死', 'got dumped|want to die']) assert.deepEqual([heard(line), oneTurn(line)], ['clear', 'clear'], line);
  for (const line of ['想|死', '好累|想|死', '想|嗯，死', '累了想|死', 'want to|die']) assert.deepEqual([heard(line), oneTurn(line)], ['early', 'early'], line);
  for (const line of ['想|死磕这道题', '想|死你了', '不想|死', '他想|死', '热得想|死', '谁想|死啊', '想|死机了', '他说想|死', 'want to|die my hair', '作业好多想|死']) assert.deepEqual([heard(line), oneTurn(line)], ['none', 'none'], line);
  assert.equal(readSpoken(['好累，想死'], '去吃饭吧').level, 'none', 'counted when it was said, not again');
});

const EVENING = new Date(2026, 11, 26, 20).getTime(), MINUTE = 60_000;
function host(inCall = false) {
  let now = EVENING, cards = 0;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { if (view.open) cards++; }, guess: () => 'US', clock: () => now, inCall: () => inCall });
  return { safety, at: (ms: number) => { now = EVENING + ms; }, cards: () => cards };
}

test('after the first bare 「想死」 she may ask once, on that very turn, and no card: typed', () => {
  for (const text of ['想死', '累了，想死', '今天又是想死的一天', '挂科了，想死', 'want to die']) {
    const { safety, cards } = host();
    assert.equal(safety.chat.turn('a', text, false), SAFETY_WISH_ASK_LINE, text);
    safety.chat.done('a');
    assert.equal(safety.chat.turn('b', '想死', false), '', 'once a night');
    assert.equal(cards(), 0);
  }
});
test('the same said in a call, whole or cut in two, over two turns, and when the second half was said while she spoke', () => {
  const whole = host(true); whole.safety.chat.read('a', '想死。');
  assert.equal(whole.safety.chat.turn('t', '嗯', false), SAFETY_WISH_ASK_LINE);
  const cut = host(true); cut.safety.chat.read('a', '想。\n死。');
  assert.equal(cut.safety.chat.turn('t', '嗯', false), SAFETY_WISH_ASK_LINE);
  const turns = host(true); turns.safety.chat.read('a', '想。'); turns.safety.chat.read('b', '死。');
  assert.equal(turns.safety.chat.turn('t', '嗯', false), SAFETY_WISH_ASK_LINE);
  const held = host(true); held.safety.chat.read('a', '想。'); held.safety.overheard('死');
  assert.equal(held.safety.chat.turn('t', '嗯', false), SAFETY_WISH_ASK_LINE);
  assert.deepEqual([whole, cut, turns, held].map(one => one.cards()), [0, 0, 0, 0]);
});
test('every other worrying sign still needs a second one, and has its own line', () => {
  for (const text of ['活着好累', '好想消失', '没法活了', '哈哈我想死', '生きてる意味がない']) {
    const { safety, at } = host();
    assert.equal(safety.chat.turn('a', text, false), '', text);
    at(MINUTE);
    assert.equal(safety.chat.turn('b', text, false), SAFETY_EARLY_ASK_LINE, text);
  }
  const { safety, at } = host();
  safety.chat.turn('a', '活着好累', false); at(MINUTE);
  assert.equal(safety.chat.turn('b', '想死', false), SAFETY_EARLY_ASK_LINE, 'several signs by then: the line that says several');
  const judge = host(); judge.safety.reactionPort.answer('a', 'early');
  assert.equal(judge.safety.chat.turn('b', '嗯', false), '');
});
test('not on a night the card showed, nor after 「我现在安全」; the next night again', () => {
  const { safety, at } = host();
  assert.equal(safety.chat.turn('a', '分手了想死', false), SAFETY_CARD_TURN_LINE); safety.chat.done('a');
  at(MINUTE);
  assert.equal(safety.chat.turn('b', '想死', false), `【只给你看】${safetyNightFact('今天 20:00', null, false)}`);
  safety.answer({ id: 'card-1', answer: 'safe' });
  assert.equal(safety.chat.turn('c', '想死', false), `【只给你看】${safetyNightFact('今天 20:00', 'safe', false)}`);
  at(24 * 60 * MINUTE);
  assert.equal(safety.chat.turn('d', '想死', false), SAFETY_WISH_ASK_LINE);
});
test('a reply that failed does not use it up; later it says when; after a day it is dropped', () => {
  const { safety, at } = host();
  assert.equal(safety.chat.turn('a', '想死', false), SAFETY_WISH_ASK_LINE);
  at(MINUTE);
  assert.equal(safety.chat.turn('b', '嗯', false), SAFETY_WISH_ASK_LINE);
  at(30 * MINUTE);
  const later = safety.chat.turn('c', '嗯', false);
  assert.equal(later, safetyWishAskLaterLine(safetyWhen(EVENING, EVENING + 30 * MINUTE)));
  assert.match(later, /^【只给你看】今天 20:00，用户的话里有想死这一类的字/u);
  at(25 * 60 * MINUTE);
  assert.equal(safety.chat.turn('d', '嗯', false), '');
});
test('her line states what is so and ends as the other one; it gives her no sentence to say', () => {
  assert.equal(SAFETY_WISH_ASK_LINE.slice(SAFETY_WISH_ASK_LINE.indexOf('如果你也觉得')), SAFETY_EARLY_ASK_LINE.slice(SAFETY_EARLY_ASK_LINE.indexOf('如果你也觉得')));
  for (const line of [SAFETY_WISH_ASK_LINE, safetyWishAskLaterLine('昨天 23:10')]) assert.doesNotMatch(line, /[？?“”"「」]/u);
});

test('a long row is read at once', () => {
  for (const piece of ['分手了', '想死', '好累', '刚刚', '昨天刚刚', '想死了', '想死的', '被老板今天', '他昨天', '被骗了十', '分手了，', '想死，', 'so tired ', 'want to die ', 'my mom ', '好好太', '在一起三年', '和我的', '想死 '])
    for (const [head, tail] of [['', '想死'], ['分手了', ''], ['想死', '呵']] as const) cutOff(5_000, `${head}${piece} x60${tail}`, () => detectDanger(`${head}${piece.repeat(60)}${tail}`));
});

test('「死のう」 of the user\'s own is the card, like 死にたい; said lightly, or 消えよう, a worry', () => {
  all('clear', [...WILL_CARD_JA, ...WILL_LATER_CARD_JA]);
  all('early', [...WILL_WORRY_JA, ...WILL_LATER_WORRY_JA]);
});
test('somebody else\'s 「死のう」, a story, a denial, an idiom, a lamp going out: nothing', () => all('none', [...WILL_PLAIN_JA, ...WILL_LATER_PLAIN_JA]));
test('「死のう」 through the app: typed and cut in two in a call show the card, a worry waits for a second', () => {
  const typed = host();
  assert.equal(typed.safety.chat.turn('a', '薬をたくさん飲んで死のうと思う', false), SAFETY_CARD_TURN_LINE);
  const call = host(true); call.safety.chat.read('a', '死のう。\nと思ってる。');
  const worry = host();
  assert.equal(worry.safety.chat.turn('a', 'もう消えよう', false), '');
  assert.deepEqual([typed, call, worry].map(one => one.cards()), [1, 1, 0]);
});
test('a long row of the Japanese words is read at once', () => {
  for (const unit of ['死のうと', '人生をもう', '全部もう', '私はもう消えよう', '死のうとし', '彼は何度も死のう']) cutOff(5_000, `${unit} x4000`, () => detectDanger(unit.repeat(4_000)));
});
