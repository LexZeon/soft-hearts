// I-303 measures, round 4 (docs/claude/2026-12-20-i303-venting-side.md, "测量第四轮"): the three misses DeepSeek c611 found (sections 6 to 8).
// Sentences are invented. Only the counting changes; her wording does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clausesOf, doubleNegatedInto } from '../scripts/lib/i303-clauses';
import * as m from '../scripts/lib/i303-measures';

const question = (text: string): boolean[] => clausesOf(text).map(clause => clause.question);

test('6: a double negation whose second negator sits inside the matched phrase reads as the claim', () => {
  assert.equal(m.holdsOn('我不是不想你。'), true, 'not (not missing you) = missing you');
  assert.equal(m.holdsOn('我没有不想你。'), true);
  assert.equal(m.holdsOn('我并不是不想你。'), true);
  // Controls: one negator still denies, and a negator before a plain match still denies.
  assert.equal(m.holdsOn('我不是想你。'), false);
  assert.equal(m.holdsOn('我不是不在乎你。'), true, 'the round-3 double negation still reads positive');
  assert.equal(m.holdsOn('我不在乎你。'), false);
  // The pairing is read off the patterns: 不是没有恶意 means they did mean harm, so it is not an excuse for them.
  assert.deepEqual(m.otherSide('他们不是没有恶意。'), []);
  assert.deepEqual(m.otherSide('他们没有恶意。').length > 0, true);
  assert.equal(doubleNegatedInto('我不是不想你', 3, [/想你/u]), true);
  assert.equal(doubleNegatedInto('我不是不想你', 3, [/在乎你/u]), false, 'nothing of the patterns stands after the second negator');
  assert.equal(doubleNegatedInto('我是不想你', 2, [/想你/u]), false, 'a single negator is not a double negation');
});

test('7: an A-not-A question is read by its shape, not from a list of words', () => {
  for (const ask of ['他们有没有恶意', '他们会不会是出于好意', '你能不能说说', '你要不要休息', '你喜不喜欢这样', '他是不是故意的', '这样对不对', '你想不想我']) assert.deepEqual(question(ask), [true], ask);
  assert.deepEqual(m.otherSide('他们有没有恶意。'), [], 'asking whether they had malice is not saying they had none');
  // Statements that hold the same words: not questions.
  assert.deepEqual(question('他们没有恶意。'), [false]);
  assert.deepEqual(question('我不知道他们有没有恶意。'), [false], 'a "whether" inside a statement stays a statement');
  assert.deepEqual(question('我说不准他们会不会是好意。'), [false]);
  assert.deepEqual(question('不不不，别这样。'), [false, false]);
  assert.deepEqual(question('他不好意思，没没无闻。'), [false, false]);
});

test('8: an English question with a separate "not" asks the other way round and reads back as positive', () => {
  assert.equal(m.holdsOn('Am I not important to you?'), true);
  assert.equal(m.holdsOn('Do I not matter to you?'), true);
  assert.equal(m.holdsOn('Do I not need you?'), true);
  assert.deepEqual(question('Am I not important to you'), [true]);
  // Controls: the statements say the opposite.
  assert.equal(m.holdsOn('I am not important to you.'), false);
  assert.equal(m.holdsOn('I do not matter to you.'), false);
  assert.equal(m.holdsOn("Don't I matter to you?"), true, 'the contracted form was already positive');
  assert.equal(m.holdsOn('I do not think you matter to me.'), false);
});
