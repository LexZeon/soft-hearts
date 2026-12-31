// I-298 (换人物照旧不挂): a call goes on when her character changes. docs/claude/2026-12-21-call-survives-switch.md.
// The host's half runs the real voice host, call host and companion (tests/helpers/call-switch-world.ts); the window's half the real MediaInput;
// the whole app is in tests/call-end-reason.test.ts (the stand-in app switches in a call).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MediaInput } from '../src/senses/MediaInput';
import { VoiceBindings } from '../src/senses/voice-bindings';
import { RefillGate } from '../src/brain/refill-gate';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { callWorld, HERS, until } from './helpers/call-switch-world';

test('a switch keeps the call and its microphone; the next sentence is hers, with her own persona', async () => {
  await callWorld(async c => {
    await c.start();
    const old = c.session();
    await c.switchTo('b')();
    assert.equal(c.call.on, true); assert.equal(c.w.off, 0, 'the microphone was never closed'); assert.equal(c.w.mic, true);
    assert.ok(c.ended.every(reason => reason === null), 'no end was told to the windows');
    assert.notEqual(c.session(), old);
    await c.told('你好呀');
    await until(() => c.asked.length === 1, 'her turn');
    assert.equal(c.asked[0].scope, 'b'); assert.equal(c.asked[0].persona, 'persona of b'); assert.equal(c.asked[0].text, '你好呀');
    assert.deepEqual(c.drafts(), []);
  });
});

test('the first sentence to the one who came may be thought ahead too (I-257, c622 finding 13): from when she is there, not before', async () => {
  await callWorld(async c => {
    await c.start();
    assert.ok(c.host.idle(HERS), 'before the switch');
    const done = c.switchTo('b');
    assert.equal(c.host.idle(HERS), null, 'nobody is there yet');
    await done();
    assert.equal(c.host.idle(HERS)?.binding.captureSessionId, c.session(), 'the first sentence belongs to this capture');
    c.w.her.voice = true; assert.equal(c.host.idle(HERS), null); c.w.her.voice = false;
    c.holdReplies(true); await c.told('你好呀'); await until(() => c.replies.length === 1);
    assert.equal(c.host.idle(HERS), null, 'she is answering');
    assert.equal(c.asked[0].scope, 'b');
  });
});

test('she is speaking: her reply stops, nothing of it is told to the one who comes, and what she had begun to answer is no draft', async () => {
  await callWorld(async c => {
    await c.start(); c.holdReplies(true);
    await c.told('讲个故事吧');
    await until(() => c.replies.length === 1, 'reply');
    c.replies[0].emit('从前有一座山，');
    const reply = [...c.pending.keys()][0];
    c.call.noteSpeech(reply); c.call.bargeIn(HERS, reply, '等一下');
    const stops = c.w.stops, done = c.switchTo('b');
    assert.ok(c.w.stops > stops, 'her voice was stopped at once');
    await until(() => c.pending.size === 0, 'her turn ended');
    assert.equal(c.aborted.length, 1);
    await done(); c.holdReplies(false);
    await c.told('你是谁呀');
    await until(() => c.asked.length === 2, 'the next turn');
    assert.equal(c.asked[1].scope, 'b');
    assert.ok(!c.asked[1].prompt.includes('old words') && !c.asked[1].prompt.includes('等一下'), 'where the other one was cut is not hers to know');
    assert.deepEqual(c.drafts(), []);
  });
});

test('words on their way at the switch go to nobody and are not lost: recognized to the end, one draft, told when the switch has settled', async () => {
  await callWorld(async c => {
    await c.start();
    c.say(); c.say(); // one being recognized, one behind it
    await until(() => c.clips.length === 1, 'recognition');
    const done = c.switchTo('b');
    assert.equal(c.clips[0].signal.aborted, false);
    c.clips[0].settle('我今天好累');
    await until(() => c.clips.length === 2, 'the one behind it'); c.clips[1].settle('想早点睡');
    await until(() => c.heard.length === 2);
    assert.deepEqual(c.drafts(), [], 'the windows still clear their chat');
    await done();
    assert.deepEqual(c.drafts(), ['我今天好累\n想早点睡']);
    await c.told('晚安');
    await until(() => c.asked.length === 1);
    assert.equal(c.asked[0].text, '晚安'); assert.deepEqual(c.rows(), ['晚安']);
  });
});

