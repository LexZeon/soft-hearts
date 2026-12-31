/**
 * docs/claude/2026-12-26-call-onset.md: the user pauses ("我真的不想……"), her reply's voice begins, and the user goes on with a word or two ("活了")
 * that were already on their way. They are recognized and join the first half; her own voice from the speakers never does. Synthetic audio only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { callWindowSignal } from '../electron/voice/voice-call/window-signals';
import { createSafety } from '../electron/safety/wiring';
import { judgeUtterance } from '../shared/behaviors/interrupt/judge';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { callKnobsFor } from '../src/voice/voice-call/call-duck';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { CHUNK, RATE, chunk, mic, mix, wavSeconds, type Mic } from './helpers/call-mic';
import { steadyClock } from './helpers/steady-clock';
import { wiringNodes } from './helpers/wiring-source';

steadyClock();

const QUIET = 0.0005, USER = 0.12, MS = CHUNK / RATE * 1000;
const chunks = (ms: number) => Math.round(ms / MS);
const ways = (m: Mic) => m.ways;

/** The first half, the cut, then her voice; `at`: when the second half begins, from her voice's start (ms); `echo`: her voice in the microphone. */
async function halves(m: Mic, options: { at: number | null; ms?: number; level?: number; echo?: number; burstMs?: number; knobs?: typeof VOICE_CALL_KNOBS; herMs?: number; earlier?: boolean }): Promise<{ clips: number }> {
  const { at, ms = 380, level = USER, echo = 0, burstMs = Infinity, herMs = 4000, earlier = true } = options, from = at === null ? Infinity : at;
  m.media.setCall(options.knobs ?? VOICE_CALL_KNOBS);
  if (earlier) { // a reply of hers before this one: how loud she is in this microphone is known
    m.media.setSpeaking(true);
    for (let i = 0; i < chunks(2600); i++) { m.feed(chunk(Math.max(QUIET, echo && burstMs < Infinity ? echo * 0.05 : echo), 7 + i)); if (i % 4 === 3) await m.settle(); }
    m.media.setSpeaking(false); m.feed(QUIET, 12); await m.settle();
    m.media.onWayHeld(true); // it goes to recognition when nothing tells yet how loud she is here: the host answers that it was her
    m.submits.length = m.ways.length = m.events.length = 0;
  }
  m.feed(QUIET, 10); m.feed(USER, 12); m.feed(QUIET, 16);
  await m.settle();
  const before = m.submits.length;
  assert.equal(before, 1, 'the first half');
  let i = 0;
  const sound = (t: number, her: boolean): Float32Array => {
    const user = t >= from && t < from + ms ? chunk(level, 3 + i) : chunk(QUIET, 5 + i);
    // Her voice: syllables, a breath now and then; `burstMs`: only its beginning gets through before the echo canceller settles.
    return her && echo ? mix(user, chunk((i % 9 === 8 ? 0.15 : i % 4 < 2 ? 1 : 0.7) * (t < burstMs ? echo : echo * 0.05), 11 + i)) : user;
  };
  for (let t = Math.min(0, from); t < 0; t += MS, i++) m.feed(sound(t, false));
  m.media.setSpeaking(true);
  for (let t = 0; t < herMs; t += MS, i++) { m.feed(sound(t, true)); if (i % 4 === 3) await m.settle(); }
  m.media.setSpeaking(false);
  m.feed(QUIET, 14);
  await m.settle();
  return { clips: m.submits.length - before };
}

for (const at of [-192, -128, -64, 0, 64, 128, 192, 256, 320]) test(`a word begun ${at} ms from her first sound is recognized, whole, and told as the user's`, async () => {
  await mic(async m => {
    const { clips } = await halves(m, { at });
    assert.equal(clips, 1);
    assert.ok(wavSeconds(m.submits[1]!) >= 0.35, 'all of it: ' + wavSeconds(m.submits[1]!));
    if (at >= 0) assert.deepEqual(ways(m), [true, 'sure']); // before her voice: it is being collected already (tests/help-card-voice-window.test.ts)
    if (at >= 0 && at < 256) assert.ok(!m.events.includes('barge-in'), 'she is not made quieter for it');
  });
});

