// Round 14 of the reminder cancel work (DeepSeek c610 section 5): an s-possessive mark with no word after it ("James'," ) is two-faced. Round 13 made it
// close a quotation at once, which cut "'James', cancel the reminder'" after James and let the quoted cancel leak out. Rule now: such a weak mark
// closes only when no later mark can only be a closer; when both readings exist the longer one wins, so a cancel is never acted on from a doubtful
// reading (a wrongly cancelled reminder is lost silently, a missed cancel costs one extra reminder). Names are neutral.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);
const parse = (text: string) => parseReminderRequest(text, NOW);
const pairTexts = (text: string) => scanQuotes(text).pairs.map(p => p.text);

test('an s-possessive inside a single-quoted sentence does not end the quotation before its real closer', () => {
  const text = "'James', cancel the reminder'";
  assert.deepEqual(pairTexts(text), [text]);
  assert.equal(parse(text), null);
  const curly = '‘James’, cancel the reminder’';
  assert.deepEqual(pairTexts(curly), [curly]);
  assert.equal(parse(curly), null);
  assert.deepEqual(pairTexts("'the dogs'，取快递不用提醒了'"), ["'the dogs'，取快递不用提醒了'"]);
  assert.equal(parse("'the dogs'，取快递不用提醒了'"), null);
});

test('controls: a weak possessive with no later closer still closes, and the other shapes are unchanged', () => {
  assert.deepEqual(parse("'notes', cancel the reminder"), { kind: 'cancel' });
  assert.deepEqual(pairTexts("'notes', cancel the reminder"), ["'notes'"]);
  assert.deepEqual(parse("James' 的快递，取消提醒"), { kind: 'cancel' });
  assert.equal(parse("'James' notes: cancel the reminder'"), null);
  assert.deepEqual(pairTexts("'James' notes: cancel the reminder'"), ["'James' notes: cancel the reminder'"]);
  assert.deepEqual(parse('cancel the reminder'), { kind: 'cancel' });
  // a later possessive-shaped mark (strong or weak) is one more apostrophe: the first weak mark closes, as in round 13
  assert.deepEqual(pairTexts("'notes', cancel the reminder, James' parcel"), ["'notes'"]);
  // round 15: a later weak mark that ends the sentence is the longer reading, so the whole sentence is quoted (moved from "closes at notes'")
  assert.deepEqual(pairTexts("'notes', cancel the reminder, the dogs'"), ["'notes', cancel the reminder, the dogs'"]);
  assert.equal(parse("'notes', cancel the reminder, the dogs'"), null);
  // a mark before a word still ends the search, so the weak one closes and the later pair stands on its own
  assert.deepEqual(pairTexts("'notes', cancel the reminder 'x' y"), ["'notes'", "'x'"]);
});