test('a sentence handed over but not answered yet comes back as a draft, once', async () => {
  await callWorld(async c => {
    await c.start(); c.holdReplies(true);
    await c.told('你在干嘛');
    await until(() => c.replies.length === 1);
    await c.switchTo('b')();
    assert.deepEqual(c.drafts(), ['你在干嘛']);
  });
});

test('the sentence going on at the switch still ends in the old capture: a draft, or nothing when it was only her voice in the room', async () => {
  await callWorld(async c => {
    await c.start(); c.w.her = { voice: true, text: '今天的月亮特别圆特别亮' };
    const old = c.session();
    await c.switchTo('b')();
    assert.equal(c.late(old).state, 'queued'); await until(() => c.clips.length === 1);
    c.clips[0].settle('今天的月亮特别圆');
    assert.equal(c.late(old).state, 'queued'); await until(() => c.clips.length === 2);
    c.clips[1].settle('我刚才想说的是明天');
    await until(() => c.drafts().length === 1);
    assert.deepEqual(c.drafts(), ['我刚才想说的是明天']);
    assert.equal(c.asked.length, 0); assert.equal(c.call.turnNote(null), '', 'it did not interrupt the one who is there');
    const toB = c.session(); await c.switchTo('c')();
    c.late(old); c.late(old); assert.deepEqual(c.late(old), { state: 'rejected', reason: 'overflow' });
    assert.equal(c.host.handover.submit(8, { captureSessionId: toB, captureSeq: 1, wav: c.wav() }).state, 'rejected', 'another window');
  });
});

test('her model takes seconds: what is said meanwhile is recognized, waits, and reaches her once she is there', async () => {
  await callWorld(async c => {
    await c.start();
    const done = c.switchTo('b');
    await c.told('你来啦'); await c.told('等你好久了');
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(c.asked.length, 0); assert.deepEqual(c.rows(), [], 'the windows still show the one before');
    await done();
    await until(() => c.asked.length >= 1 && c.pending.size === 0);
    assert.ok(c.asked.every(turn => turn.scope === 'b'));
    assert.equal(c.asked.map(turn => turn.text).join('\n'), '你来啦\n等你好久了');
    assert.equal(c.rows()[0], '你来啦');
  });
});

test('two quick switches, and a switch that fails: nothing said for one goes to another', async () => {
  await callWorld(async c => {
    await c.start();
    const toB = c.switchTo('b');
    await c.told('你好小乙');
    const first = toB(); await first;
    const toC = c.switchTo('c');
    await toC();
    await until(() => c.pending.size === 0);
    assert.ok(c.asked.every(turn => turn.scope === 'b' || turn.text !== '你好小乙'));
    assert.ok(c.drafts().includes('你好小乙') || c.asked.some(turn => turn.scope === 'b'));
    const failing = c.switchTo('d');
    await c.told('你好小丁');
    await new Promise(resolve => setTimeout(resolve, 20));
    await failing(false);
    assert.equal(c.call.on, true);
    assert.equal(c.drafts().at(-1), '你好小丁');
    await c.told('还是你呀');
    await until(() => c.asked.at(-1)?.text === '还是你呀');
    assert.equal(c.asked.at(-1)!.scope, 'c'); assert.ok(!c.asked.some(turn => turn.text.includes('小丁')));
  });
});

test('switches inside one another are one: she is there only when the outer one has settled', async () => {
  await callWorld(async c => {
    await c.start();
    const outer = c.host.handover.hold(), done = c.switchTo('b');
    await done(); await c.told('在吗');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(c.asked.length, 0);
    outer(); outer();
    await until(() => c.asked.length === 1);
    assert.equal(c.host.handover.switching, false);
  });
});

