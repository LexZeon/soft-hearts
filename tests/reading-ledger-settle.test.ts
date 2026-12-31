// The rule of 2026-12-21 (docs/claude/2026-12-21-reading-settled.md): every completed reply with words to read is read, or leaves exactly one
// row with a closed reason; where nobody decided against it, it is read late, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadingLedger, READING_LEDGER_KNOBS as K, type ReadingJob } from '../electron/voice/reading-ledger';
import { overdueVerdict, type OverdueFacts, type OverdueVerdict } from '../electron/voice/reading-overdue';
import { giveTypedReplyToVoice, type TypedReply } from '../electron/voice/typed-reply-voice';
import { READING_CANCEL_BYS, READING_LOST_BYS, type ReadingCancelBy } from '../shared/voice';
import { ManualTimers } from './helpers/manual-timers';

const JOB: Omit<ReadingJob, 'replyId'> = { sender: 8, scope: 's', text: '好呀，等你回来～', how: 'typed', inCall: false };
function world(verdict: OverdueVerdict | (() => OverdueVerdict) = 'read', reader = true) {
  const timers = new ManualTimers(), rows: Array<[string | undefined, ReadingCancelBy]> = [], late: string[] = [];
  const ledger = new ReadingLedger({ timers, idleMs: 12_000, write: (by, _noted, id) => { rows.push([id, by]); } });
  ledger.connect({ overdue: () => typeof verdict === 'function' ? verdict() : verdict, readLate: job => { late.push(job.replyId); return reader ? job.sender : null; } });
  return { timers, rows, late, ledger };
}

test('nobody asks for a finished reply: it is read late, once, and a second silence leaves one row', () => {
  const w = world(); w.ledger.expect('r', JOB);
  w.timers.pass(K.firstMs - 1); assert.deepEqual(w.late, [], 'its own chance first');
  w.timers.pass(1); assert.deepEqual(w.late, ['r']); assert.equal(w.ledger.lateAfter('r'), 'not-asked');
  w.timers.pass(120_000); assert.deepEqual(w.late, ['r'], 'never a second time'); assert.deepEqual(w.rows, [['r', 'not-asked']]);
  w.timers.pass(600_000); assert.equal(w.rows.length, 1); assert.equal(w.ledger.waiting, 0);
});

test('a reply her voice asked for is not read again, also when it sounds slowly; its records are its row', () => {
  const w = world(() => 'wait'); w.ledger.expect('r', JOB); w.ledger.asked('r'); w.timers.pass(30_000); w.ledger.heard('r'); w.timers.pass(30_000); w.ledger.recorded('r');
  w.timers.pass(600_000); assert.deepEqual([w.late, w.rows], [[], []]);
});

test('its first sentences were read while it was still written: nothing to do when it is whole', () => {
  const w = world(); w.ledger.asked('r'); w.ledger.heard('r'); w.ledger.recorded('r'); w.ledger.expect('r', JOB); w.timers.pass(600_000);
  assert.deepEqual([w.late, w.rows], [[], []]);
});

for (const by of READING_CANCEL_BYS.filter(word => !(READING_LOST_BYS as readonly string[]).includes(word)))
  test(`"${by}" is a decision: the reply is never read afterwards, and leaves that one reason, before or after it is whole`, () => {
    const w = world(); w.ledger.expect('a', JOB); w.ledger.cancelled('a', by); w.ledger.cancelled('a', 'error'); w.timers.pass(600_000);
    w.ledger.cancelled('b', by); w.ledger.expect('b', JOB); w.timers.pass(600_000);
    assert.deepEqual(w.late, []); assert.deepEqual(w.rows, [['a', by], ['b', by]]);
  });

for (const by of READING_LOST_BYS)
  test(`"${by}" is an accident: the reply is read after all`, () => {
    const w = world(); w.ledger.expect('r', JOB); w.ledger.asked('r'); w.ledger.cancelled('r', by); w.timers.pass(K.graceMs);
    assert.deepEqual(w.late, ['r']); assert.equal(w.ledger.lateAfter('r'), by);
    w.ledger.asked('r'); w.ledger.heard('r'); w.ledger.recorded('r'); w.timers.pass(600_000); assert.deepEqual(w.rows, [], 'the reading row says it, not an unread one');
  });

test('a newer message settles every reply that still waits, and none of them is read', () => {
  const w = world(() => 'wait'); w.ledger.expect('a', JOB); w.ledger.expect('b', JOB); w.ledger.cancelled(null, 'newer-line'); w.timers.pass(600_000);
  assert.deepEqual(w.rows, [['a', 'newer-line'], ['b', 'newer-line']]); assert.deepEqual(w.late, []);
});

