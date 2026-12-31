// DeepSeek c612 §2 (repro by DeepSeek, kept with the other reads and a control): any read or write of a scope counts as using it. Before,
// only see() moved a scope to the back of TurnOrder's forget-first line; a scope used through admit (an action arriving), old or newest was
// forgotten first when a ninth scope came, and a reply replaced there came back open: its late action could play after the newer reply.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TurnOrder, TURN_ORDER_SCOPES } from '../src/unbound/window-mode/window-turn-order';

/** s0 saw A then B (A replaced); s1..s7 one reply each; back in s0 `use` runs; then a ninth scope begins a reply. Back in s0 again. */
function afterNinth(use: (order: TurnOrder) => void) {
  let scope = 's0';
  const order = new TurnOrder({ scope: () => scope, now: () => 0 });
  order.see('A');
  order.see('B');
  for (let i = 1; i < TURN_ORDER_SCOPES; i++) { scope = `s${i}`; order.see(`r${i}`); }
  scope = 's0';
  use(order);
  scope = `s${TURN_ORDER_SCOPES}`;
  order.see(`r${TURN_ORDER_SCOPES}`);
  const kept = order.scopesKept;
  scope = 's0';
  return { order, kept };
}

test('using a scope through admit keeps it from being evicted as the least recently used', () => {
  const { order, kept } = afterNinth(o => assert.equal(o.admit('wave-b', 'B', () => {}), 'open', 'fixture: B\'s action reaches the stage in s0'));
  assert.equal(kept, TURN_ORDER_SCOPES, 'still at most eight scopes');
  assert.equal(order.newest?.turn, 'B', 's0 is still remembered (it was used by admit just before the new scope)');
  assert.equal(order.admit('wave-a', 'A', () => {}), 'old', 'A was replaced by B in s0, so its late cue is old');
});

test('reading a scope (old, newest) is using it too', () => {
  for (const [name, use] of [['old', (o: TurnOrder) => assert.equal(o.old('A'), true)], ['newest', (o: TurnOrder) => assert.equal(o.newest?.turn, 'B')]] as const) {
    const { order } = afterNinth(use);
    assert.equal(order.newest?.turn, 'B', `${name}: s0 is still remembered`);
    assert.equal(order.admit('wave-a', 'A', () => {}), 'old', `${name}: A's late cue is old`);
  }
});

test('control: a scope not used since is the one forgotten (s1), and a read of a scope never seen keeps nothing', () => {
  const { order } = afterNinth(o => { o.admit('wave-b', 'B', () => {}); });
  const s1 = new TurnOrder({ scope: () => 'never', now: () => 0 });
  assert.equal(s1.newest, null);
  assert.equal(s1.old('x'), false);
  assert.equal(s1.scopesKept, 0, 'a read makes no scope');
  // s1 was used longest ago: it is the one forgotten (its reply r1 is no longer known anywhere: a cue naming it is open, never old).
  assert.equal(order.old('r1'), false, 'r1 (s1) forgotten');
  assert.equal(order.old('r2'), true, 'r2 (s2) still remembered, another scope\'s reply');
});
