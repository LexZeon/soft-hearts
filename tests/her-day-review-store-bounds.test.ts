// Counterexample 3 (I-287 1a review): reading is supposed to be "wide in, strict out" and bounded
// (storage.ts / world.ts comments), but a hand-edited or damaged line can carry an unbounded
// "next" item and an unbounded world item name/note straight into her prompts. Rule 8.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { readDayRecord } from '../shared/memory/her-day/storage';
import { readWorldPage } from '../shared/memory/her-day/world';

test('a stored "next" item longer than the knob is bounded on read', () => {
  const rec = readDayRecord({ date: '2026-12-10', blocks: [], entries: [], next: ['x'.repeat(5000)] });
  assert.ok(rec);
  assert.ok(rec.next.length === 1, 'the item is still there (cleaned, not thrown away)');
  assert.ok(Array.from(rec.next[0]).length <= HER_DAY_KNOBS.day.nextChars * 3);
});

test('a stored world item name and note longer than the knobs are bounded on read', () => {
  const page = readWorldPage({ items: [{ id: 'w1', kind: 'home', name: 'x'.repeat(5000), note: 'y'.repeat(5000), added: 'd', by: 'you' }] });
  assert.equal(page.items.length, 1, 'the item itself is kept');
  // Step 1h: the bound is by the text itself; Latin text gets three times the Chinese number (tests/her-day-line-length.test.ts).
  assert.ok(Array.from(page.items[0].name).length <= HER_DAY_KNOBS.entry.nameChars * 3);
  assert.ok(Array.from(page.items[0].note).length <= HER_DAY_KNOBS.entry.noteChars * 3);
  const han = readWorldPage({ items: [{ id: 'w1', kind: 'home', name: '字'.repeat(5000), note: '字'.repeat(5000), added: 'd', by: 'you' }] });
  assert.ok(Array.from(han.items[0].name).length <= HER_DAY_KNOBS.entry.nameChars);
  assert.ok(Array.from(han.items[0].note).length <= HER_DAY_KNOBS.entry.noteChars);
});
