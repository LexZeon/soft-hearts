// 她的一天 (I-287 step 1b2): the ledger's bounds and the host's "only a real change is written" rule, which had no test of their own (the DeepSeek
// review listed them): 400 presence changes, 60 closed stretches, 60 holes; an interaction the ledger refuses (C5) is not a change to write.
import assert from 'node:assert/strict';
import test from 'node:test';
import { appendChange, appendClosed, appendUnrecorded, emptyLedger, LEDGER_LIMITS, readLedger, serializeLedger } from '../electron/memory/her-day/ledger';
import { FIRST, makeWorld, settle, stamp } from './her-day-host-support';

const T0 = stamp('2026-12-10', '09:00');

test('at most 400 presence changes: the oldest go, the order stays, and reading a longer file keeps the newest', () => {
  const ledger = emptyLedger();
  for (let i = 0; i < LEDGER_LIMITS.changes + 25; i++) assert.equal(appendChange(ledger, i % 2 ? { at: 1000 + i, seen: true } : { at: 1000 + i, seen: false, reason: 'hidden' }), true);
  assert.equal(LEDGER_LIMITS.changes, 400);
  assert.equal(ledger.changes.length, 400);
  assert.equal(ledger.changes[0].at, 1025, 'the 25 oldest went');
  assert.equal(ledger.changes.at(-1)!.at, 1000 + 424);
  const long = JSON.stringify({ v: 1, changes: Array.from({ length: 450 }, (_, i) => ({ at: 5000 - i, seen: i % 2 === 0 })) });
  const read = readLedger(long).ledger.changes;
  assert.equal(read.length, 400);
  assert.deepEqual(read.map(c => c.at), [...read.map(c => c.at)].sort((a, b) => a - b));
  assert.equal(read.at(-1)!.at, 5000, 'the newest stay');
});

test('at most 60 closed stretches and 60 holes: the oldest go', () => {
  const ledger = emptyLedger();
  for (let i = 0; i < 75; i++) assert.equal(appendClosed(ledger, { from: i * 100, to: i * 100 + 50, reason: 'closed' }), true);
  assert.equal(LEDGER_LIMITS.closed, 60);
  assert.equal(ledger.closed.length, 60);
  assert.equal(ledger.closed[0].from, 1500);
  for (let i = 0; i < 75; i++) assert.equal(appendUnrecorded(ledger, { from: i * 100 + 60, to: i * 100 + 90 }), true);
  assert.equal(ledger.unrecorded.length, LEDGER_LIMITS.unrecorded);
  assert.equal(ledger.unrecorded[0].from, 1560);
  assert.equal(appendUnrecorded(ledger, { from: 7465, to: 7480 }), false, 'a stretch already inside a hole adds nothing');
  assert.equal(appendUnrecorded(ledger, { from: 9, to: 9 }), false, 'an empty one neither');
  assert.deepEqual(readLedger(serializeLedger(ledger)).ledger, ledger, 'what is written reads back the same');
  const old = readLedger(JSON.stringify({ v: 1, changes: [{ at: 5, seen: true }] })).ledger;
  assert.deepEqual(old.unrecorded, [], 'a ledger from before holes existed has none');
});

test('an interaction the ledger refuses is not a change: nothing waits to be written (the DeepSeek review, C5)', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    await settle(w);
    assert.equal(w.host.core.hasDirty(), false, 'fixture: nothing is waiting');
    w.host.noteInteraction(FIRST, 'chat', -5);
    w.host.noteInteraction(FIRST, 'pat', Number.NaN);
    assert.deepEqual(w.host.core.ledger(FIRST).interactions, [], 'fixture: the ledger refused them');
    assert.equal(w.host.core.hasDirty(), false, 'a refused interaction was taken for a change to write');
    w.host.noteInteraction(FIRST, 'feed', T0 + 1000);
    assert.equal(w.host.core.hasDirty(), true, 'one it took is still written');
    await settle(w);
    assert.deepEqual(w.host.core.store.ledger(FIRST).interactions, [{ at: T0 + 1000, kind: 'feed' }]);
  } finally { w.cleanup(); }
});