for (const at of [-128, -64, 0, 128, 256]) test(`the same with the speech detector, which needs a moment to be sure (${at} ms)`, async () => {
  await mic(async m => {
    const { clips } = await halves(m, { at });
    assert.equal(clips, 1);
    assert.ok(wavSeconds(m.submits[1]!) >= 0.35, 'all of it: ' + wavSeconds(m.submits[1]!));
  }, true, { callVad: { ready: true, start() {}, stop() {}, probe: async samples => { const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length); return level > 0.01 ? [0.9, 0.9] : [0.02, 0.02]; } } });
});

test('a word begun later is talking over her, as before: no clip of its own, nothing told', async () => {
  for (const at of [600, 1200]) await mic(async m => { await halves(m, { at, ms: 128 }); assert.deepEqual([m.submits.length, ways(m).filter(way => way !== false)], [1, []]); });
});

test('with her voice in the speakers: the user, clearly louder, is still the user; nearly as loud only the help card hears; as loud, nobody', async () => {
  for (const [echo, want] of [[0.01, 'sure'], [0.03, 'sure'], [0.06, 'unsure'], [0.11, null]] as const) await mic(async m => {
    await halves(m, { at: 128, echo });
    assert.deepEqual(ways(m).filter(way => typeof way === 'string'), want ? [want] : [], `echo ${echo}`);
  });
});

test('nobody speaks, her voice comes back from the speakers at any loudness: never the user\'s', async () => {
  for (const earlier of [true, false]) for (const burstMs of [Infinity, 200, 400, 700]) for (const echo of [0.01, 0.02, 0.04, 0.08, 0.12, 0.2, 0.3]) await mic(async m => {
    const { clips } = await halves(m, { at: null, echo, burstMs, herMs: 6000, earlier });
    // How loud she is here is known: nothing of it goes anywhere. It is not (her first reply; near the least sound that counts): her words are told apart by what they say, once.
    if (burstMs === Infinity && earlier && echo > 0.02) assert.deepEqual([clips, ways(m).filter(way => typeof way === 'string')], [0, []], `echo ${echo}`);
    if (burstMs === Infinity) assert.ok(clips <= 1 && !ways(m).includes('sure'), `echo ${echo}`);
    if (!earlier) assert.ok(!ways(m).includes('sure'), `echo ${echo} for ${burstMs} ms, her first words in this call`);
  });
});

test('a speaker whose first moment gets through every time: her first words are never the user\'s, until one of her replies begins without', async () => {
  await mic(async m => {
    const reply = async (first: number) => { m.feed(QUIET, 10); m.feed(USER, 12); m.feed(QUIET, 16); await m.settle(); m.ways.length = 0; m.media.setSpeaking(true); m.feed(first, 6); m.feed(QUIET, 40); await m.settle(); m.media.setSpeaking(false); m.feed(QUIET, 30); await m.settle(); return ways(m).at(-1); };
    m.media.setCall(VOICE_CALL_KNOBS);
    assert.deepEqual([await reply(0.1), await reply(0.1), await reply(0.12), await reply(QUIET), await reply(USER)], ['unsure', 'unsure', 'unsure', false, 'sure']);
  });
});

test('her first reply in a call, from the speakers: how loud she is here is not known yet, so the words are for the help card only', async () => {
  await mic(async m => { const { clips } = await halves(m, { at: 64, earlier: false }); assert.deepEqual([clips, ways(m)], [1, [true, 'unsure']]); });
  await mic(async m => { await halves(m, { at: 64, earlier: false, knobs: callKnobsFor('headphones') }); assert.deepEqual(ways(m), [true, 'sure']); });
});

test('her voice gets through for a moment only, as loud as it was heard in this call before: nobody\'s words, not even for the help card', async () => {
  await mic(async m => {
    await halves(m, { at: null, echo: 0.08 }); m.ways.length = 0;
    m.feed(QUIET, 40);
    m.media.setSpeaking(true);
    for (let i = 0; i < 5; i++) m.feed(chunk(0.08, i + 1));
    m.feed(0.004, 20); await m.settle();
    assert.deepEqual([m.submits.length, ways(m).filter(way => typeof way === 'string')], [1, []]);
  });
});

test('the host does not take it (no call there): nothing is sent', async () => {
  await mic(async m => { const { clips } = await halves(m, { at: 64 }); assert.deepEqual([clips, ways(m)], [0, [true, 'sure']]); }, true, {}, false);
});

