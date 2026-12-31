// Counterexample 9 (I-287 1a review): buildDayBlocks assumes the unseen gaps it is handed do not
// overlap each other (it only merges the *subtracted* pieces), so two overlapping gaps become two
// overlapping blocks. Rule 1: no two stretches of the time bar overlap, for any input.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDayBlocks } from '../shared/memory/her-day/timeline';
import { at, calendar } from './her-day-review-support';

test('two overlapping unseen gaps become one block, never two overlapping ones', () => {
  const a = { from: at('2026-12-10', '10:00'), to: at('2026-12-10', '12:00'), reason: 'closed' as const };
  const b = { from: at('2026-12-10', '11:00'), to: at('2026-12-10', '13:00'), reason: 'sleep' as const };
  const blocks = buildDayBlocks({ day: at('2026-12-10', '12:00'), calendar, lifeLog: [], interactions: [], gaps: [a, b] });
  for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i].from >= blocks[i - 1].to, `overlap at ${i}`);
  assert.equal(blocks[0].from, a.from);
  assert.equal(blocks[blocks.length - 1].to, b.to);
});
