// Round 13 of the reminder cancel work (DeepSeek c609 section 2): three inputs where the quote scanner gave a mark the wrong role. An s-possessive
// before Chinese text became "unsure" and blanked a real cancel; one before Chinese or at the end closed a quotation at the wrong mark; and
// nested quotations of one family leaked their outer tail. Names are neutral.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);
const parse = (text: string) => parseReminderRequest(text, NOW);
const shape = (text: string) => {
  const r = parse(text);
  return r === null ? 'null' : r.kind === 'set' ? `set:${r.what}` : r.kind === 'cancel' ? (r.also ? `cancel+set:${r.also.what}` : 'cancel') : r.kind;
};
const pairTexts = (text: string) => scanQuotes(text).pairs.map(p => p.text);

// 2.1: a word ending in s, then the apostrophe, then Chinese, a space or a break, is a possessive; only the word before and the text after together say so.
test('an s-possessive before Chinese text is an apostrophe and keeps both halves of the message', () => {
  assert.equal(shape("取快递不用提醒了，James' parcel arrived，十分钟后提醒我关窗"), 'cancel+set:关窗');
  assert.equal(shape("取快递不用提醒了，the dogs' food，十分钟后提醒我关窗"), 'cancel+set:关窗');
  for (const text of [
    "取快递不用提醒了，James'的快递到了，十分钟后提醒我关窗",
    "取快递不用提醒了，James' 的，十分钟后提醒我关窗",
    "不用提醒我了，James’的，十分钟后提醒我关窗",
    "取快递不用提醒了，the dogs' 食物，十分钟后提醒我关窗",
    "取快递不用提醒了，students’ 的书，十分钟后提醒我关窗",
    "取快递不用提醒了，the Joneses'的车，十分钟后提醒我关窗",
  ]) assert.equal(shape(text), 'cancel+set:关窗', text);
  assert.deepEqual(scanQuotes("James'的快递到了").stray, []);
});

// The controls: a word that does not end in s is not a possessive, so an apostrophe after it may still close a quotation (rounds 10 and 11).
test('a word not ending in s before an apostrophe stays unsure beside a new reminder', () => {
  assert.equal(shape("取快递不用提醒了，reminder'的，十分钟后提醒我关窗"), 'set:关窗');
  assert.equal(shape("取快递不用提醒了，OK’，十分钟后提醒我关窗"), 'set:关窗');
  assert.equal(scanQuotes("reminder'的").stray.length, 1);
});

// 2.2: the quotation closes at the first mark that can only close it, else at the first possessive shape, whatever follows the later ones.
test('an s-possessive before Chinese text or the end does not close the quote at the wrong mark', () => {
  assert.deepEqual(parse("'notes' cancel the reminder, the dogs' food"), { kind: 'cancel' });
  assert.deepEqual(parse("'notes' OK，取快递不用提醒了，James' parcel arrived"), { kind: 'cancel' });
  for (const text of [
    "'notes' OK，取快递不用提醒了，James'的快递到了",
    "‘notes’ OK，取快递不用提醒了，James’的快递到了",
    "'notes' OK，取快递不用提醒了，the dogs' 食物",
  ]) {
    assert.deepEqual(parse(text), { kind: 'cancel' }, text);
    assert.equal(pairTexts(text).length, 1, text);
  }
  // Round 15 moved the two inputs that end in a bare "the dogs'" (a strong mark, then a weak one at the end) to tests/reminder-round15.test.ts: the readings
  // disagree on whether the cancel is quoted, so it stays quoted.
  // Nothing but possessives after the opener: the first one still closes it, as before.
  assert.deepEqual(pairTexts("'James' notes"), ["'James'"]);
});

// 2.3: marks of one family nest by depth, so the outer quotation runs to its own closer.
test('nested quotations of the same family keep the whole outer quotation quoted', () => {
  assert.equal(shape('“他说「取快递不用提醒了」，十分钟后提醒我关窗”'), 'null');
  for (const text of [
    '“他发来“取快递不用提醒了”，十分钟后提醒我关窗”',
    '“他发来“你好”，十分钟后提醒我关窗”',
    '「他发来「取快递不用提醒了」，十分钟后提醒我关窗」',
    '『他发来『取快递不用提醒了』，十分钟后提醒我关窗』',
  ]) {
    assert.equal(shape(text), 'null', text);
    assert.equal(pairTexts(text).length, 1, text);
  }
  assert.equal(shape('"She said "cancel the reminder", remind me in 10 minutes to close the window"'), 'null');
  // Outside the outer quotation everything still acts.
  assert.equal(shape('“他发来“你好””，取快递不用提醒了'), 'cancel');
  assert.equal(shape('好的「「取快递不用提醒了」」，十分钟后提醒我关窗'), 'set:关窗');
});

// Straight quotes are their own closers; they nest only when every mark can be told apart by its neighbours (a space or a break before an
// opener, a word before a closer). Anything else is read the old way, first closer wins, and a pair is never a stray mark.
test('straight double quotes nest only where the marks can be read; otherwise the first closer wins', () => {
  assert.deepEqual(pairTexts('"a "b" c" d'), ['"a "b" c"']);
  assert.deepEqual(pairTexts('x "a "b" c" y "d" z'), ['"a "b" c"', '"d"']);
  assert.deepEqual(pairTexts('他说"他发来"你好"，十分钟后"'), ['"他发来"', '"，十分钟后"']);
  assert.deepEqual(pairTexts('"cancel the reminder" and "remind me in 10 minutes"'), ['"cancel the reminder"', '"remind me in 10 minutes"']);
  assert.equal(shape('"cancel the reminder" remind me in 10 minutes to close the window'), 'set:close the window');
  assert.deepEqual(scanQuotes('"a "b" c"').stray, []);
  // Marks that do not balance are not trusted: the first closer closes, as before round 13.
  assert.deepEqual(pairTexts('"a "b" c'), ['"a "']);
});

// A lone s after Chinese text is not a word ending in s, so the mark after it may still be a closer; and a nesting count that never returns to
// zero is not trusted (the first closer closes, as before).
test('a lone s before an apostrophe is not a possessive, and unbalanced nesting reads the first closer', () => {
  assert.equal(shape("取快递不用提醒了，我的s'的，十分钟后提醒我关窗"), 'set:关窗');
  assert.deepEqual(pairTexts('“a “b” c'), ['“a “b”']);
  assert.deepEqual(pairTexts('「a 「b」 c'), ['「a 「b」']);
});

// A possessive-shaped mark with no word after it closes the quotation when nothing earlier could (this is the round 12 reading, kept).
test('a closing mark followed by Chinese text still closes a quotation when nothing came before it', () => {
  assert.deepEqual(pairTexts("'notes' 取快递不用提醒了，James'的快递到了"), ["'notes'"]);
  assert.deepEqual(parse("'notes' 取快递不用提醒了，James'的快递到了"), { kind: 'cancel' });
  assert.deepEqual(pairTexts("'cancel the reminder for the dogs'"), ["'cancel the reminder for the dogs'"]);
});
