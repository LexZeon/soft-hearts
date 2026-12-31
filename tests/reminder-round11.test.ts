// Round 11 (DeepSeek c606): reminders, straight-quote possessives, one stray-mark guard for every cancel path, elision words, a closer after a Latin word.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const NOW = Date.UTC(2026, 0, 3, 12);
const setIn10 = (what: string) => ({ kind: 'set', dueAt: NOW + 10 * 60_000, what, guessed: false });

// Finding 1 (reminder-intent.ts SINGLE): a straight single-quoted sentence with an s-possessive inside loses its
// outer pair, so a cancel inside the quotation acts; the curly and double-quoted versions are vetoed.
test('single straight quotes with an s-possessive still quote the cancel', () => {
  assert.equal(parseReminderRequest("'James' notes: cancel the reminder'", NOW), null);
  assert.equal(parseReminderRequest('"James\' notes: cancel the reminder"', NOW), null);
  assert.equal(parseReminderRequest('‘James’ notes: cancel the reminder’', NOW), null);
  // The whole message is one quotation here (the same in curly and double quotes), so nothing acts: the old answer, a cancel, was the bug.
  for (const text of ["'users' notes say cancel the reminder, remind me in 10 minutes to close the window'", '"users\' notes say cancel the reminder, remind me in 10 minutes to close the window"', '‘users’ notes say cancel the reminder, remind me in 10 minutes to close the window’']) assert.equal(parseReminderRequest(text, NOW), null, text);
  assert.deepEqual(parseReminderRequest("'users' notes say cancel the reminder', remind me in 10 minutes to close the window", NOW)?.kind === 'cancel', false);
});

// Finding 2 (reminder-parse.ts:109): the negated-trigger cancel path lacks the round-10 stray-quote guard, so a
// lone quote near it lets the cancel act and the new reminder asked for in the same message is lost.
test('a bare negated-trigger cancel beside a stray quote never cancels when the message asks for a reminder', () => {
  assert.deepEqual(parseReminderRequest('不用提醒我，"十分钟后提醒我关窗', NOW), setIn10('关窗'));
  assert.deepEqual(parseReminderRequest('”不用提醒我，十分钟后提醒我关窗', NOW), setIn10('关窗'));
});

// Finding 3 (reminder-intent.ts ELISION): common leading elisions missing from the list are read as an unpaired
// opener, so a plain cancel (no quotation at all) silently does nothing. Curly spellings cancel.
test('common leading elisions do not hide a plain cancel', () => {
  for (const text of ["'cuz I'm tired, don't remind me", "'nother thing, don't remind me", "'cept me, don't remind me"]) {
    assert.deepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, text);
  }
  assert.deepEqual(parseReminderRequest('’cuz I’m tired, don’t remind me', NOW), { kind: 'cancel' });
});

test('a closing mark after a Latin word and before a clause break is a closer, not an apostrophe', () => {
  assert.deepEqual(parseReminderRequest('取快递不用提醒了OK’，十分钟后提醒我关窗', NOW), setIn10('关窗'));
  assert.deepEqual(parseReminderRequest("取快递不用提醒了OK'，十分钟后提醒我关窗", NOW), setIn10('关窗'));
  // in-word and possessive apostrophes still read as apostrophes
  assert.deepEqual(parseReminderRequest("it's James' turn, don't remind me", NOW), { kind: 'cancel' });
  assert.deepEqual(parseReminderRequest('不用提醒我了', NOW), { kind: 'cancel' });
});

test('an unpaired opener on a word that is not an elision still vetoes', () => {
  assert.equal(parseReminderRequest("'tilde, don't remind me", NOW), null);
  assert.equal(parseReminderRequest("'cancel the reminder", NOW), null);
});

// Codex T-1759 (cases 162 and 173): an apostrophe-like mark glued to a word beside the cancel never lets it act when the message also asks for a new reminder.
test('a mark touching an English word next to a cancel never cancels when a new reminder is asked', () => {
  for (const mark of ["'", '’']) {
    const text = `cancel the reminder${mark} to pick up the parcel, remind me in 10 minutes to close the window`;
    assert.notEqual(parseReminderRequest(text, NOW)?.kind, 'cancel', text);
    assert.deepEqual(parseReminderRequest(`取快递不用提醒了OK${mark} 十分钟后提醒我关窗`, NOW)?.kind === 'cancel', false);
  }
  // without a new reminder it is still a cancel (the apostrophe is just an apostrophe)
  assert.deepEqual(parseReminderRequest("the dogs' food is done, cancel the reminder", NOW), { kind: 'cancel' });
});
