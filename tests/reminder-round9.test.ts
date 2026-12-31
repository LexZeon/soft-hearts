// Round 9 of the reminder cancel work (DeepSeek c605, section 1): a lone closing quote must not hide a real command, a word apostrophe is no
// quote, and a quoted negated trigger ("不用提醒我") is a cancel like the bare one. Ported from the reviewer's counterexamples.
import assert from 'node:assert/strict';
import test from 'node:test';
import { looseQuoteSpans } from '../shared/behaviors/moments/reminder-intent';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const NOW = Date.UTC(2026, 0, 3, 12);
const TEN = NOW + 10 * 60_000;
const setIn10 = (what: string) => ({ kind: 'set', dueAt: TEN, what, guessed: false });
const STYLES: readonly (readonly [string, string])[] = [['「', '」'], ['『', '』'], ['“', '”'], ['"', '"'], ['‘', '’'], ["'", "'"]];
const fill = (template: string, [open, close]: readonly [string, string]) => template.replace(/«/gu, open).replace(/»/gu, close);

test('a lone closing quote does not hide a real reminder written before it (every closing mark)', () => {
  for (const close of ['"', "'", '”', '’', '」', '』']) {
    assert.deepEqual(parseReminderRequest(`十分钟后提醒我收衣服，取快递不用提醒了${close}`, NOW), setIn10('收衣服'), close);
    assert.deepEqual(parseReminderRequest(`“你好”，十分钟后提醒我收衣服，取快递不用提醒了${close}`, NOW), setIn10('收衣服'), close);
  }
});

test('a lone closing quote still never lets the cancel it closes act (nothing written, nothing cancelled)', () => {
  for (const close of ['"', "'", '”']) {
    assert.equal(parseReminderRequest(`“你好”，取快递不用提醒了${close}`, NOW), null, close);
    assert.equal(parseReminderRequest(`取快递不用提醒了。备注已完成${close}`, NOW), null, close);
    assert.equal(parseReminderRequest(`'James' notes: cancel the reminder.${close}`, NOW), null, close);
  }
});

test('a lone closing quote hides nothing before the clause it closes', () => {
  assert.deepEqual(looseQuoteSpans('收衣服，取快递不用提醒了"').map(s => [s.start, s.end, s.lone]), [[0, 13, true]]);
  assert.deepEqual(parseReminderRequest("remind me in 10 minutes to call mom, cancel the reminder\"", NOW), setIn10('call mom'));
});

test('a word apostrophe is not an unpaired quote that hides a cancel', () => {
  for (const text of ["'til tomorrow, don't remind me", "'cause I'm tired, don't remind me", "rock 'n roll, don't remind me", "café' notes, don't remind me", '’til tomorrow, don’t remind me', 'rock ’n’ roll, don’t remind me']) {
    assert.deepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, text);
  }
  assert.deepEqual(looseQuoteSpans("'til tomorrow, it's James' turn"), []);
});

test('a real unpaired opening quote still quotes what follows', () => {
  assert.equal(parseReminderRequest("'cancel the reminder", NOW), null);
  assert.equal(parseReminderRequest("'tilde, don't remind me", NOW), null);
});

test('a quoted negated trigger is a cancel phrase, not what to be reminded of, in every quote style', () => {
  for (const phrase of ['不用提醒我', '别提醒我', '不要提醒我', '不用叫我', '别叫我', '不用喊我']) {
    for (const style of STYLES) {
      const text = fill(`十分钟后提醒我«${phrase}»`, style);
      assert.equal(parseReminderRequest(text, NOW), null, text);
      assert.deepEqual(parseReminderRequest(fill(`十分钟后提醒我收衣服，«${phrase}»`, style), NOW), setIn10('收衣服'), text);
    }
  }
});

test('the bare negated trigger is still a cancel and a quoted ordinary phrase is still content', () => {
  for (const phrase of ['不用提醒我', '别叫我']) assert.deepEqual(parseReminderRequest(phrase, NOW), { kind: 'cancel' }, phrase);
  assert.deepEqual(parseReminderRequest('十分钟后提醒我「喝水」', NOW), setIn10('「喝水」'));
});

test('a quoted negated trigger in front of a real reminder neither cancels nor hides it, in every quote style', () => {
  for (const style of STYLES) {
    for (const phrase of ['不用提醒我', '别叫我']) {
      assert.deepEqual(parseReminderRequest(fill(`«${phrase}»，十分钟后提醒我收衣服`, style), NOW), setIn10('收衣服'), phrase);
      assert.equal(parseReminderRequest(fill(`«${phrase}»`, style), NOW), null, phrase);
    }
  }
});
