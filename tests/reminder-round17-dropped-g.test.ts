// Reminders (docs/claude/2026-12-21-three-small-fixes.md; DeepSeek c614 finding 1): the apostrophe of a dropped g (comin', goin') is part of
// its word. It is not the closing quote of an earlier "'cause", and it is not a lone quotation mark either.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);

test('a real cancel between an elision and a later dropped g still acts', () => {
  for (const text of ["'cause I'm on my way, cancel the reminder, I'm comin' home", "'cuz we're goin' out, cancel the reminder, nothin' else",
    "'cause cancel the reminder, I'm comin'", '’cause I’m on my way, cancel the reminder, I’m comin’ home']) {
    assert.deepEqual(scanQuotes(text).pairs, [], text);
    assert.deepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, text);
  }
});

test('a dropped g inside a quotation does not end it, so the quoted cancel stays inside', () => {
  const text = "he said 'we're comin' over, cancel the reminder' yesterday";
  assert.deepEqual(scanQuotes(text).pairs.map(pair => pair.inner), ["we're comin' over, cancel the reminder"], text);
  assert.notDeepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' });
});

test('a name or word that ends in "in" still closes a quotation when no other mark does; "rain\'" is not a dropped g', () => {
  for (const [text, inner] of [["'cancel the reminder for Justin'", 'cancel the reminder for Justin'], ["'cancel the reminder for Justin' he wrote", 'cancel the reminder for Justin'],
    ["'cause cancel the reminder for the train'", 'cause cancel the reminder for the train'], ["'cancel the reminder' and call me when you're in", 'cancel the reminder']] as const) {
    assert.deepEqual(scanQuotes(text).pairs.map(pair => pair.inner), [inner], text);
    assert.notDeepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, text);
  }
});