test('with headphones there is no echo: a quiet word counts', async () => {
  await mic(async m => { await halves(m, { at: 64, level: 0.03, knobs: callKnobsFor('headphones') }); assert.deepEqual(ways(m), [true, 'sure']); });
});

// A speech detector that needs `late` ms to be sure of a voice, and takes the loudness for the rest.
const slowVad = (late: number) => { let since = 0; return { callVad: { ready: true, start() {}, stop() {}, probe: async (samples: Float32Array) => {
  const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length); since = level > 0.01 ? since + samples.length / 16 : 0;
  return since > late ? [0.9, 0.9] : [0.02, 0.02]; } } }; };
for (const [at, ms, level] of [[0, 200, USER], [320, 200, USER], [384, 250, USER], [128, 300, 0.018]] as const) test(`a short word (${ms} ms from ${at}, level ${level}) the speech detector is sure of only half-way is not lost`, async () => {
  await mic(async m => { const { clips } = await halves(m, { at, ms, level }); assert.equal(clips, 1); if (level === USER) assert.deepEqual(ways(m), [true, 'sure']); assert.ok(wavSeconds(m.submits[1]!) >= ms / 1000, 'all of it'); }, true, slowVad(90));
});

test('a soft last syllable of the user\'s is not taken for her echo', async () => {
  await mic(async m => {
    await halves(m, { at: null, herMs: 200 }); m.feed(QUIET, 20); m.feed(USER, 6); m.feed(QUIET, 16); await m.settle(); const before = m.submits.length; m.ways.length = 0;
    m.media.setSpeaking(true); m.feed(QUIET, 1); m.feed(USER, 3); m.feed(0.06, 3); m.feed(QUIET, 20); await m.settle();
    assert.deepEqual([m.submits.length - before, ways(m)], [1, [true, 'sure']]);
  });
});

test('the barge-in gate would stop her for a word this loud and long: a word or two begun with her voice end first, a sentence does stop her', async () => {
  await mic(async m => { await halves(m, { at: 256, ms: 512 }); assert.deepEqual([m.events.filter(event => event === 'barge-in').length, ways(m)], [0, [true, 'sure']]); });
  await mic(async m => { await halves(m, { at: 256, ms: 2000 }); assert.equal(m.events.filter(event => event === 'barge-in').length, 1); assert.ok(wavSeconds(m.submits[1]!) >= 1.9, 'from its first word'); });
});

test('a click or a knock as she begins is nothing', async () => {
  await mic(async m => { const { clips } = await halves(m, { at: 64, ms: 64 }); assert.deepEqual([clips, ways(m)], [0, [false]]); });
});

test('her echo can never make her begin again and again: a second time in a row without the user between is not sure', async () => {
  await mic(async m => {
    await halves(m, { at: 0 });
    m.feed(QUIET, 40);
    m.media.setSpeaking(true);
    for (let i = 0; i < 6; i++) m.feed(chunk(USER, i + 1));
    m.feed(QUIET, 20); await m.settle();
    assert.deepEqual(ways(m), [true, 'sure', true, 'unsure']);
  });
});

test('her own words taken for the user\'s, word for word: once says little about this room, twice in a call does', async () => {
  for (const [times, way] of [[1, 'sure'], [2, 'unsure']] as const) await mic(async m => { m.media.setCall(VOICE_CALL_KNOBS); for (let i = 0; i < times; i++) m.media.onWayHeld(true, true); await halves(m, { at: 64 }); assert.deepEqual(ways(m), [true, way]); });
});

test('a whole sentence begun as she begins keeps its first words', async () => {
  await mic(async m => {
    await halves(m, { at: 0, ms: 1600 });
    assert.equal(m.submits.length, 2);
    assert.ok(wavSeconds(m.submits[1]!) >= 1.5, String(wavSeconds(m.submits[1]!)));
    assert.deepEqual([ways(m), m.events.includes('barge-in')], [[true, false], true], 'surely the user, and more than a word or two: she hears it as said over her, before it is over');
  });
});