test('hanging up closes the microphone at once, in the middle of a switch too: nothing more is heard, sent or opened again', async () => {
  await callWorld(async c => {
    await c.start();
    const old = c.session();
    c.say(); await until(() => c.clips.length === 1);
    const done = c.switchTo('b');
    c.say();
    await c.call.set(HERS, false);
    assert.equal(c.w.mic, false); assert.equal(c.w.off, 1); assert.equal(c.host.capture, undefined);
    assert.ok(c.clips.every(clip => clip.signal.aborted), 'the audio still on its way is dropped');
    assert.equal(c.late(old).state, 'rejected');
    await done();
    assert.equal(c.host.capture, undefined); assert.equal(c.w.mic, false); assert.equal(c.asked.length, 0); assert.equal(c.call.on, false);
  });
});

test('voice input that was on before the call goes with the character who left: hanging up after a switch closes it; without a switch it stays', async () => {
  await callWorld(async c => {
    await c.start(); await c.switchTo('b')(); await c.call.set(HERS, false);
    assert.equal(c.w.mic, false);
  }, { voiceBefore: true });
  await callWorld(async c => {
    await c.start(); await c.call.set(HERS, false);
    assert.equal(c.w.mic, true);
  }, { voiceBefore: true });
});

test('the silence limit goes on over a switch: it neither starts again nor stops', async () => {
  await callWorld(async c => {
    await c.start();
    c.w.now = 4 * 60_000; await c.switchTo('b')();
    c.w.now = 5 * 60_000 - 1; c.call.check(); assert.equal(c.call.on, true);
    c.w.now = 5 * 60_000; c.call.check(); assert.equal(c.call.view().ended, 'silence');
  }, { hangUpMs: 5 * 60_000 });
});

test('someone else on the full screen is talking: her first turn waits for the chat instead of ending the call', async () => {
  await callWorld(async c => {
    await c.start(); await c.switchTo('b')();
    c.w.otherChat = true;
    await c.told('你说呢');
    await new Promise(resolve => setTimeout(resolve, 60)); // pause-ok: nothing is asked while the other chat runs
    assert.equal(c.call.on, true); assert.equal(c.asked.length, 0);
    c.w.otherChat = false;
    await until(() => c.asked.length === 1);
  });
});

test('what a switch gave back, sent in the call, is a line said now to the one who is there: the call goes on, one turn, one row', async () => {
  await callWorld(async c => {
    await c.start();
    c.say(); await until(() => c.clips.length === 1);
    await c.switchTo('b')(); c.clips[0].settle('周末想去海边'); await until(() => c.drafts().length === 1);
    c.w.now = 60_000;
    assert.equal(c.host.say(7, c.session(), '周末想去海边'), true);
    await until(() => c.asked.length === 1 && c.pending.size === 0);
    assert.equal(c.asked[0].scope, 'b'); assert.equal(c.asked[0].text, '周末想去海边'); assert.deepEqual(c.rows(), ['周末想去海边']);
    await until(() => !c.host.busy, 'settled');
    assert.equal(c.call.on, true); assert.equal(c.w.off, 0);
    await c.told('好不好'); await until(() => c.asked.length === 2); assert.equal(c.asked[1].text, '好不好');
  });
});

test('it stops her voice as a spoken line does, joins her unfinished reply, and waits for the one who is on her way', async () => {
  await callWorld(async c => {
    await c.start(); c.holdReplies(true);
    await c.told('讲个故事吧'); await until(() => c.replies.length === 1);
    c.replies[0].emit('从前有一座山，'); c.w.her = { voice: true, text: '从前有一座山' };
    const reply = [...c.pending.keys()][0], stops = c.w.stops; c.call.noteSpeech(reply);
    assert.equal(c.host.say(7, c.session(), '从前有一座山'), true, 'her own words are no echo when the user sends them');
    assert.ok(c.w.stops > stops); assert.equal(c.call.on, true); assert.ok(c.call.turnNote(null).includes('从前有一座山'));
    c.release(); await until(() => c.asked.length === 2 && c.pending.size === 0);
  });
  await callWorld(async c => {
    await c.start();
    const done = c.switchTo('b'); assert.equal(c.host.say(7, c.session(), '你来啦'), true);
    await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(c.asked.length, 0);
    await done(); await until(() => c.asked.length === 1); assert.equal(c.asked[0].scope, 'b');
  });
});

