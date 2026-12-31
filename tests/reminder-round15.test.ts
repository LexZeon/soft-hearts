// Round 15 of the reminder cancel work (DeepSeek c611 section 9): a strong s-possessive ("James' notes") sets a candidate, and a final weak mark
// ("the dogs'" at the end) used to be skipped, so the quotation closed after James and the quoted cancel leaked out. Rule now: of the s-possessive
// marks, a weak one (no word after it) outranks an earlier strong one, because a mark with nothing after it can close a quotation and a mark with a
// word after it is most likely an apostrophe; where the two readings disagree on whether a cancel is quoted, the longer one wins (round 14).
// Names are neutral. Second part (user-side decision): the same rule for a weak mark first, then another weak mark ending the sentence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);
const parse = (text: string) => parseReminderRequest(text, NOW);
const pairTexts = (text: string) => scanQuotes(text).pairs.map(p => p.text);

test('a strong possessive early and a weak possessive at the end: one quotation, the cancel is not acted on', () => {
  for (const text of ["'notes' cancel the reminder, the dogs'", '‘notes’ cancel the reminder, the dogs’', "'James' notes: cancel the reminder for the dogs'", '‘James’ notes: cancel the reminder for the dogs’', "'James' notes: cancel the reminder for the dogs', thanks"]) {
    assert.deepEqual(pairTexts(text), [text.replace(/^(.*dogs['’]).*$/u, '$1')], text);
    assert.equal(parse(text), null, text);
  }
});

test('a weak mark first and another weak mark that ends the sentence: the longer reading, the cancel is quoted', () => {
  for (const text of ["'notes', cancel the reminder, the dogs'", '‘notes’, cancel the reminder, the dogs’', "'notes', cancel the reminder for the dogs', thanks"]) {
    assert.deepEqual(pairTexts(text), [text.replace(/^(.*dogs['’]).*$/u, '$1')], text);
    assert.equal(parse(text), null, text);
  }
  // A strong mark or one with Chinese glued on after the first weak mark is still only an apostrophe.
  assert.deepEqual(pairTexts("'notes', cancel the reminder, James' parcel"), ["'notes'"]);
  assert.deepEqual(pairTexts("'notes', 取消提醒，the dogs' 食物"), ["'notes'"]);
});

test('controls: earlier rounds keep their reading', () => {
  assert.deepEqual(pairTexts("'notes' cancel the reminder, the dogs' food"), ["'notes'"]);
  assert.notEqual(parse("'notes' cancel the reminder, the dogs' food"), null);
  assert.deepEqual(pairTexts("'James' notes: cancel the reminder'"), ["'James' notes: cancel the reminder'"]);
  assert.deepEqual(pairTexts("'notes', cancel the reminder"), ["'notes'"]);
  assert.notEqual(parse("'notes', cancel the reminder"), null);
  assert.notEqual(parse('cancel the reminder'), null);
});
