// Reminders, round 16 (docs/claude/2026-12-19-reminder-cancel-target.md, "第十六轮"; DeepSeek c612 section 7): a word-initial elision opens no quotation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);

test('an elision apostrophe does not turn an unquoted cancel into a quotation', () => {
  for (const lead of ["'cause", "'til", "'em", "'cuz"]) {
    const text = `${lead} the cats' food is cold, cancel the reminder for the dogs'`;
    assert.deepEqual(scanQuotes(text).pairs, [], text);
    assert.deepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, text);
  }
});

test('round 15 stays: a cancel that may sit inside a real quotation is not acted on', () => {
  const text = "'James' notes: cancel the reminder for the dogs'";
  assert.notDeepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' });
});