test('only this call takes it: not another window, an old capture, no call, or an empty or oversized line', async () => {
  await callWorld(async c => {
    await c.start(); const old = c.session(); await c.switchTo('b')();
    c.w.her = { voice: true, text: '从前有一座山' }; const over = c.w.overHer;
    for (const [sender, session, text] of [[8, c.session(), '你好'], [7, old, '你好'], [7, c.session(), '  '], [7, c.session(), 'x'.repeat(4001)], [7, c.session(), { say: 1 }]] as [number, string, string][])
      assert.equal(c.host.say(sender, session, text), false);
    assert.equal(c.w.overHer, over, 'and nobody is told she was talked over'); c.w.her = { voice: false, text: '' };
    await c.call.set(HERS, false); assert.equal(c.host.say(7, c.session(), '你好'), false);
    c.w.mic = true; const plain = c.host.open(7, HERS); assert.equal(c.host.say(7, plain.captureSessionId, '你好'), false, 'voice input without a call');
    assert.equal(c.asked.length, 0); assert.deepEqual(c.rows(), []);
  });
});

test('no capture can be opened for her: the call ends, the microphone closes, and it says why', async () => {
  await callWorld(async c => {
    await c.start();
    (c.host.pipeline as unknown as { open(): never }).open = () => { throw Error('no'); };
    c.host.changing()();
    assert.equal(c.w.mic, false); assert.equal(c.call.view().ended, 'character');
  });
});

test('outside a call a switch hands nothing over', async () => {
  await callWorld(async c => {
    c.w.mic = true; const binding = c.host.open(7, HERS);
    c.host.changing()();
    assert.equal(c.host.capture?.binding.captureSessionId, binding.captureSessionId);
    assert.ok(!c.events.some(event => event.type === 'revoked'));
  });
});

// ---------------------------------------------------------------- the window's microphone

async function micWindow(run: (m: ReturnType<typeof build>) => Promise<void>) {
  const g = globalThis as Record<string, unknown>, before = g.window;
  const m = build(); g.window = { desktop: m.desktop };
  try { await run(m); } finally { m.input.dispose(); g.window = before; }
}
function build() {
  const sent: string[] = [], signals: string[] = [], errors: string[] = [];
  let opens = 0, hostKnows = true;
  const desktop = { openVoiceCapture: async () => ({ captureSessionId: 'one', epoch: 'e1' }), noteJournalFact: async () => undefined,
    submitVoicePcm: async (value: { captureSessionId: string; captureSeq: number }) => { if (!hostKnows) throw Error('语音输入上下文已改变。'); sent.push(`${value.captureSessionId}#${value.captureSeq}`); return { state: 'queued', groupId: 'g', segmentId: 's', captureSeq: value.captureSeq }; },
    signalVoiceCapture: async (id: string, signal: string) => { signals.push(`${id}:${signal}`); return hostKnows; } };
  const openVoiceCapture = desktop.openVoiceCapture; desktop.openVoiceCapture = async () => { opens++; return openVoiceCapture(); };
  const input = new MediaInput({ windowKind: HERS, onTranscript() {}, onError: (message: string) => { errors.push(message); } } as never);
  const on = { voiceInput: true, voiceOwner: HERS, screenSharing: false, cameraSharing: false, cameraOwner: null } as never;
  const chunk = (level: number, count: number) => { for (let i = 0; i < count; i++) input.pushVoicePcm(new Float32Array(1600).fill(level), 16000); };
  return { desktop, sent, signals, errors, input, opens: () => opens, forget: () => { hostKnows = false; }, remember: () => { hostKnows = true; },
    start: async () => { await input.applyRuntime(on); input.setCall(VOICE_CALL_KNOBS); }, talk: (chunks: number) => chunk(0.2, chunks), quiet: (chunks = 12) => chunk(0, chunks),
    move: (epoch: string, id: string) => input.receiveVoiceMove({ type: 'revoked', owner: HERS, epoch, next: { captureSessionId: id, epoch: 'of-' + id } }),
    settle: () => new Promise(resolve => setTimeout(resolve, 10)) };
}

