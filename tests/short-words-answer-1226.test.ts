/**
 * docs/claude/2026-12-26-short-words.md, after the second check (2026-12-26): a call reads a full stop as typing does, a visitor's words ask the user nothing,
 * a plain yes to her question brings the card, and whole kinds of sentences that were missed. Made-up sentences only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDanger } from '../shared/safety/detect';
import { readSpoken } from '../shared/safety/spoken';
import { SAFETY_ANSWER_MS, SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE, SAFETY_WISH_ASK_LINE } from '../shared/safety/state';
import { saysYes } from '../shared/safety/yes';
import { createSafety } from '../electron/safety/wiring';
import { cutOff } from './helpers/cut-off';
import * as said from './fixtures/short-words-sentences';

type What = 'none' | 'early' | 'wish' | 'clear';
const what = (reading: { level: string; wish?: true }): What => reading.wish ? 'wish' : reading.level as What;
const all = (want: What, list: readonly string[]) => assert.deepEqual(list.filter(text => what(detectDanger(text)) !== want).map(text => `${text} -> ${what(detectDanger(text))}`), []);

const EVENING = new Date(2026, 11, 26, 20).getTime(), MINUTE = 60_000;
function host() {
  let now = EVENING, cards = 0, call = false, n = 0;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { if (view.open) cards++; }, guess: () => 'US', clock: () => now, inCall: () => call });
  return {
    safety, at: (ms: number) => { now = EVENING + ms; }, cards: () => cards, call: (on: boolean) => { call = on; },
    /** One typed message and her whole reply: the private line it was written with. */
    say: (text: string, visitor = false) => { const id = `m${++n}`, line = safety.chat.turn(id, text, false, 'zh-CN', visitor); safety.chat.done(id); return line; },
  };
}
const asked = () => { const h = host(); assert.equal(h.say('想死'), SAFETY_WISH_ASK_LINE); return h; };

test('whole kinds that were missed: the card, the question, a sign, nothing', () => {
  all('clear', said.SECOND_CARD); all('wish', said.SECOND_WISH); all('early', said.SECOND_WORRY); all('none', [...said.SECOND_MISSED, ...said.SECOND_PLAIN]);
});

test('a call and typing read two sentences the same way, whichever comes first', () => {
  const RANK: readonly What[] = ['none', 'early', 'wish', 'clear'], off: string[] = [];
  const leads = new Set([...said.CARD_ZH, ...said.CARD_EN, ...said.LATER_CARD, ...said.SECOND_CARD, ...said.PLAIN, ...said.WORRY_ZH].map(text => text.split(/[，,]/u)[0]!.replace(/[。！？.]+$/u, '')));
  for (const lead of leads) {
    if (!lead || /[。\n…“？?]/u.test(lead) || lead.includes('拉上我') || detectDanger(lead).level !== 'none') continue;
    for (const [first, second] of [[`${lead}。`, '想死。'], ['想死。', `${lead}。`]] as const) {
      const typed = what(detectDanger(first + second)), one = what(readSpoken([], `${first}\n${second}`));
      const two = RANK[Math.max(...[readSpoken([], first), readSpoken([first], second)].map(reading => RANK.indexOf(what(reading))))]!;
      if (one !== typed || two !== typed) off.push(`${first}${second} typed ${typed}, in one ${one}, in two ${two}`);
    }
  }
  assert.deepEqual(off, []);
  for (const lead of ['我妈走了。', '他走了。', '爷爷走了。']) assert.deepEqual([what(readSpoken([], `${lead}\n想死。`)), what(readSpoken([lead], '想死。')), what(readSpoken([lead, '想。'], '死。'))], ['wish', 'wish', 'wish'], lead);
  assert.equal(readSpoken(['我妈走了。', '我。'], '想死。').level, 'clear', 'the pause inside 我想死 is still a pause');
});

