// DeepSeek review c599, item 5 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix: one announcement
// belongs to one call and a second call with an id already seen is refused, but only while the first call held the announcement BY ID.
// After a first call with id 'dup' fell back by name and order, a second call with the same id was accepted as 'own' on another
// announcement instead of 'mismatch', so two host calls ran on one tool_use id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CallAnnouncements } from '../electron/safety/assistant/call-order';
import { within } from './helpers/until';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('a second call carrying an id already seen (even after a fallback) is refused', async () => {
  const calls = new CallAnnouncements(10);
  const first = calls.wait('get_status', 'dup');
  calls.announce({ tool: 'get_status', id: 'other' });
  assert.equal(await within(first), 'own', 'the first call fell back by name and order');
  calls.announce({ tool: 'get_status', id: 'later' });
  const second = await within(calls.wait('get_status', 'dup'));
  assert.equal(second, 'mismatch', `the second call with id dup was ${String(second)}`);
  assert.equal(await within(calls.wait('get_status')), 'own', 'the free announcement is still there for a real next call');
  calls.end();
});

test('a repeat id is refused at once also while the first call with it is still waiting; the first still gets its own', async () => {
  const calls = new CallAnnouncements(1_000);
  const first = calls.wait('get_status', 'x1');
  assert.equal(await within(calls.wait('get_status', 'x1')), 'mismatch');
  calls.announce({ tool: 'get_status', id: 'x1' });
  assert.equal(await within(first), 'own');
  assert.deepEqual(calls.pairing, { held: 1, owing: 0 });
});