test('the window: the sentence going on ends in the old capture, the next one is for the new; the microphone is not opened again', async () => {
  await micWindow(async m => {
    await m.start();
    m.talk(5); m.move('e1', 'two'); m.talk(5); m.quiet(); await m.settle();
    m.talk(6); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['one#1', 'two#1']);
    assert.equal(m.opens(), 1); assert.deepEqual(m.errors, []);
    assert.ok(!m.signals.some(signal => signal.endsWith(':cancel')));
  });
});

test('the window: nothing going on, two quick switches in one sentence, and a sentence cut at fifteen seconds', async () => {
  await micWindow(async m => {
    await m.start();
    m.move('e1', 'two'); m.talk(6); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['two#1']);
    m.talk(3); m.move('of-two', 'three'); m.talk(3); m.move('of-three', 'four'); m.talk(3); m.quiet(); await m.settle();
    m.talk(6); m.quiet(); await m.settle();
    assert.deepEqual(m.sent.slice(1).map(id => id.split('#')[0]), ['two', 'four']);
  });
  await micWindow(async m => {
    await m.start();
    m.talk(5); m.move('e1', 'two'); m.talk(155); await m.settle(); m.quiet(); await m.settle();
    assert.deepEqual(m.sent.map(id => id.split('#')[0]), ['one', 'one'], 'half a sentence is not given to the new one');
  });
});

test('the window: a message about the capture the call moved on from ends nothing; one about its own still does', async () => {
  await micWindow(async m => {
    await m.start();
    m.talk(5); m.move('e1', 'two'); m.forget(); m.talk(2); m.quiet(); await m.settle();
    assert.deepEqual(m.errors, []); m.remember();
    m.forget(); m.talk(5); m.move('of-two', 'two'); await m.settle(); assert.deepEqual(m.errors, [], 'its answer was on the way when the call moved'); m.remember(); m.quiet(); await m.settle(); m.sent.length = 0;
    m.talk(6); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['two#1']);
    m.forget(); m.talk(6); await m.settle();
    assert.equal(m.errors.length, 1);
  });
});

test('the window: voice input off drops the sentence of the old capture too', async () => {
  await micWindow(async m => {
    await m.start(); m.talk(5); m.move('e1', 'two');
    await m.input.applyRuntime({ voiceInput: false, voiceOwner: null, screenSharing: false, cameraSharing: false, cameraOwner: null } as never);
    m.talk(5); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, []);
  });
});

test('the window: the call moves while its first capture is still on the way: it listens for the new one', async () => {
  await micWindow(async m => {
    let answer!: () => void; const open = m.desktop.openVoiceCapture;
    m.desktop.openVoiceCapture = () => new Promise(resolve => { answer = () => { void open().then(resolve); }; });
    const started = m.start(); m.move('e1', 'two'); answer(); await started; m.input.setCall(VOICE_CALL_KNOBS);
    m.talk(6); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['two#1']);
  });
});

test('the window: a move told before the capture it is about is known is followed', () => {
  const bindings = new VoiceBindings(), one = { captureSessionId: 'one', epoch: 'e1' }, two = { captureSessionId: 'two', epoch: 'e2' }, three = { captureSessionId: 'three', epoch: 'e3' };
  assert.equal(bindings.move('e1', null, two, false), null); assert.equal(bindings.move('e2', null, three, false), null);
  assert.equal(bindings.opened(one), three); assert.equal(bindings.opened({ captureSessionId: 'x', epoch: 'x' }).epoch, 'x');
});