test('a sentence that was heard is never read again, whatever breaks after it', () => {
  const w = world(); w.ledger.expect('r', JOB); w.ledger.asked('r'); w.ledger.heard('r'); w.ledger.cancelled('r', 'window'); w.timers.pass(600_000);
  assert.deepEqual(w.late, []); assert.deepEqual(w.rows, [['r', 'window']]);
});

test('no window can read it, the wait never ends, the app closes: one row each', () => {
  const none = world('read', false); none.ledger.expect('r', JOB); none.timers.pass(600_000); assert.deepEqual(none.rows, [['r', 'not-asked']]);
  const wait = world('wait'); wait.ledger.expect('r', JOB); wait.timers.pass(K.limitMs + K.tickMs); assert.deepEqual(wait.rows, [['r', 'not-asked']]);
  const shut = world('wait'); shut.ledger.expect('r', JOB); shut.ledger.closing(); shut.timers.pass(600_000); assert.deepEqual(shut.rows, [['r', 'window']]);
  const mute = world('wait'); mute.ledger.expect('r', JOB); mute.ledger.asked('r'); mute.timers.pass(K.askedLimitMs + K.tickMs); assert.deepEqual(mute.rows, [['r', 'never-started']]);
});

test('many replies at once: the oldest is settled, none is lost', () => {
  const w = world('wait'); for (let i = 0; i < 30; i++) w.ledger.expect('r' + i, JOB);
  w.timers.pass(600_000); assert.equal(w.rows.length, 30); assert.equal(new Set(w.rows.map(row => row[0])).size, 30);
});

const FINE: OverdueFacts = { asked: false, voiceOn: true, scopeSame: true, unreadable: false, callSame: true, onScreen: true, otherSounding: false, lipsOn: false, waitingForBubble: false };
test('what a late reading may do: only when nothing stands against it', () => {
  assert.equal(overdueVerdict(FINE), 'read');
  for (const [facts, verdict] of [[{ voiceOn: false }, 'switch'], [{ scopeSame: false }, 'switch'], [{ callSame: false }, 'switch'], [{ unreadable: true }, 'too-long'], [{ onScreen: false }, 'hidden'],
    [{ asked: true }, 'wait'], [{ otherSounding: true }, 'wait'], [{ lipsOn: true }, 'wait'], [{ waitingForBubble: true }, 'wait']] as const)
    assert.equal(overdueVerdict({ ...FINE, ...facts }), verdict, JSON.stringify(facts));
});

function typed(patch: Partial<TypedReply> = {}, styleLost = false) {
  const calls: string[] = [], expected: Array<ReadingCancelBy | undefined> = [], words: ReadingCancelBy[] = [];
  const planned = giveTypedReplyToVoice({ plan: { record: () => { calls.push('record'); return true; }, cancelPending: () => { calls.push('pending'); } },
    styles: { resolveStyle: () => { if (styleLost) throw new Error('gone'); return { instruction: '', emotion: 'custom' }; } },
    ledger: { expect: (_id, _job, noted) => { expected.push(noted); }, cancelled: (_id, by) => { words.push(by); } } },
  { sender: 8, id: 'r', scope: 's', text: '好呀。', fence: {}, voiceOn: true, performanceOnly: false, scopeSame: true, mood: { primary: 'calm', context: 'neutral' }, complete: () => !styleLost, inCall: false, ...patch } as TypedReply);
  return { planned, expected, words, calls };
}
test('a typed reply that is whole: read, or known to the ledger with the reason', () => {
  assert.deepEqual([typed().planned, typed().expected], [true, [undefined]]);
  assert.deepEqual([typed({ mood: null }).planned, typed({ mood: null }).expected], [true, [undefined]], 'no mood reading: the voice of the moment it was accepted');
  assert.deepEqual([typed({}, true).planned, typed({}, true).expected], [false, ['error']], 'her voice for it was lost: an accident, so it is read late');
  assert.deepEqual([typed({ scopeSame: false }).words, typed({ scopeSame: false }).expected.length], [['switch'], 1], 'another character or conversation: not read, and said');
  for (const none of [typed({ voiceOn: false }), typed({ performanceOnly: true }), typed({ text: '（笑）' })]) assert.deepEqual([none.expected, none.words], [[], []], 'nothing to read, or read-aloud is off: no row');
});
