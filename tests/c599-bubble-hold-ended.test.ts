// DeepSeek review c599, item 7 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix: replies that ended
// here were kept in a set of at most 32 and "are never shown again". Once 32 newer replies ended, the oldest id was forgotten and its late
// event passed straight through (take() returned false, so the host sent it to the page as the old reply's bubble). Now every ended reply is
// kept for the session (reply ids are unique per session: see electron/unbound/bubble-hold.ts), and a new reply is never suppressed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundBubbleHold, type HeldBubbleEvent } from '../electron/unbound/bubble-hold';

function hold() {
  const emitted: HeldBubbleEvent[] = [];
  const bubble = new UnboundBubbleHold({ emit: event => emitted.push(event), now: () => 0, setTimer: () => 0, clearTimer: () => {} });
  bubble.connect({ follows: () => false, segmentEnd: () => null });
  const end = (id: string) => { bubble.take({ id, type: 'delta', text: 'x' }); bubble.interrupt(); };
  return { bubble, emitted, end };
}

test('an ended reply stays hidden however many newer replies ended after it', () => {
  const { bubble, emitted, end } = hold();
  end('old');
  for (let i = 0; i < 500; i++) end('r' + i);
  bubble.reset(); // she went home and came out again
  emitted.length = 0;
  for (const type of ['delta', 'done', 'error']) {
    assert.equal(bubble.take({ id: 'old', type, text: type === 'delta' ? 'late piece' : '' }), true, `a late ${type} of an ended reply never reaches the page`);
    assert.equal(bubble.take({ id: 'r0', type, text: type === 'delta' ? 'late piece' : '' }), true);
  }
  assert.deepEqual(emitted, [], 'nothing of the old replies is sent');
});

test('a genuinely new reply (a new id) after many ended ones is shown as before', () => {
  const { bubble, end } = hold();
  for (let i = 0; i < 100; i++) end('r' + i);
  assert.equal(bubble.take({ id: 'fresh', type: 'delta', text: 'hello' }), false, 'not taken: the host sends it as before');
  assert.equal(bubble.take({ id: 'fresh', type: 'done', text: '' }), false);
});
