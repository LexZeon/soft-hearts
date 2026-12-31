// Finding: a real single-quoted quotation whose first word is on the elision list is no longer read as
// a quotation. The newer closerFor() check in reminder-quotes.ts suppresses the opener for any
// text.slice(at) matching ELISION, even when a real closing quote follows, so a cancel inside that
// quotation is acted on (unlike "'James' notes: cancel the reminder for the dogs'").
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);

test('a quotation whose first word is an elision still pairs with its closing quote and hides a quoted cancel', () => {
  const text = "'cause, cancel the reminder'";
  assert.equal(scanQuotes(text).pairs.length, 1, 'the opening and closing quotes are one real pair');
  assert.notDeepEqual(parseReminderRequest(text, NOW), { kind: 'cancel' }, 'the cancel is inside the quotation');
});

test('an elision stays a word when no real closer pairs with it, or only a possessive-shaped mark follows', () => {
  assert.equal(scanQuotes("remind me at six 'til noon, James' dogs").pairs.length, 0);
  assert.equal(scanQuotes("'cuz I said so").pairs.length, 0);
  assert.deepEqual(parseReminderRequest("cancel the reminder 'cause I am done", NOW), { kind: 'cancel' });
});