test('the words: how her reply begins is hers, a hum or a nod is nothing, the rest is the user\'s', () => {
  const judge = (text: string, sure: boolean, herStart = '嗯，我在呢。你慢慢说，面也可以。') => judgeUtterance({ text, levels: null, overHer: false, unanswered: { short: false, sounding: true }, continuous: true, herText: herStart, onWay: { sure, herStart } });
  for (const text of ['活了。', '死掉', '面', '面。', 'die', '死にたい']) { const verdict = judge(text, true); assert.equal(verdict.pass && verdict.interrupt, null, text); assert.ok(verdict.pass, text); }
  for (const text of ['我在', '我在。', '嗯我在呢', '在']) for (const sure of [true, false]) { const verdict = judge(text, sure); assert.equal(!verdict.pass && verdict.held, sure ? 'fragment' : 'echo', text + ': the user\'s by the sound, hers by the words: no turn, but never kept from the card'); }
  for (const text of ['嗯', '哦哦', 'Hmm.', '嗯嗯嗯嗯']) for (const sure of [true, false]) { const verdict = judge(text, sure); assert.equal(!verdict.pass && verdict.held, 'filler', text); }
  for (const text of ['对对对', '好的', 'yeah', '咳', '唉', '啧', 'Phew.', 'tsk tsk']) for (const sure of [true, false]) { const verdict = judge(text, sure); assert.equal(!verdict.pass && verdict.held, 'fragment', text); }
  assert.equal((judge('我再', true) as { held?: string }).held, 'fragment', 'half of her two first characters: not surely the user\'s');
  assert.equal((judge('再问了。', true, '怎么了？跟我说说吧。') as { held?: string }).held, 'fragment', 'her first clause misheard: as long, the same end');
  assert.equal(judge('活了', true, '怎么了？跟我说说吧。').pass, true, 'one 「了」 both have proves nothing');
  for (const text of ['我再', '活了']) assert.equal((judge(text, false) as { held?: string }).held, 'fragment', 'only the card, and she goes on: ' + text);
});

async function withCard(run: (w: CallWorld, card: () => boolean) => Promise<void>, herText = '你先别急，我在这里。'): Promise<void> {
  const safety = createSafety({ region: () => 'auto', broadcast() {}, guess: () => 'US', inCall: () => true });
  await callWorld(async w => { w.service.setSafety(safety.chat); await run(w, () => safety.view().open); }, { fragment: (text, without, went) => safety.overheard(text, false, without, went), herText: () => herText });
}
/** Her reply is written (or still being written, `#hold`), her voice begins, and the window tells of the words. */
async function begun(w: CallWorld, first: string): Promise<string> {
  await w.say(first);
  await until(() => w.starts().length === 1 && w.text(w.starts()[0]!).length > 0, 'first text');
  w.begins(w.starts()[0]!);
  return w.starts()[0]!;
}

for (const written of [false, true]) for (const [first, second] of [['我真的不想', '活了'], ['我想', '死掉'], ['我想吃', '面']] as const)
  test(`her voice has just begun (${written ? 'all written' : 'still writing'}): 「${first}｜${second}」 is one sentence, answered once`, CALL_TEST, () => withCard(async (w, card) => {
    const reply = await begun(w, written ? first : '#hold:g ' + first);
    if (written) await until(() => w.completed.includes(reply), 'written in full');
    w.advance(500); w.onWay(true, ''); w.advance(500); w.onWay('sure', '你先别急，我在这里。'); w.speechStart();
    await w.say(second);
    assert.equal(w.rows().at(-1)!.text, `${written ? first : '#hold:g ' + first}\n${second}`);
    assert.deepEqual([w.held, w.interrupts], [[], []]);
    assert.ok(w.stops > 0, 'what she had begun stops');
    if (second !== '面') await until(card, 'the card');
    await until(() => w.starts().length === 2, 'answered again, both together');
    assert.equal(w.terminal(reply)?.dropped, true);
    if (second === '面') assert.equal(card(), false);
  }));

test('her reply is written in full just after her first sound: it is not settled before the words on their way are known', CALL_TEST, () => withCard(async (w, card) => {
  const reply = await begun(w, '#hold:g 我真的不想');
  await w.claude.release('g');
  await until(() => w.completed.includes(reply), 'written in full');
  assert.equal(w.terminal(reply), undefined, 'not settled yet');
  w.onWay(true, ''); w.onWay('sure', '你先别急，我在这里。'); w.speechStart();
  await w.say('活了');
  assert.equal(w.rows().at(-1)!.text, '#hold:g 我真的不想\n活了');
  await until(card, 'the card');
  assert.equal(w.terminal(reply)?.dropped, true);
}));

