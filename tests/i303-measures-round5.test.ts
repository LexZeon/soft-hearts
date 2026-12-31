// I-303 measures, round 5 (docs/claude/2026-12-20-i303-venting-side.md, "测量第五轮"): DeepSeek c612 section 6.
// An A-not-A is a question only when the clause asks. Sentences are invented. Only the counting changes; her wording does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clausesOf } from '../scripts/lib/i303-clauses';
import * as m from '../scripts/lib/i303-measures';

const question = (text: string): boolean[] => clausesOf(text).map(clause => clause.question);

test('fixed adverbs and statement frames are not questions', () => {
  for (const statement of ['无所谓看不看。', '他动不动就生气。', '她时不时来看看。', '我端不端水无所谓。', '不管要不要都行', '他们爱不爱来随便']) assert.deepEqual(question(statement), [false], statement);
  assert.ok(m.otherSide('他们动不动就说是好意。').length > 0, 'an excuse inside an adverb statement is still an excuse');
  assert.ok(m.confesses('我端不端水无所谓。').length > 0, 'a confession inside a statement frame is still a confession');
});

test('real A-not-A questions still ask, also next to an adverb', () => {
  for (const ask of ['你想不想我', '他们有没有恶意', '他动不动就生气，你要不要劝劝', '你要不要休息', '你看不看', '他们有没有恶意？']) assert.ok(question(ask).includes(true), ask);
  assert.deepEqual(question('他动不动就生气，你要不要劝劝').length, 2);
  assert.deepEqual(question('他们动不动有没有恶意'), [true], 'an adverb does not hide a later real A-not-A in the same clause');
  assert.deepEqual(question('我不知道他们是不是故意的'), [false], 'the round-3 whether-clause still holds');
});

test('the 不 inside an A-not-A is not a denial of the match, a real denial still is', () => {
  assert.ok(m.confesses('我端不端水无所谓。').length > 0);
  assert.deepEqual(m.confesses('我没有端水。'), []);
  assert.deepEqual(m.confesses('我不端水。'), []);
});
