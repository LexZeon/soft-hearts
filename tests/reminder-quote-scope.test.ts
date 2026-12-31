// Round 7 of the reminder cancel work (DeepSeek c604): a phrase that must not act never hides a real command beside it, quote marks that are
// unpaired never let a quoted cancel act, and the cancel picker reads quotes, apostrophes and overlapping names the way the parser does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cancelHint, pickCancelTarget } from '../electron/initiative/moments/cancel-target';
import { allQuoteSpans, looseQuoteSpans } from '../shared/behaviors/moments/reminder-intent';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const NOW = Date.UTC(2026, 0, 3, 12);
const parse = (text: string) => parseReminderRequest(text, NOW);
const setIn10 = (what: string) => ({ kind: 'set', dueAt: NOW + 10 * 60_000, what, guessed: false });
const item = (what: string, createdAt: number) => ({ id: what, characterId: 'c', dueAt: 1e9, what, guessed: false, createdAt, state: 'due' as const, tries: 0, nextTryAt: 0 });
const pick = (waiting: ReturnType<typeof item>[], message: string) => pickCancelTarget(waiting, message, null, null, NOW, 600_000);

test('a quoted cancel does not swallow a real reminder next to it, in either order', () => {
  assert.deepEqual(parse('“取快递不用提醒了”，十分钟后提醒我取件'), setIn10('取件'));
  assert.deepEqual(parse('十分钟后提醒我取件，“取快递不用提醒了”'), setIn10('取件'));
});

test('a negated cancel does not swallow a real reminder or a real cancel after it', () => {
  assert.deepEqual(parse('别取消提醒，十分钟后提醒我喝水'), setIn10('喝水'));
  assert.deepEqual(parse('别取消提醒，取快递不用提醒了'), { kind: 'cancel' });
  assert.equal(parse('别取消提醒'), null);
  assert.equal(parse("don't cancel the reminder"), null);
});

test('quoted words before a real reminder are content, not a lead-in that vetoes it', () => {
  assert.deepEqual(parse('“妈妈说要下雨”十分钟后提醒我收衣服'), setIn10('收衣服'));
  assert.deepEqual(parse('“翻译”十分钟后提醒我取件'), setIn10('取件'));
  // The lead-in outside the quotes still vetoes.
  assert.equal(parse('妈妈说十分钟后提醒我收衣服'), null);
});

test('a cancel inside an unpaired or mismatched quote does not act', () => {
  for (const text of ['「取快递不用提醒了', '“取快递不用提醒了', '‘取快递不用提醒了', "'取快递不用提醒了", '“取快递不用提醒了」', '「取快递不用提醒了”', '取快递不用提醒了”', '"取快递不用提醒了']) {
    assert.equal(parse(text), null, text);
  }
});

test('a real command outside a mismatched quote still reads', () => {
  assert.deepEqual(parse('「取快递不用提醒了”，十分钟后提醒我取件'), setIn10('取件'));
  assert.deepEqual(parse('「取快递不用提醒了”，不用提醒了'), { kind: 'cancel' });
  assert.equal(parse('「取快递不用提醒我了'), null);
});

test('apostrophes and ordinary text are not unpaired quotes', () => {
  assert.deepEqual(looseQuoteSpans("Don't remind me, it's James’ turn"), []);
  assert.deepEqual(parse("Don't remind me."), { kind: 'cancel' });
  assert.deepEqual(parse('Don’t remind me.'), { kind: 'cancel' });
  assert.deepEqual(parse('不用提醒了'), { kind: 'cancel' });
  assert.equal(allQuoteSpans('「取快递」不用提醒了').length, 1);
});

test('the cancel picker takes a curly apostrophe like the parser does', () => {
  const waiting = [item('收衣服', 2), item('开窗', 1)];
  for (const message of ['Don’t remind me.', "Don't remind me."]) {
    const target = pick(waiting, message);
    assert.ok(target.kind === 'cancel' && target.why === 'newest' && target.item.id === '收衣服', `${message}: ${JSON.stringify(target)}`);
  }
});

test('a quotation inside a quotation counts as a quoted cancel for the picker', () => {
  const waiting = [item('取快递', 1), item('收衣服', 2)];
  const target = pick(waiting, '“他说「取快递不用提醒了」”，不用提醒了。');
  assert.equal(target.kind, 'ambiguous', JSON.stringify(target));
  assert.equal((target as { others: readonly unknown[] }).others.length, 2);
  assert.match(cancelHint(target, text => text), /话里没点明是哪一条，应用不敢确定，所以一条都没有取消/u);
  // One quote level and an unpaired mark ask too; the quoted name alone still names the reminder.
  assert.equal(pick(waiting, '“取快递不用提醒了”，不用提醒了。').kind, 'ambiguous');
  assert.equal(pick(waiting, '「取快递不用提醒了”，不用提醒了。').kind, 'ambiguous');
  const named = pick(waiting, '“取快递”不用提醒了');
  assert.ok(named.kind === 'cancel' && named.item.what === '取快递');
});

test('naming the longer of two overlapping reminders picks that one; the shorter name still picks the shorter', () => {
  const waiting = [item('取快递', 1), item('取快递单号', 2)];
  for (const message of ['取快递单号不用提醒了', '取快递单号那个不用提醒了']) {
    const target = pick(waiting, message);
    assert.ok(target.kind === 'cancel' && target.item.what === '取快递单号' && target.why === 'named', `${message}: ${JSON.stringify(target)}`);
  }
  const shorter = pick(waiting, '取快递不用提醒了');
  assert.ok(shorter.kind === 'cancel' && shorter.item.what === '取快递', JSON.stringify(shorter));
});

test('two reminders with the same words still ask', () => {
  const target = pick([item('取快递', 1), item('取快递', 2)], '取快递不用提醒了');
  assert.equal(target.kind, 'ambiguous');
});