test('not surely the user\'s: she goes on, the chat has nothing, the help card still reads it with the first half', CALL_TEST, () => withCard(async (w, card) => {
  await begun(w, '#hold:g 我真的不想');
  w.onWay(true, ''); w.onWay('unsure', '你先别急，我在这里。'); w.speechStart();
  await w.say('活了', { expectHeld: true });
  assert.deepEqual([w.held.map(row => row.kind), w.stops, w.interrupts], [['fragment'], 1, []]);
  assert.equal(card(), true);
}));

test('her own first words heard back are not a turn, and her reply stands', CALL_TEST, () => withCard(async (w, card) => {
  const reply = await begun(w, '我想吃');
  await until(() => w.completed.includes(reply), 'written in full');
  w.onWay(true, ''); w.onWay('sure', '你先别急，我在这里。'); w.speechStart();
  await w.say('你先', { expectHeld: true });
  assert.deepEqual(w.held.map(row => row.kind), ['fragment']);
  await until(() => w.terminal(reply) !== undefined, 'settled');
  assert.deepEqual([w.terminal(reply)!.complete, w.terminal(reply)!.dropped, w.starts().length, card()], [true, undefined, 1, false]);
}));

test('nothing was on its way: her reply settles as before, a moment after her first sound', CALL_TEST, () => withCard(async w => {
  const reply = await begun(w, '我想吃');
  await until(() => w.completed.includes(reply), 'written in full');
  assert.equal(w.addOn.open(reply), false, 'a line now is talking over her');
  w.onWay(false, '');
  await until(() => w.terminal(reply) !== undefined, 'settled');
  assert.equal(w.terminal(reply)!.complete, true);
}));

test('later in her reply the same word is held as before, whatever the window says', CALL_TEST, () => withCard(async w => {
  const reply = await begun(w, '#hold:g 我想吃');
  w.fire(); // the moment after her first sound is over
  w.onWay('sure', '你先别急，我在这里。'); w.speechStart();
  await w.say('面', { expectHeld: true });
  assert.deepEqual([w.held.map(row => row.kind), w.starts()], [['fragment'], [reply]]);
}));

test('only the open capture\'s own window, and only in a call, says that words were on their way', () => {
  const told: unknown[] = [];
  const ports = (own: boolean, on: boolean) => ({ own: () => own, call: { on, hearing: () => false, addOn: { onWay: (value: unknown) => { told.push(value); return true; } } } });
  assert.equal(callWindowSignal({ onWay: 'sure' }, ports(true, true)), true);
  assert.deepEqual(told, ['sure']);
  assert.equal(callWindowSignal({ onWay: 'sure' }, ports(false, true)), false);
  assert.equal(callWindowSignal({ onWay: 'sure' }, ports(true, false)), false);
  assert.equal(told.length, 1);
  for (const other of ['speech-start', null, { say: 'x' }, { early: null }]) assert.equal(callWindowSignal(other, ports(true, true)), null, 'not one of these');
});

test('the app\'s own handler asks that rule with the capture that is open', () => {
  const calls = wiringNodes((node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === 'scopedHost' && node.arguments[0]?.getText() === "'signalVoiceCapture'");
  assert.equal(calls.length, 1);
  const js = ts.transpileModule(`const value = (${calls[0]!.node.arguments[1]!.getText()});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const told: unknown[] = [], open = { sender: 7 }, scope = {
    voiceHost: { capture: open as unknown, voiced: () => null }, voiceCurrent: (capture: unknown) => capture === open, fromOpenCapture: (_open: unknown, sender: number, id: string) => sender === 7 && id === 's',
    voiceCall: { on: true, addOn: { onWay: (value: unknown) => { told.push(value); return true; } } }, callWindowSignal };
  const handler = new Function(...Object.keys(scope), `${js}; return value;`)(...Object.values(scope)) as (sender: number, id: string, signal: unknown) => unknown;
  assert.deepEqual([handler(7, 's', { onWay: true }), handler(8, 's', { onWay: true }), handler(7, 'older', { onWay: true })], [true, false, false]);
  scope.voiceHost.capture = null;
  assert.equal(handler(7, 's', { onWay: true }), false);
  assert.deepEqual(told, [true]);
});
