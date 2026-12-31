/**
 * Hung up within the second after her voice began (docs/claude/2026-12-26-call-onset.md): her reply is written in full, her voice has begun
 * it, nobody asked for more. It was said: archived once, and the user's line does not come back to the input box.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { callWorld, until, CALL_TEST, type CallWorld } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const tick = () => new Promise(resolve => setImmediate(resolve));
const drafts = (w: CallWorld) => w.events.filter(event => event.type === 'draft');
/** In the app: the microphone closes (`revoke`), then the call's own state is cleared (VoiceCallController.stop, `publish`). */
const hangUp = async (w: CallWorld) => { w.host.revoke('voice-off'); w.addOn.clear(); await w.host.drain(); await tick(); };

test('hung up just after her voice began: the reply stands, archived once and whole, and the line is not given back', CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say('今天好累');
    await until(() => w.completed.length === 1, 'written in full');
    const [reply] = w.starts();
    w.begins(reply!); await tick();
    await hangUp(w);
    assert.equal(w.terminal(reply!)?.complete, true, 'the window keeps her reply as a whole one');
    assert.deepEqual(drafts(w), []);
    const records = w.records();
    assert.equal(records.length, 1);
    assert.deepEqual(records[0].messages.map((message: { role: string; status: string }) => message.role + ' ' + message.status), ['user complete', 'assistant complete']);
    assert.deepEqual(w.rewards, ['chat', 'appraisal'], 'counted once');
  });
});

test('hung up before a sound of hers, or once a word of the user asked for more: nothing of that reply was said, the line comes back', CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say('今天好累');
    await until(() => w.completed.length === 1, 'written in full'); await tick();
    await hangUp(w);
    assert.equal(drafts(w).length, 1, 'silent: as before');
    assert.notEqual(w.terminal(w.starts()[0]!)?.complete, true);
    assert.deepEqual(w.rewards, ['chat']);
  });
  await callWorld(async w => {
    await w.say('我真的不想');
    await until(() => w.completed.length === 1, 'written in full');
    const [reply] = w.starts();
    w.begins(reply!); w.addOn.onWay('sure'); w.addOn.clip(w.addOn.mark({ sure: true }, '')); assert.equal(w.addOn.request(reply!), true);
    await hangUp(w);
    assert.notEqual(w.terminal(reply!)?.complete, true, 'the user went on: her reply is not a whole one');
  });
});

for (const heard of [true, false]) test(`hung up while she is still writing: ${heard ? 'you had heard her begin, so the line stands in the chat' : 'not a sound yet, so the line comes back'}`, CALL_TEST, async () => {
  await callWorld(async w => {
    let on = true;
    w.host.ports.call = { on: () => on, moved() {} };
    await w.say('#hold:h 今天好累');
    await until(() => w.events.some(event => event.type === 'delta'), 'half written');
    const [reply] = w.starts();
    if (heard) { w.begins(reply!); await tick(); }
    on = false; // VoiceCallController clears its state before closing the microphone.
    await hangUp(w);
    assert.equal(w.completed.length, 0, 'never finished');
    assert.equal(drafts(w).length > 0, !heard);
    if (!heard) assert.equal(drafts(w)[0].callEnded, true, 'only the return on hang-up is ordinary');
  });
});

test('closing ordinary voice input or stopping generation does not mark a draft as a hang-up', CALL_TEST, async () => {
  for (const inCall of [false, true]) await callWorld(async w => {
    w.host.ports.call = { on: () => inCall, moved() {} };
    await w.say('#hold:h 今天好累');
    await until(() => w.events.some(event => event.type === 'delta'), 'half written');
    w.host.revoke(inCall ? 'stop-generation' : 'voice-off');
    w.addOn.clear(); await w.host.drain(); await tick();
    assert.equal(drafts(w).length, 1);
    assert.equal(drafts(w)[0].callEnded, undefined);
  });
});

// 2026-12-30 (docs/claude/2026-12-30-says-true.md): the sound device was asleep, so her words stopped waiting for her voice and stood in front of the user.
for (const written of ['in full', 'half']) test(`hung up before a sound of hers, but her reply (${written}) could be read: it answered, the line is not given back`, CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say(written === 'half' ? '#hold:h 今天好累' : '今天好累');
    await until(() => written === 'half' ? w.events.some(event => event.type === 'delta') : w.completed.length === 1, 'written ' + written);
    const [reply] = w.starts();
    w.addOn.readable(reply!); await tick();
    assert.equal(w.addOn.open(reply!), true, 'her voice has not begun: a line now still joins the first one');
    await hangUp(w);
    assert.deepEqual(drafts(w), []);
    if (written === 'in full') { assert.equal(w.terminal(reply!)?.complete, true); assert.equal(w.records().length, 1); assert.deepEqual(w.rewards, ['chat', 'appraisal'], 'counted once'); }
  });
});

test('her words could be read, but the user asked for more (or nothing was written yet): the line comes back as before', CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say('我真的不想');
    await until(() => w.completed.length === 1, 'written in full');
    const [reply] = w.starts();
    w.addOn.readable(reply!); assert.equal(w.addOn.request(reply!), true);
    assert.equal(w.addOn.unsaid(reply!), true);
    await hangUp(w);
    assert.notEqual(w.terminal(reply!)?.complete, true);
  });
  await callWorld(async w => {
    w.addOn.readable('nobody'); assert.equal(w.addOn.said('nobody'), false, 'a reply this window does not know changes nothing');
    await w.say('#wait:w 今天好累');
    await until(() => w.starts().length === 1, 'started');
    w.addOn.readable(w.starts()[0]!);
    await hangUp(w);
    assert.equal(drafts(w).length, 1, 'not a word of hers: nothing was answered');
  });
});
