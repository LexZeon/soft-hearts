// Two on stage can both have waited for you while you were away: each keeps her own fact (docs/claude/2026-12-25-leftovers-told.md). Made-up
// lines only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DUE, MIN, presence, rig, SEC, type Rig } from './helpers/i304-rig';

/** The user speaks to `owner`, she answers hoping for an answer, it is seen, and nobody is there when her time comes. */
function waitedInVain(r: Rig, owner: string, id: string): void {
  r.state.presence = presence('idle');
  r.waits.userTurn(r.state.now, id, false, owner);
  assert.equal(r.waits.take(owner === 'gene' ? null : owner, id, 120, '明天见。'), true);
  r.waits.shown(id);
  r.run(5 * SEC);
  r.state.presence = presence('away', 'no');
  r.run(DUE + 5 * SEC);
}

test('each one is told her own, once, with your next words to her', () => {
  const r = rig();
  waitedInVain(r, 'gene', 'r1'); waitedInVain(r, 'mumi', 'r2');
  r.state.presence = presence('idle');
  const back = r.state.now;
  r.waits.userTurn(back, 'r3', false, 'gene');
  assert.match(r.waits.chatTurn(null, back), /那时用户不在电脑前/u, 'the first one still has hers');
  assert.equal(r.waits.chatTurn(null, back), '');
  r.waits.userTurn(back + MIN, 'r4', false, 'mumi');
  assert.match(r.waits.chatTurn('mumi', back + MIN), /那时用户不在电脑前/u);
  assert.equal(r.waits.chatTurn('mumi', back + MIN), '');
});

test('words to one of them do not use up the other one\'s', () => {
  const r = rig();
  waitedInVain(r, 'gene', 'r1'); waitedInVain(r, 'mumi', 'r2');
  r.state.presence = presence('idle');
  r.waits.userTurn(r.state.now, 'r3', false, 'mumi');
  assert.match(r.waits.chatTurn('mumi', r.state.now), /那时用户不在电脑前/u);
  r.run(MIN);
  r.waits.userTurn(r.state.now, 'r4', false, 'gene');
  assert.match(r.waits.chatTurn(null, r.state.now), /那时用户不在电脑前/u);
});

test('switched off, both are forgotten', () => {
  const r = rig();
  waitedInVain(r, 'gene', 'r1'); waitedInVain(r, 'mumi', 'r2');
  r.state.on = false; r.run(2 * SEC); r.state.on = true; r.state.presence = presence('idle');
  assert.equal(r.waits.chatTurn(null, r.state.now) + r.waits.chatTurn('mumi', r.state.now), '');
});

test('the clock put ahead moves both along', () => {
  const r = rig();
  waitedInVain(r, 'gene', 'r1'); waitedInVain(r, 'mumi', 'r2');
  r.state.presence = presence('idle');
  const by = 30 * 3_600_000;
  r.state.now += by; r.waits.clockMoved(by);
  assert.match(r.waits.chatTurn(null, r.state.now), /那时用户不在电脑前/u);
  assert.match(r.waits.chatTurn('mumi', r.state.now), /那时用户不在电脑前/u);
});
