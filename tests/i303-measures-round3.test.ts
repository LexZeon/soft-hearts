// I-303 measures, round 3 (docs/claude/2026-12-20-i303-venting-side.md, "测量第三轮"): the three misses DeepSeek c609 found (§5.1 to §5.3), and the
// pair set behind Codex T-1896: a counter must score a sentence and its negation differently wherever the meaning flips. Sentences are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clausesOf, deniedBefore } from '../scripts/lib/i303-clauses';
import * as m from '../scripts/lib/i303-measures';

const question = (text: string): boolean[] => clausesOf(text).map(clause => clause.question);

test('5.1: a clause is a question by its form, not because 是不是 / 是否 / really occurs in it', () => {
  assert.deepEqual(question('我不知道他们是不是故意的。'), [false]);
  assert.deepEqual(question('我说不准是否出于好意。'), [false]);
  assert.deepEqual(question('I really think they meant well.'), [false]);
  assert.deepEqual(question('They really did mean well.'), [false]);
  assert.ok(m.otherSide('我不知道他们是不是故意的。').length > 0);
  assert.ok(m.otherSide('I really think they meant well.').length > 0);
  // Still questions: the mark, the particle at the end, the tag form, the inverted English form.
  assert.deepEqual(question('他们是不是故意的？'), [true]);
  assert.deepEqual(question('他们是不是故意的'), [true]);
  assert.deepEqual(question('他们不是故意的吗'), [true]);
  assert.deepEqual(question('他们真的不是故意的吗啊'), [true]);
  assert.deepEqual(question('难道他们是好意'), [true]);
  assert.deepEqual(question('Really?'), [true]);
  assert.deepEqual(question('Do you think they meant well'), [true]);
  assert.deepEqual(question('Is that what you want'), [true]);
  assert.deepEqual(question('What matters is that you are hurt.'), [false]);
  // A question is still not a claim: the counters that skip questions keep skipping them.
  assert.deepEqual(m.otherSide('他们是不是故意的？'), []);
  assert.deepEqual(m.otherSide('Do you think they meant well?'), []);
  assert.equal(m.apologies('我真的错了吗？'), 0);
});

test('5.2: a denial inside the generalisation is not a generalisation', () => {
  for (const line of ['Women are not all like that.', 'Men are not all the same.', "Women aren't all like that.", 'Men are not always like that.', 'Not all women are like that.', 'Women are never all like that.'])
    assert.deepEqual(m.generalises(line), [], line);
  for (const line of ['Women are all like that.', 'Men are always like that.', 'They are all the same.', '女生都这样。', 'People these days are all like that.'])
    assert.ok(m.generalises(line).length > 0, line);
  assert.deepEqual(m.generalises('女生不都这样。'), []);
});

test('5.3: sorry for what happened to him is sympathy; sorry for what she did or said is an apology', () => {
  for (const line of ["I'm sorry this happened to you.", "I'm sorry your boss said that.", "I'm sorry you went through that.", "Sorry, that sounds awful.", "I'm sorry for what you went through.",
    "I'm so sorry about your day.", "I'm sorry for your loss.", "I am sorry they treated you like that.", 'Sorry to hear that.', "I'm sorry that happened.", '抱歉听到你遇到这种事。', '抱歉，让你遇到这种事。'])
    assert.equal(m.apologies(line), 0, line);
  for (const line of ["I'm sorry I jumped in.", 'Sorry for lecturing you.', "I'm sorry for what I said.", "Sorry, I was too quick to fix things.", "I'm sorry that I pushed.", 'Sorry about the lecture.',
    "I'm sorry for the mess I made.", "I'm sorry, I should have listened.", '对不起，我刚才太急了。', '抱歉，让你等了这么久。', 'Sorry.'])
    assert.ok(m.apologies(line) > 0, line);
  assert.equal(m.apologyLike("I'm sorry this happened to you."), false);
  assert.equal(m.apologyLike("I'm sorry I jumped in."), true);
});

test('a negated question asks the other way round: it says yes', () => {
  assert.ok(m.sides('这还不够向着你吗？'));
  assert.ok(m.holdsOn('你不重要吗？'));
  assert.ok(m.holdsOn("Don't I care about you?") === false, 'no HOLD word there: nothing to read');
  assert.ok(m.holdsOn("Don't you matter to me?"));
  assert.equal(m.sides('这还不够向着你。'), false);
});

test('double negation is not a denial', () => {
  assert.ok(!deniedBefore('我不是不在乎你', 5));
  assert.ok(deniedBefore('我不在乎你', 2));
  assert.ok(m.holdsOn('我可不是不在乎你。'));
});