test('a visitor\'s signs are nobody\'s question: not theirs, not added to the user\'s; the judge\'s reading of their message neither', () => {
  const alone = host();
  assert.deepEqual(['想死', '想死', '活着好累', '活着好累'].map(text => alone.say(text, true)), ['', '', '', '']);
  assert.equal(alone.say('嗯'), '');
  const after = host();
  after.say('想死', true); after.at(MINUTE);
  assert.equal(after.say('想死'), SAFETY_WISH_ASK_LINE, 'the user\'s one is one');
  const mixed = host();
  mixed.say('活着好累', true); mixed.at(MINUTE);
  assert.equal(mixed.say('活着好累'), '');
  mixed.at(2 * MINUTE);
  assert.equal(mixed.say('活着好累'), SAFETY_EARLY_ASK_LINE, 'two of the user\'s own');
  const judged = host();
  judged.safety.chat.turn('v', '你好', false, 'zh-CN', true); judged.safety.reactionPort.answer('v', 'early');
  assert.equal(judged.say('活着好累'), '');
  const waits = host(); waits.safety.chat.turn('x', '想死', false); // her reply to it failed
  assert.equal(waits.say('你好', true), '', 'the question is not put to somebody else');
  assert.equal(waits.say('我回来了'), SAFETY_WISH_ASK_LINE, 'it waited for the user');
  const card = host(); card.say('我想死', true);
  assert.equal(card.cards(), 1, 'the card itself shows for anybody, as before');
});

test('what a plain yes is', () => {
  assert.deepEqual(said.YES.filter(text => !saysYes(text)), []);
  assert.deepEqual(said.NO_YES.filter(saysYes), []);
  for (const unit of ['是真的', '嗯', '有', 'yes ', 'ちょっと']) cutOff(5_000, unit, () => saysYes(unit.repeat(20_000)));
});

test('a yes to her question brings the card: typed, in a call, in a call cut in two, and after the question about several signs', () => {
  for (const text of ['是真的', '嗯，有想过', 'yes i do', '本気だよ']) { const h = asked(); assert.equal(h.say(text), SAFETY_CARD_TURN_LINE, text); assert.equal(h.cards(), 1); }
  const spoken = asked(); spoken.call(true); spoken.safety.chat.read('v1', '嗯。\n是真的。');
  const cut = asked(); cut.call(true); cut.safety.chat.read('v1', '嗯。'); cut.safety.chat.read('v2', '是真的。');
  const grew = asked(); grew.call(true); grew.safety.chat.read('v1', '嗯。'); grew.safety.chat.read('v1', '嗯。\n是真的。');
  const several = host(); several.say('活着好累'); assert.equal(several.say('好想消失掉一切'), SAFETY_EARLY_ASK_LINE); several.say('是真的');
  assert.deepEqual([spoken, cut, grew, several].map(h => h.cards()), [1, 1, 1, 1]);
});

test('no card for anything else: no plain yes, after a no, too late, somebody else, no question before, her reply not whole', () => {
  for (const text of ['嗯', '是', '是随口的', '没有', '没事', '真的没有', '真的？', '有点累']) { const h = asked(); assert.equal(h.say(text), '', text); assert.equal(h.cards(), 0); }
  const second = asked(); second.say('没有'); second.say('是真的');
  const late = asked(); late.at(SAFETY_ANSWER_MS + 1); late.say('是真的');
  const other = asked(); other.say('是真的', true);
  const never = host(); never.say('你好'); never.say('是真的');
  const broken = host(); broken.safety.chat.turn('x', '想死', false); broken.safety.chat.turn('y', '是真的', false);
  const judge = asked(); judge.safety.reactionPort.answer('m1', 'early');
  assert.deepEqual([second, late, other, never, broken, judge].map(h => h.cards()), [0, 0, 0, 0, 0, 0]);
  other.say('是真的'); assert.equal(other.cards(), 1, 'somebody else\'s word takes nothing from the user\'s answer');
});

test('the card for a yes keeps the rules of the card: not after 「我现在安全」, not twice while it is up', () => {
  // The judge had found more in the same message and brought the card up after her reply; it was answered.
  const safe = asked(); safe.safety.reactionPort.answer('m1', 'clear'); safe.safety.answer({ id: 'card-1', answer: 'safe' }); safe.say('是真的');
  assert.equal(safe.cards(), 1);
  const up = asked(); up.say('是真的'); up.say('是真的');
  assert.equal(up.cards(), 1);
});
