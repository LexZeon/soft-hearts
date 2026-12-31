// Round 10 of the reminder cancel work (Codex T-1746): sentences with a quote mark next to a cancel, as 16 pairs (Chinese, English), pinned
// as they behave now. Names are neutral; each row says what a user would see: a new reminder, a cancel, or nothing written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { looseQuoteSpans } from '../shared/behaviors/moments/reminder-intent';

const NOW = Date.UTC(2026, 0, 3, 12);
const kind = (text: string) => {
  const r = parseReminderRequest(text, NOW);
  return r === null ? 'null' : r.kind === 'set' ? `set:${r.what}` : r.kind;
};

const PAIRS: readonly (readonly [string, string, string, string])[] = [
  // [name, zh, en, expected for both]
  ['closer after the new reminder', '十分钟后提醒我关窗，取快递不用提醒了”', 'remind me in 10 minutes to close the window, cancel the reminder"', 'set:'],
  ['closer before the new reminder', '取快递不用提醒了”，十分钟后提醒我关窗', 'cancel the reminder", remind me in 10 minutes to close the window', 'set:'],
  ['negated trigger quoted as content', '十分钟后提醒我「不用提醒我」', 'remind me in 10 minutes to "don’t remind me"', 'null'],
  ['quoted negated trigger then new reminder', '「不用提醒我」，十分钟后提醒我关窗', '"don’t remind me", remind me in 10 minutes to close the window', 'set:'],
  ['only a reported quotation', '她说“十分钟后提醒我关窗”', 'She said "remind me in 10 minutes to close the window"', 'null'],
  ['trigger alone in quotes', '十分钟后“提醒我”关窗', '"remind me" in 10 minutes to close the window', 'null'],
  ['plain cancel', '取快递不用提醒了', 'cancel the reminder to pick up the parcel', 'cancel'],
  ['reported cancel', '她说“取快递不用提醒了”', 'She said "cancel the reminder to pick up the parcel"', 'null'],
  ['open quotation swallowing the rest', '“取快递不用提醒了，十分钟后提醒我关窗', '"cancel the reminder, remind me in 10 minutes to close the window', 'null'],
  // A reporting word before a whole quotation keeps the clause after it unwritten: we cannot tell whether that clause is still reported. Deliberate.
  ['reporting word then a quotation then a clause', '她说“提醒我取快递”，十分钟后提醒我关窗', 'She said "remind me to pick up the parcel", remind me in 10 minutes to close the window', 'null'],
  ['quotation without a reporting word', '“提醒我取快递”，十分钟后提醒我关窗', '"remind me to pick up the parcel", remind me in 10 minutes to close the window', 'set:'],
  ['closer swapped for the other kind', '取快递不用提醒了"，十分钟后提醒我关窗', 'cancel the reminder”, remind me in 10 minutes to close the window', 'set:'],
  ['no punctuation between the clauses', '十分钟后提醒我关窗取快递不用提醒了”', 'remind me in 10 minutes to close the window cancel the reminder"', 'null'],
];

test('Codex T-1746 pairs: Chinese and English give the same outcome', () => {
  for (const [name, zh, en, expected] of PAIRS) {
    for (const text of [zh, en]) {
      const got = kind(text);
      assert.ok(expected === 'set:' ? got.startsWith('set:') : got === expected, `${name}: ${text} -> ${got}`);
    }
  }
});

test('apostrophes in words never quote and never hide a cancel', () => {
  for (const text of ["'til tomorrow, don't remind me", "rock 'n' roll, don't remind me", 'rock ’n’ roll, don’t remind me', "café' notes, don't remind me", "cafe' notes, don't remind me"]) {
    assert.equal(kind(text), 'cancel', text);
  }
  assert.equal(kind("'tilde, don't remind me"), 'null'); // an unpaired opener: nothing acts
});

test('a straight mark touching the word before it and followed by a clause break closes; one before a word opens', () => {
  const closer = looseQuoteSpans('取快递不用提醒了"，十分钟后提醒我关窗');
  assert.deepEqual(closer.map(s => [s.start, s.end, s.lone === true]), [[0, 9, true]]);
  const opener = looseQuoteSpans('请把"取快递不用提醒了，十分钟后提醒我关窗');
  assert.deepEqual(opener.map(s => [s.start, s.lone === true]), [[2, false]]);
  assert.deepEqual(looseQuoteSpans('cancel the reminder", remind me').map(s => s.lone === true), [true]);
});
