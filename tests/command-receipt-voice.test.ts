// The receipt of a small control said in chat is read like any reply of hers (docs/claude/2026-12-23-command-receipt-voice.md). The turn
// used to end without beginning a reading, so the host refused it in every voice. A voice that bills by the character is left out until
// agreed. The world is tests/helpers/receipt-voice-world.ts (the real chat turn, host and window queue; nothing paid is called).
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND, PROVIDERS, WINDOW, receiptWorld, type ReceiptWorldOptions } from './helpers/receipt-voice-world';
import { ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { COMMAND_UNCONFIRMED_LINE } from '../electron/settings/command-turn';
import { voicedReceiptTurn, type ReceiptVoicePorts } from '../electron/voice/receipt-voice';
import { COMMAND_RECEIPT_VOICE_KNOBS } from '../shared/voice';

const FREE = ['instrument', 'system'] as const, BILLED = ['bailian', 'fish'] as const;
const once = (w: ReturnType<typeof receiptWorld>, id: string, label: string) => {
  assert.deepEqual(w.errors, [], label);
  assert.ok(w.shown(id), `${label}: the words are there`);
  assert.equal(w.read.join(''), w.shown(id), `${label}: read once, all of it`);
};
const unread = (w: ReturnType<typeof receiptWorld>, id: string, label: string) => {
  assert.deepEqual(w.errors, [], `${label}: nothing is reported`);
  assert.deepEqual(w.events, [], `${label}: no speech event`);
  assert.ok(w.shown(id), `${label}: the words are there`);
  assert.deepEqual([w.read, w.synthesized], [[], []], label);
};

test('as it ships the switch is off: a receipt does not spend money (turning it on is a decision about money: change this line with the knob)', () => {
  assert.equal(COMMAND_RECEIPT_VOICE_KNOBS.paidVoice, false);
});

test('her instrument voice and the system voice read the receipt once, whether the window asks at the first words or at the end', async () => {
  for (const provider of FREE) for (const early of [false, true]) {
    const w = receiptWorld({ provider });
    await w.say('r1', COMMAND, early);
    once(w, 'r1', `${provider} ${early ? 'early' : 'late'}`);
    assert.deepEqual(w.ledger.map(row => [row[0], row[1], (row[2] as { how: string }).how, row[3]]), [['expect', 'r1', 'typed', undefined]], 'the reading ledger expects it');
  }
});

test('a voice that bills by the character, not agreed: the words only, nothing synthesized, no other voice, nothing reported', async () => {
  for (const provider of BILLED) for (const early of [false, true]) {
    const w = receiptWorld({ provider });
    await w.say('r1', COMMAND, early);
    unread(w, 'r1', `${provider} ${early ? 'early' : 'late'}`);
    assert.deepEqual(w.ledger, [], 'no late reading is owed');
    assert.deepEqual([w.plan.busy, w.plan.identity()], [false, null], 'nothing is left waiting for her voice');
    assert.equal(await w.host.ready(WINDOW, 'r1'), false, 'the bubble is not kept waiting');
  }
  // A window that never asks (she is hidden): nothing stays held for it either, so a later stop has no reading to name.
  const hidden = receiptWorld({ provider: 'fish' });
  hidden.chat.send('r1', COMMAND, WINDOW);
  for (let i = 0; i < 400 && !hidden.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(hidden.shown('r1'));
  assert.deepEqual([hidden.plan.busy, hidden.plan.identity()], [false, null]);
});

test('a cloud voice with no key is read by her instrument voice: that one is free', async () => {
  for (const provider of BILLED) {
    const w = receiptWorld({ provider, noKey: true });
    await w.say('r1');
    once(w, 'r1', provider);
    assert.deepEqual(w.synthesized, []);
  }
});

test('agreed to: the cloud voice reads it once, with how she feels now', async () => {
  for (const provider of BILLED) for (const early of [false, true]) {
    const w = receiptWorld({ provider, paid: true });
    await w.say('r1', COMMAND, early);
    once(w, 'r1', provider);
    assert.deepEqual(w.synthesized.map(row => [row.provider, row.text]), [[provider, w.shown('r1')]]);
    assert.equal(w.synthesized[0].voice, 'v-c1');
  }
  const moods: (string | undefined)[] = [];
  for (const feels of ['happy', 'upset', 'calm']) {
    const w = receiptWorld({ provider: 'fish', paid: true, feels });
    await w.say('r1');
    moods.push(w.synthesized[0]?.mood);
  }
  assert.deepEqual(moods, ['happy', 'firm', 'calm'], 'the same receipt in three moods');
});

test('somebody else on the full-screen stage: her reading, her voice; in a call: the ledger knows it is a call', async () => {
  const stage = receiptWorld({ provider: 'fish', paid: true, stage: true });
  await stage.say('r1');
  once(stage, 'r1', 'stage');
  assert.equal(stage.styles.ownerOf('r1'), 'guest');
  assert.equal(stage.synthesized[0].voice, 'v-guest');
  const call = receiptWorld({ provider: 'instrument', inCall: true });
  await call.say('r1');
  once(call, 'r1', 'call');
  assert.equal((call.ledger[0][2] as { inCall: boolean }).inCall, true);
});

test('a control that could not be judged: her line about that is read too', async () => {
  const w = receiptWorld({ provider: 'system', unconfirmed: true });
  await w.say('r1');
  assert.equal(w.shown('r1'), COMMAND_UNCONFIRMED_LINE);
  once(w, 'r1', 'unconfirmed');
});

test('read-aloud off, and a readout control (「全身取景」): nothing is begun; the readout control leaves the reading before it alone', async () => {
  // no-pet-ok: the action id's own name (pet.frame)
  for (const [label, options, text] of [['off', { provider: 'instrument', voiceOff: true }, COMMAND], ['a readout control', { provider: 'instrument', did: { actionId: 'pet.frame', value: 'full' } }, '全身取景']] as [string, ReceiptWorldOptions, string][]) {
    const w = receiptWorld(options);
    w.styles.begin(WINDOW, 'earlier', 'scope-earlier');
    w.plan.record(WINDOW, 'earlier', 'scope-earlier', '上一句还在读。');
    w.chat.send('r1', text, WINDOW); // the window of a readout control, or with read-aloud off, never asks for her voice
    for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
    assert.ok(w.shown('r1'), label);
    assert.deepEqual([w.plan.identity()?.id, w.ledger], [label === 'off' ? undefined : 'earlier', []], label); // any other new line of yours ends the one before
  }
});

test('you stop it while it is being finished: it is not read', async () => {
  let done: () => void = () => {};
  const w = receiptWorld({ provider: 'fish', paid: true, finishing: new Promise<void>(resolve => { done = resolve; }) });
  w.chat.send('r1', COMMAND, WINDOW);
  for (let i = 0; i < 400 && !w.shown('r1'); i++) await new Promise(resolve => setImmediate(resolve));
  w.chat.cancel(WINDOW, 'r1');
  done();
  for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
  await w.speak('r1');
  assert.deepEqual([w.read, w.synthesized, w.ledger], [[], [], []]);
});

test('her voice is changed to a paid one after the receipt was begun: not one synthesis, and it is not read late either', async () => {
  const w = receiptWorld({ provider: 'instrument' });
  w.chat.send('r1', COMMAND, WINDOW);
  for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
  const scope = w.host.speechScope();
  w.settings.provider = 'fish';
  assert.throws(() => w.styles.resolveStyle(WINDOW, 'r1', scope), /尚未就绪/);
  assert.equal(w.late('r1', scope), null);
  await w.host.synthesize(WINDOW, 't_9', w.shown('r1'), { replyId: 'r1' }).catch(() => {});
  assert.deepEqual(w.synthesized, []);
  w.settings.provider = 'system';
  assert.equal(w.late('r1', scope), WINDOW, 'a free voice again: read late as any reply');
});

test('a refused sentence settles no voice: her voice back to a free one, the page still asking the cloud, nothing is made', async () => {
  for (const billed of BILLED) {
    const w = receiptWorld({ provider: 'instrument' });
    w.chat.send('r1', COMMAND, WINDOW);
    for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
    const piece = await w.host.next(WINDOW, 'r1');
    w.settings.provider = billed;
    assert.throws(() => w.host.config(WINDOW, { replyId: 'r1' }));
    w.settings.provider = 'instrument';
    assert.equal(w.host.config(WINDOW, { replyId: 'r1' }).provider, 'instrument', billed);
    await w.host.synthesize(WINDOW, 't_9', piece!.text, piece!.context).catch(() => {});
    assert.deepEqual(w.synthesized.filter(row => row.provider === billed), []);
  }
});

test('begun again for a late reading, the receipt is still asked at every sentence', () => {
  let free = true;
  const styles = new ReplySpeechStyles(), calm = { context: 'neutral', primary: 'calm', gesture: 'none' } as const;
  styles.begin(WINDOW, 'r1', 'scope', undefined, () => free);
  styles.begin(WINDOW, 'own', 'scope'); // another line took her voice
  styles.begin(WINDOW, 'r1', 'scope'); // the late reading knows nothing of the money
  styles.complete(WINDOW, 'r1', 'scope', calm, { instruction: '', emotion: 'custom' });
  assert.equal(styles.resolveStyle(WINDOW, 'r1', 'scope').emotion, 'custom');
  free = false;
  assert.throws(() => styles.resolveStyle(WINDOW, 'r1', 'scope'));
  assert.deepEqual([styles.refused('r1'), styles.refused('own')], [true, false]);
});

test('however many readings came since, a receipt that may not spend money is not begun again, and a reply that may be is', async () => {
  const styles = new ReplySpeechStyles();
  styles.begin(WINDOW, 'receipt', 'scope', undefined, () => false);
  for (let i = 0; i < 1000; i++) {
    styles.begin(WINDOW, `newer-${i}`, 'scope', undefined, i % 2 ? () => true : undefined);
    assert.deepEqual([styles.refused('receipt'), styles.refused(`newer-${i}`), styles.refused(`newer-${Math.max(0, i - 60)}`)], [true, false, false], `after ${i + 1}`);
  }
  for (const provider of ['bailian', 'fish'] as const) for (const between of [0, 70, 1000]) {
    const w = receiptWorld({ provider }), scope = w.host.speechScope();
    await w.say('r1');
    for (let i = 0; i < between; i++) w.styles.begin(WINDOW, `newer-${i}`, scope, undefined, () => true);
    assert.equal(w.late('r1', scope), null, `${provider}, ${between} later: not read late`);
    await w.speak('r1');
    assert.deepEqual(w.synthesized, [], `${provider}, ${between} later: nothing is made`);
    w.styles.begin(WINDOW, 'reply', scope); w.styles.begin(WINDOW, 'another', scope); // an ordinary reply that lost her voice before it was read
    assert.equal(w.late('reply', scope), WINDOW, `${provider}, ${between} later: an ordinary reply still is`);
    await w.speak('reply');
    assert.ok(w.synthesized.length > 0, provider);
  }
});

// The order that used to lose the gate (DeepSeek c628 finding 9): the receipt is begun, newer readings push it out of the list while its turn
// is still being finished, her voice is changed to a paid one, and then the finished turn is handed to the ledger, which says it may be read late.
test('pushed out before its turn was finished, the receipt is not listed again as one nobody began: not one synthesis', async () => {
  for (const billed of BILLED) {
    let done: () => void = () => {};
    const w = receiptWorld({ provider: 'instrument', finishing: new Promise<void>(resolve => { done = resolve; }) });
    w.chat.send('r1', COMMAND, WINDOW);
    for (let i = 0; i < 400 && !w.shown('r1'); i++) await new Promise(resolve => setImmediate(resolve));
    const scope = w.host.speechScope();
    for (let i = 0; i < 300; i++) w.styles.begin(WINDOW, `newer-${i}`, scope);
    w.settings.provider = billed;
    done();
    for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
    w.expected('r1');
    assert.equal(w.styles.refused('r1'), true, billed);
    assert.equal(w.late('r1', scope), null, `${billed}: not read late`);
    await w.speak('r1');
    assert.deepEqual(w.synthesized, [], billed);
    w.expected('spoken-never-begun'); // a spoken reply whose mood could not be read: still listed, still read late
    assert.equal(w.late('spoken-never-begun', scope), WINDOW, billed);
  }
});

test('somebody else\'s reading that was pushed out is not listed again as hers', () => {
  const styles = new ReplySpeechStyles();
  styles.begin(WINDOW, 'guest-line', 'scope', 'guest');
  styles.begin(WINDOW, 'plain', 'scope');
  for (let i = 0; i < 256; i++) styles.begin(WINDOW, `newer-${i}`, 'scope');
  styles.expected('guest-line'); styles.expected('plain');
  assert.deepEqual([styles.known('guest-line'), styles.refused('guest-line')], [false, true], 'nobody knows whose it was: not read in another voice');
  assert.equal(styles.refused('plain'), false, 'one that carried nothing may be listed again');
});

test('a reply nobody began is still reported to the window, not passed over in silence', async () => {
  const w = receiptWorld({ provider: 'instrument' });
  await assert.rejects(w.host.next(WINDOW, 'never-begun'));
});

test('you ask her to stop reading, with a picture: the answer to that is not read, in no voice, and nothing is reported', async () => {
  for (const provider of PROVIDERS) for (const paid of [false, true]) {
    const w = receiptWorld({ provider, paid, picture: true, did: { actionId: 'voice.stop-readout', value: 1 } });
    await w.say('r1', '停止朗读');
    unread(w, 'r1', `${provider} ${paid}`);
    assert.deepEqual([w.ledger, w.host.busy()], [[], false], provider);
  }
});

test('read-aloud is turned on while the answer is on its way: nothing is reported', async () => {
  const w = receiptWorld({ provider: 'instrument', voiceOff: true });
  w.chat.send('r1', COMMAND, WINDOW);
  for (let i = 0; i < 400 && !w.chat.settled('r1'); i++) await new Promise(resolve => setImmediate(resolve));
  w.settings.enabled = true;
  await w.speak('r1');
  assert.deepEqual([w.errors, w.read, w.host.busy()], [[], [], false]);
});

test('every provider: the words are the same, with or without her voice', async () => {
  const shown = new Set<string>();
  for (const provider of PROVIDERS) { const w = receiptWorld({ provider }); await w.say('r1'); shown.add(w.shown('r1')); }
  assert.equal(shown.size, 1);
});

test('a turn that did not complete is dropped; a voice that cannot be begun leaves the words', async () => {
  const calls: string[] = [];
  const ports: ReceiptVoicePorts = { sender: 1, replyId: 'r', provider: () => 'instrument', paidVoice: () => false, begin: () => 'scope',
    plan: { beginCommit: () => ({}), append: () => {}, record: () => true, next: () => null }, streamed: { mode: 'sentence' },
    give: () => { calls.push('give'); }, drop: () => { calls.push('drop'); } };
  const said: string[] = [], turn = { push: (_type: 'delta', text: string) => { said.push(text); }, finish: async (_status: string) => {} };
  const stale = voicedReceiptTurn(turn, ports, new AbortController().signal);
  stale.push('delta', '好了。'); await stale.finish('stopped');
  assert.deepEqual(calls, ['drop']);
  const broken = voicedReceiptTurn(turn, { ...ports, begin: () => { throw new Error('switching'); } }, new AbortController().signal);
  broken.push('delta', '好了。'); await broken.finish('complete');
  assert.deepEqual([said, calls], [['好了。', '好了。'], ['drop']]);
  // Who would read it cannot be told: not one that may bill.
  const begun: boolean[] = [];
  const unknown = voicedReceiptTurn(turn, { ...ports, provider: () => { throw new Error('her card is gone'); }, begin: live => { begun.push(live()); return 'scope'; } }, new AbortController().signal);
  unknown.push('delta', '好了。'); await unknown.finish('complete');
  assert.deepEqual([begun, calls], [[false], ['drop']]);
});
