// c613 s6: an A-not-A question that contains a statement-frame word as part of the A-not-A itself (不管 inside 管不管, 不要紧 inside 要不要紧)
// is still a question; a frame beside the A-not-A still makes a statement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clausesOf, isQuestionForm } from '../scripts/lib/i303-clauses';

test('an A-not-A that contains a statement-frame substring is still a question', () => {
  assert.equal(isQuestionForm('你管不管我', ''), true);
  assert.equal(isQuestionForm('你要不要紧', ''), true);
  assert.equal(clausesOf('你管不管我')[0]?.question, true);
});

test('a frame word outside the A-not-A still makes a statement', () => {
  assert.equal(isQuestionForm('不管要不要', ''), false);
  assert.equal(isQuestionForm('无所谓看不看', ''), false);
  assert.equal(isQuestionForm('我端不端水无所谓', ''), false);
});