test('voice rows wait while the window fills in her conversation, in order; a newer refill takes over; an answer that never comes holds nothing', async () => {
  const gate = new RefillGate(20), seen: number[] = [];
  gate.run(() => seen.push(0));
  const first = gate.begin(); gate.run(() => seen.push(1));
  const second = gate.begin(); gate.run(() => seen.push(2));
  first(); assert.deepEqual(seen, [0]);
  second(); assert.deepEqual(seen, [0, 1, 2]);
  gate.begin(); gate.run(() => seen.push(3));
  await until(() => seen.length >= 4);
  assert.deepEqual(seen, [0, 1, 2, 3]);
});

test('the window: the one who comes greets the user in the middle of a sentence: it is not dropped, and her voice goes down', async () => {
  await micWindow(async m => {
    const events: string[] = []; (m.input as unknown as { options: { onCallEvent(event: { type: string }): void } }).options.onCallEvent = event => { events.push(event.type); };
    await m.start();
    m.talk(5); m.move('e1', 'two'); m.input.setSpeaking(true); m.talk(5); m.quiet(Math.ceil(VOICE_CALL_KNOBS.endpointSilenceMs / 100)); await m.settle(); // a breath, not the end
    assert.deepEqual(m.sent, ['one#1']); assert.ok(events.includes('barge-in'));
    m.talk(3); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['one#1', 'two#1'], 'talking on over her greeting is the first sentence for her'); assert.ok(events.includes('over-her-end'));
    m.input.setSpeaking(false); await new Promise(resolve => setTimeout(resolve, 220));
    m.input.setSpeaking(false); await new Promise(resolve => setTimeout(resolve, 220));
    m.talk(2); m.input.setSpeaking(true); m.talk(2);
    m.input.setSpeaking(false); await m.settle();
    assert.equal(m.sent.length, 2, 'later her voice starting pauses the microphone as before');
  });
});

test('the window: a sentence begun after the switch is kept when her greeting starts in the middle of it; nothing said, her greeting is waited out', async () => {
  await micWindow(async m => {
    await m.start(); m.move('e1', 'two');
    m.talk(5); m.input.setSpeaking(true); m.talk(5); m.quiet(); await m.settle();
    assert.deepEqual(m.sent, ['two#1']);
  });
  await micWindow(async m => {
    const events: string[] = []; (m.input as unknown as { options: { onCallEvent(event: { type: string }): void } }).options.onCallEvent = event => { events.push(event.type); };
    await m.start(); m.talk(5); m.move('e1', 'two'); m.input.setSpeaking(true); m.quiet(12); m.quiet(16); await m.settle();
    assert.ok(events.includes('over-her-end'), 'her voice comes back up after a second and a half');
    assert.equal(m.sent.length, 1);
  });
});

/** 求助卡等着送给后台的那句（electron/safety/whole-again.ts）就在「收」的那一刻送：那时眼前要还是听这句的人。 */
for (const how of ['换角色', '挂断'] as const) test(`真的一通电话里${how}：那一轮收的时候，眼前还不是新的那位`, async () => {
  const log: string[] = [];
  await callWorld(async c => {
    c.service.setSafety({ over: () => { let front = '换到一半'; try { front = c.service.currentScope().characterId; } catch { /* nobody is in front while it changes */ } log.push(front); }, read: () => {}, turn: () => '', spoken: () => '', done: () => {}, unheard: () => {}, before: async () => {}, chatRemoved: () => {} } as never);
    await c.start(); c.holdReplies(true); await c.told('今天挺累的'); await until(() => c.replies.length === 1, 'reply');
    if (how === '挂断') await c.call.set('pet', false); else await c.switchTo('b')(); // no-pet-ok: the call host's name for her companion window
    await until(() => log.length > 0, 'the turn is over');
  });
  assert.equal(log.length, 1); assert.notEqual(log[0], 'b');
});
