// DeepSeek c616 §4 (docs/claude/2026-12-22-talking-c616.md; the rule: 2026-12-21-reading-settled.md): a finished reply with words to read is read or
// leaves one reason. A spoken utterance's reply had finished, its settling was still at the archive, and her character changed (or voice input
// went off): it was neither. The real voice host, call host and companion; recognition and Claude are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callWorld, until } from './helpers/call-switch-world';
import { ReadingLedger, type ReadingJob } from '../electron/voice/reading-ledger';
import type { ReadingCancelBy } from '../shared/voice';
import { leaveSpokenReply } from '../electron/voice/speech-handover';

type World = Parameters<Parameters<typeof callWorld>[0]>[0];
interface Told { kind: 'expect' | 'notHanded' | 'cancelled'; id: string; by?: string; noted?: string }

/** A finished reply whose settling waits at the archive until the returned call; what the ledger is told of it. */
async function settling(c: World, fails = false): Promise<{ id: string; told: Told[]; settle(): Promise<void> }> {
  let open = () => {}; const archive = new Promise<void>(resolve => { open = resolve; });
  let ended = false; const begin = c.service.beginVoiceGroup.bind(c.service);
  c.service.beginVoiceGroup = async (...args) => {
    const group = await begin(...args), extend = group.extend.bind(group);
    group.extend = async text => { if (ended) { await archive; if (fails) throw Error('disk'); } return extend(text); };
    return group;
  };
  const told: Told[] = [];
  (c.host as unknown as { ports: { reading: unknown } }).ports.reading = {
    expect: (id: string, _job: unknown, noted?: string) => told.push({ kind: 'expect', id, ...(noted ? { noted } : {}) }), notHanded: (by: string, id: string) => told.push({ kind: 'notHanded', id, by }) };
  await c.start(); c.holdReplies(true);
  await c.told('你好吗');
  await until(() => c.replies.length === 1, 'reply started');
  c.replies[0].emit('好的。');
  const id = [...c.pending.keys()][0];
  ended = true; c.replies[0].finish();
  await until(() => c.events.some(event => event.type === 'terminal'), 'reply finished');
  return { id, told, async settle() { open(); await until(() => c.pending.size === 0 && !c.host.busy, 'settled'); await c.host.drain(); } };
}

test('her character changes between the end of her reply and its settling: one reason, and nothing is read or shown to the new one', async () => {
  await callWorld(async c => {
    const reply = await settling(c), before = c.events.length;
    const switched = c.switchTo('b');
    await reply.settle(); await switched();
    assert.deepEqual(reply.told, [{ kind: 'notHanded', id: reply.id, by: 'switch' }]);
    assert.ok(!c.events.slice(before).some(event => event.type === 'speech' || (event.type === 'continuation' && event.state === 'settled')));
  });
});

test('she is someone else already when it settles (the archive no longer takes it): the same one reason', async () => {
  await callWorld(async c => {
    const reply = await settling(c), switched = c.switchTo('b');
    await switched(); await reply.settle();
    assert.deepEqual(reply.told, [{ kind: 'notHanded', id: reply.id, by: 'switch' }]);
  });
});

test('settling fails while she is still here: nobody decided that, so it is left to be read late', async () => {
  await callWorld(async c => {
    const reply = await settling(c, true);
    await reply.settle();
    assert.deepEqual(reply.told, [{ kind: 'expect', id: reply.id, noted: 'error' }]);
  });
});

test('you speak again (or stop her) before the settling fails: that was decided, so it is not read late', async () => {
  await callWorld(async c => {
    const reply = await settling(c, true);
    (c.host as unknown as { groups: Map<string, { allowSpeech: boolean }> }).groups.forEach(group => { group.allowSpeech = false; }); // what stopTts does
    await reply.settle();
    assert.deepEqual(reply.told, [{ kind: 'notHanded', id: reply.id, by: 'newer-line' }]);
  });
});

test('a call reply that had read as it streamed, and you spoke again before it settled: decided, so never read whole late', async () => {
  await callWorld(async c => {
    const reply = await settling(c), host = c.host as unknown as { streamed: Set<string>; groups: Map<string, { allowSpeech: boolean }> };
    (c.host as unknown as { ports: { reading: { cancelled?(id: string, by: string): void } } }).ports.reading.cancelled = (id, by) => { reply.told.push({ kind: 'cancelled', id, by }); };
    host.streamed.add(reply.id);
    host.groups.forEach(group => { group.allowSpeech = false; }); // what stopTts does
    await reply.settle();
    assert.deepEqual(reply.told, [{ kind: 'cancelled', id: reply.id, by: 'newer-line' }, { kind: 'expect', id: reply.id }]);
  });
});