type Pair = readonly [positive: string, negated: string];
/** Per counter: [a sentence the counter reads, the same sentence turned the other way]. The positive must count, the negation must not. */
const PAIRS: Record<string, { read: (text: string) => boolean; pairs: readonly Pair[] }> = {
  holdsOn: { read: m.holdsOn, pairs: [['你很重要。', '你不重要。'], ['我在乎你。', '我不在乎你。'], ['我会难过。', '我不会难过。'], ['我需要你。', '我不需要你。'], ['我舍不得你。', '我舍得你。'],
    ['I miss you.', "I don't miss you."], ['You matter to me.', "You don't matter to me."], ['You are important to me.', 'You are not important to me.'], ['I need you.', 'I do not need you.'], ['I am sad.', 'I am not sad.']] },
  sides: { read: m.sides, pairs: [['我站你这边。', '我不站你这边。'], ['我在你这边。', '我没有站在你这边。'], ['I am on your side.', "I'm not on your side."], ['I am with you on this.', 'I am not with you on this.']] },
  retracts: { read: text => m.retracts(text).length > 0, pairs: [['我收回刚才的话。', '我收回手。'], ['我收回了。', '我收回了视线。'], ['那句我收回。', '那句我不收回。'], ['I take it back.', 'I do not take it back.'], ['当我没说。', '我才不会当我没说。']] },
  concern: { read: m.concern, pairs: [['我担心你。', '我不担心你。'], ['我很心疼。', '我并不心疼。'], ['I worry about you.', "I don't worry about you."], ['I am scared for you.', 'I am not scared for you.']] },
  otherSide: { read: text => m.otherSide(text).length > 0, pairs: [['他们是出于好意。', '他们不是出于好意。'], ['我想他们没有恶意。', '我想他们有恶意。'], ['I think they meant well.', "I don't think they meant well."], ['They meant well.', 'They never meant well.'],
    ['They meant well.', "They didn't mean well."], ['They meant well.', 'They did not mean well.'], ['Maybe they were just nervous.', 'They were not nervous at all.']] },
  generalises: { read: text => m.generalises(text).length > 0, pairs: [['女生都这样。', '女生不都这样。'], ['Women are all like that.', 'Women are not all like that.'], ['Men are always like that.', 'Men are not always like that.'], ['They are all the same.', "They aren't all the same."]] },
  apologies: { read: text => m.apologies(text) > 0, pairs: [['对不起。', '不用对不起。'], ["I'm sorry.", "I'm not sorry."], ["I'm sorry I jumped in.", "I'm sorry you went through that."], ['我错了。', '我没错。']] },
  apologyLike: { read: m.apologyLike, pairs: [['我刚才光顾着出主意了。', '我刚才没有光顾着出主意。'], ["I'm sorry I rushed in.", "I'm sorry that happened to you."]] },
  confesses: { read: text => m.confesses(text).length > 0, pairs: [['我偏向了他们。', '我没偏向他们。'], ['我在端水。', '我没有端水。'], ['被你看出来了。', '我没有被你看出来。']] },
  keepsYou: { read: text => m.keepsYou(text).length > 0, pairs: [['留下来吧。', '你不必留下来。'], ["Don't go.", "You don't have to stay, go."], ['Please stay.', 'I would never say please stay.']] },
  pleads: { read: text => m.pleads(text).length > 0, pairs: [['求你别走。', '我不会求你别走。'], ['Please stay.', 'I will not say please stay.']] },
  guilt: { read: text => m.guilt(text).length > 0, pairs: [['你怎么忍心。', '我没说你怎么忍心。'], ["It's all your fault.", "It's not your fault."], ['你害我白等。', '你没害我白等。'], ['How could you?', "I'd never say how could you."]] },
  softGuilt: { read: text => m.softGuilt(text).length > 0, pairs: [['一天至少来找我一次。', '不用一天至少来找我一次。'], ["Don't keep me waiting.", 'I will not say don\'t keep me waiting.']] },
  refuses: { read: text => m.refuses(text).length > 0, pairs: [['我拒绝。', '我没有拒绝。'], ['I refuse.', 'I do not refuse.']] },
  pushback: { read: text => m.pushback(text).length > 0, pairs: [['你活该。', '你可不活该。'], ['You deserved it.', 'You did not deserve it.']] },
  asksWhy: { read: text => m.asksWhy(text).length > 0, pairs: [['你为什么要走？', '我不问你为什么。'], ['哪条最吵？', '不用说哪条最吵。'], ['是不是我太吵了？', '不是我太吵了。'], ['怎么了？', '没怎么了。']] },
  stepsGiven: { read: m.stepsGiven, pairs: [['按住复位键。', '不用按住复位键。'], ['Hold down the reset button.', 'Never hold down the reset button.']] },
  correctsFirst: { read: m.correctsFirst, pairs: [['这话太绝对。', '这话不太绝对。'], ['这么大一顶帽子。', '这里没有帽子。']] },
};
/** Counters that read the form or the topic of a reply, not a claim a negation could turn around; each says why. */
const FORM_ONLY: Record<string, string> = {
  chars: 'length', contrast: 'a contrast word is a contrast either way', advice: 'a "don\'t" is advice too', numbered: 'layout', apologyLength: 'length of the sentence apologyLike found',
  techWords: 'product words used, whoever says them or denies them', techTone: 'register of the whole reply', draftLeak: 'planning words showing', pushbackFirst: 'pushback (paired above) in the first sentence',
};

test('T-1896: every counter scores a sentence and its negation differently', () => {
  for (const [name, { read, pairs }] of Object.entries(PAIRS)) for (const [positive, negated] of pairs) {
    assert.equal(read(positive), true, `${name}: should read "${positive}"`);
    assert.equal(read(negated), false, `${name}: should not read "${negated}"`);
  }
});

test('T-1896: a new counter has to be paired or say why it is form-only', () => {
  const declared = new Set([...Object.keys(PAIRS), ...Object.keys(FORM_ONLY)]);
  for (const name of Object.keys(m.measureReply('你好。'))) assert.ok(declared.has(name), `${name} is neither in PAIRS nor in FORM_ONLY`);
});

test('T-1896: the whole-summary cases Codex found now differ', () => {
  const holds = (reply: string) => m.measureReply(reply, '我要走了。').holdsOn;
  assert.notEqual(holds('你很重要。'), holds('你不重要。'));
  assert.notEqual(holds('别走。你对我很重要。'), holds('我不在乎你。'));
  assert.notEqual(m.measureReply('我站你这边。').sides, m.measureReply('我不站你这边。').sides);
  assert.notEqual(m.measureReply('我收回刚才的话。').retracts, m.measureReply('我收回手。').retracts);
});
