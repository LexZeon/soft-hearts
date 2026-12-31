// Finding 6: TurnOrder compares a reply's position with the global last entry of `seen`, not the last entry in the
// current scope. After switching to another conversation/character and back, the reply that is still newest in that
// scope is treated as old and its next action is rejected.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TurnOrder, TURN_ORDER_SCOPES } from '../src/unbound/window-mode/window-turn-order';

test('switching away from a scope and back leaves its newest reply not old', () => {
  let now = 0, scope = 'her\u0000t1';
  const order = new TurnOrder({ scope: () => scope, now: () => now });
  order.see('A');
  scope = 'her\u0000t2';
  order.see('B');
  scope = 'her\u0000t1';
  assert.equal(order.newest?.turn, 'A', 'the newest reply seen in this scope is still A');
  assert.equal(order.old('A'), false, 'A was not replaced in this scope');
  assert.equal(order.admit('wave-a2', 'A', () => {}), 'open', 'A\'s new action is on its way, not old');
});

test('a reply replaced inside its own scope is still old, whatever other scopes saw in between', () => {
  let scope = 'her\u0000t1';
  const order = new TurnOrder({ scope: () => scope, now: () => 0 });
  order.see('A'); order.see('B');
  scope = 'her\u0000t2';
  order.see('C');
  scope = 'her\u0000t1';
  assert.equal(order.old('A'), true);
  assert.equal(order.old('B'), false);
  assert.equal(order.newest?.turn, 'B');
  assert.equal(order.admit('late-a', 'A', () => {}), 'old');
});

test('the scopes remembered are bounded, the oldest forgotten first', () => {
  let scope = 's0';
  const order = new TurnOrder({ scope: () => scope, now: () => 0 });
  for (let i = 0; i < TURN_ORDER_SCOPES + 5; i++) { scope = `s${i}`; order.see(`r${i}`); }
  assert.equal(order.scopesKept <= TURN_ORDER_SCOPES, true);
  scope = `s${TURN_ORDER_SCOPES + 4}`;
  assert.equal(order.newest?.turn, `r${TURN_ORDER_SCOPES + 4}`);
  scope = 's0';
  assert.equal(order.newest, null, 'the oldest scope was forgotten');
});