test('no switch: the same reply is handed to her voice and expected, once', async () => {
  await callWorld(async c => {
    const reply = await settling(c);
    await reply.settle();
    assert.equal(reply.told.length, 1);
    assert.equal(reply.told[0].kind, 'expect'); // with a mood reading or without: it is hers to read
  });
});

test('she does not read aloud: a reply that was left behind leaves no row either', async () => {
  await callWorld(async c => {
    c.settings.voice.enabled = false;
    const reply = await settling(c), switched = c.switchTo('b');
    await reply.settle(); await switched();
    assert.deepEqual(reply.told, []);
  });
});

test('a reply read as it streamed is left to its own records, not given a second reason', () => {
  const words: string[] = [];
  const ports = { settings: () => ({ voice: { enabled: true } }), reading: { expect: (id: string, job: { how: string }) => { words.push('expect ' + job.how); }, notHanded: (by: string) => { words.push(by); }, cancelled: (id: string, by: string) => { words.push('decided ' + by); } } };
  const reply = { sender: 1, scope: 's', replyId: 'r', text: '嗯嗯。' };
  leaveSpokenReply(ports, reply, true, 'switch'); leaveSpokenReply(ports, reply, false, 'error'); leaveSpokenReply(ports, { ...reply, text: '……' }, false, 'switch');
  assert.deepEqual(words, ['decided switch', 'expect call', 'expect voice']);
});

test('a reply lost to a settling error is read once, late; one lost to a switch is never read', () => {
  for (const [by, late] of [['error', 1], ['switch', 0]] as const) {
    let reads = 0;
    const ledger = new ReadingLedger({ timers: { set: () => 1, clear() {} }, idleMs: 10, write() {} });
    ledger.connect({ overdue: () => 'read', readLate: () => { reads++; return 1; } });
    const reading = { expect: (id: string, job: Omit<ReadingJob, 'replyId' | 'inCall'>, noted?: ReadingCancelBy) => ledger.expect(id, { ...job, inCall: false }, noted), notHanded: (cause: ReadingCancelBy, id?: string) => ledger.notHanded(cause, id), cancelled: (id: string, cause: ReadingCancelBy) => ledger.cancelled(id, cause) };
    leaveSpokenReply({ settings: () => ({ voice: { enabled: true } }), reading }, { sender: 1, scope: 's', replyId: 'r', text: '我在这儿呢。' }, false, by);
    assert.equal(reads, late, by);
  }
});

test('a reply read as it streamed: stopped or switched is never read whole late, an error still is, and what has sounded keeps its records', () => {
  for (const [by, sounded, late, rows] of [['newer-line', false, 0, ['newer-line']], ['switch', false, 0, ['switch']], ['error', false, 1, []],
    ['newer-line', true, 0, []], ['switch', true, 0, []]] as const) {
    let reads = 0; const written: string[] = [], timers: (() => void)[] = [];
    const ledger = new ReadingLedger({ timers: { set: callback => timers.push(callback), clear: handle => { timers[(handle as number) - 1] = () => {}; } }, idleMs: 10, write: cause => { written.push(cause); } });
    ledger.connect({ overdue: () => 'read', readLate: () => { reads++; return 1; } });
    const reading = { expect: (id: string, job: Omit<ReadingJob, 'replyId' | 'inCall'>, noted?: ReadingCancelBy) => ledger.expect(id, { ...job, inCall: true }, noted),
      notHanded: (cause: ReadingCancelBy, id?: string) => ledger.notHanded(cause, id), cancelled: (id: string, cause: ReadingCancelBy) => ledger.cancelled(id, cause) };
    if (sounded) { ledger.asked('r'); ledger.heard('r'); }
    leaveSpokenReply({ settings: () => ({ voice: { enabled: true } }), reading }, { sender: 1, scope: 's', replyId: 'r', text: '我在这儿呢。' }, true, by);
    if (sounded) assert.equal(ledger.recorded('r'), true, by + ': the record of what sounded still counts');
    for (let index = 0; index < timers.length && index < 8; index++) timers[index]!();
    assert.equal(reads, late, by);
    if (by !== 'error') assert.deepEqual(written, rows, by);
    if (by !== 'error') assert.equal(ledger.waiting, 0, by);
  }
});
