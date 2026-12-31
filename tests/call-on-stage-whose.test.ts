// A call with others on the full-screen stage (docs/claude/2026-12-27-voice-walk.md, 5): what you say belongs to the one you say it to. Before,
// every sentence of a call was the first one's; one for the second, not answered yet, was joined to the next for the first, and she never answered.
// The real voice host, session, archive, add-on window and order; the second one's chat and voice are played by the test. No app, no microphone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { spokenToStage } from '../electron/voice/spoken-to-stage';
import { StageReading, stageOrder, type ReadingNow } from '../electron/voice/stage-reading';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { voiceChatSlot } from '../electron/voice/voice-chat-slot';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const SECOND = 'vrm-a', THIRD = 'vrm-b', TO_THIRD = '那你呢去了哪里', TO_SECOND = '你今天去哪里玩了呀', TO_FIRST = '我刚才在给你泡茶呢';
const HERS = '我去了海边，捡到一枚贝壳。明天带给你看。';
const range = (_id: string, index: number) => [{ start: 0, end: 13 }, { start: 13, end: 20 }][index] ?? null;
/** Past two looks at the slot and at the order, for saying that nothing happened. */
const idle = () => new Promise(resolve => setTimeout(resolve, 320));

interface Company { clicked: string | null; /** Sentences that reached the second one, as her chat got them. */ lines: string[]; /** Whom each went to. */ to: string[]; hers: ReadingNow | null; /** Whose voice that is. */ whose: string; /** Her voice was silenced. */ cut: number; /** Everything read aloud was told to stop. */ stops: number;
  writes(): void; written(): void; says(index: number): void; over(): void }
async function company(run: (w: CallWorld, c: Company) => Promise<void>): Promise<void> {
  const writing = new Set<string>();
  const c: Company = { clicked: null, lines: [], to: [], hers: null, whose: SECOND, cut: 0, stops: 0,
    writes: () => { c.hers = { id: 'hers', text: HERS, heard: -1 }; }, written: () => { writing.clear(); }, says: index => { c.hers!.heard = index; }, over: () => { c.hers = null; } };
  await callWorld(w => run(w, c), { ports: ({ host, addOn, first, pending }) => {
    const reading = new StageReading({ reading: () => c.hers, ownerOf: id => id === 'hers' ? c.whose : null, playing: () => (c.hers?.heard ?? -1) >= 0, range, now: () => Date.now() });
    // As in the app: the call's reading (./voice-call/streaming-speech.ts reading) is on from the moment any reply's reading is accepted, also hers, before a sound of it.
    const accepted = () => first() || c.hers !== null, mouth = () => (c.hers?.heard ?? -1) >= 0;
    const order = stageOrder({ call: () => true, wake: () => null, addOn, reading, callReading: accepted });
    const tasks = () => new Map([...[...pending.keys()].map(id => [id, { voice: true }] as const), ...[...writing].map(id => [id, {}] as const)]
      .map(([id, more]) => [id, { controller: new AbortController(), owner: 77, kind: 'chat' as const, ...more }]));
    const slot = voiceChatSlot(tasks as never, () => false, reading);
    const base = { herVoice: () => order.herVoice(accepted, mouth), herText: () => reading.text() ?? '', continuous: () => true, attentive: () => true, unanswered: () => order.unanswered(), held() {}, interrupted() { c.cut += c.hers ? 1 : 0; c.hers = null; } };
    return { replyElsewhere: slot.replyElsewhere, reserveChat: (id, controller, owner) => { if (!slot.reserveChat(id, controller, owner)) return false; pending.set(id, controller); return true; },
      otherComing: () => reading.coming(), gate: base,
      toStage: spokenToStage({ forName: order.forName, addressee: () => c.clicked, name: () => '乙', quiet: (to, afterOther) => order.quiet(() => host().quiet(), to, afterOther),
        stop: () => order.stopWord(() => host().quiet()), others: to => reading.others(to), unread: () => reading.id() === null && slot.replyElsewhere(),
        replying: (to, afterOther) => order.replying(pending.size > 0, to, (afterOther || reading.others(to)) && slot.replyElsewhere()),
        say: (text, to) => { c.lines.push(text); c.to.push(to); writing.add(`line-${c.lines.length}`); }, wait: () => new Promise(resolve => setTimeout(resolve, 5)) }),
      stopReading: () => { c.stops++; if (c.hers) c.cut++; c.hers = null; } };
  } });
}
/** The first one says her answer to the end. */
async function firstSays(w: CallWorld, n: number): Promise<void> {
  await until(() => w.starts().length === n && w.completed.includes(w.starts()[n - 1]), 'her reply');
  w.voiced(w.starts()[n - 1]); await until(() => !!w.terminal(w.starts()[n - 1]), 'counted'); w.quiet();
}

test('said to the second one, then at once to the first: each gets her own sentence, the second answers first and to the end', CALL_TEST, () => company(async (w, c) => {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers');
  c.writes(); c.clicked = null; await w.say(TO_FIRST);
  await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual([c.lines, w.starts().length, c.cut], [[TO_SECOND], 0, 0], 'the first one waits; nothing silences the answer that is coming');
  c.written(); await idle(); // pause-ok: nothing may have happened by then
  assert.equal(w.starts().length, 0, 'written is not said yet');
  c.says(0); await idle(); c.says(1); await idle(); // pause-ok: nothing may have happened by then
  assert.equal(w.starts().length, 0, 'not in the middle of it either');
  c.over(); await firstSays(w, 1);
  assert.deepEqual(await w.claude.users(), [TO_FIRST], 'only what was said to her');
  assert.deepEqual([c.lines, c.cut], [[TO_SECOND], 0]);
}));

test('said to the first one, then at once to the second: the first one\'s answer is still said, and then the second is asked', CALL_TEST, () => company(async (w, c) => {
  await w.say(TO_FIRST);
  await until(() => w.starts().length === 1 && w.completed.length === 1, 'written, not said');
  const before = c.stops;
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual([c.lines, c.stops - before, w.cancelled], [[], 0, []], 'she waits, and the answer that has not begun is not silenced');
  w.voiced(w.starts()[0]); await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual(c.lines, [], 'the first one is saying it');
  await until(() => !!w.terminal(w.starts()[0]), 'counted'); w.quiet();
  await until(() => c.lines.length === 1, 'hers');
  assert.deepEqual([c.lines, await w.claude.users()], [[TO_SECOND], [TO_FIRST]]);
}));

test('second, first, second again: the first one\'s sentence keeps its place', CALL_TEST, () => company(async (w, c) => {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers');
  c.writes(); c.clicked = null; await w.say(TO_FIRST);
  c.clicked = SECOND; await w.say('那你明天还去吗', { expectHeld: true });
  await idle(); // pause-ok: nothing may have happened by then
  assert.equal(c.lines.length, 1, 'the first one has not had her turn');
  c.written(); c.says(0); c.over(); await firstSays(w, 1);
  await until(() => c.lines.length === 2, 'then hers');
  assert.deepEqual([c.lines, await w.claude.users()], [[TO_SECOND, '那你明天还去吗'], [TO_FIRST]]);
}));

test('said to the second one, then at once to the third: the second one says hers to the end, then the third is asked; more for the second waits its turn', CALL_TEST, () => company(async (w, c) => {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers');
  c.clicked = THIRD; await w.say(TO_THIRD, { expectHeld: true });
  await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual(c.lines, [TO_SECOND], 'the second one still writes, and nothing is read aloud (she may read nothing aloud at all)');
  c.writes(); c.clicked = SECOND; await w.say('那你明天还去吗', { expectHeld: true });
  c.written(); await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual([c.lines, c.cut], [[TO_SECOND], 0], 'her answer that is coming stands');
  c.says(0); await idle(); c.says(1); await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual([c.lines, c.cut], [[TO_SECOND], 0], 'not in the middle of it either');
  c.over(); await until(() => c.lines.length === 2, 'the third');
  c.whose = THIRD; c.writes(); await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual([c.lines, c.cut], [[TO_SECOND, TO_THIRD], 0]);
  c.written(); c.says(0); c.over(); await until(() => c.lines.length === 3, 'the second again');
  assert.deepEqual([c.lines, c.cut], [[TO_SECOND, TO_THIRD, '那你明天还去吗'], 0]);
}));

/** To the second one, who answers; then to the third, which waits. */
async function thirdWaits(w: CallWorld, c: Company): Promise<void> {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true }); await until(() => c.lines.length === 1, 'hers');
  c.clicked = THIRD; await w.say(TO_THIRD, { expectHeld: true });
}

test('nothing but 「停」 while a sentence waits: it stops the one who speaks and is no line of its own; the one that waited is asked, and her answer stands', CALL_TEST, () => company(async (w, c) => {
  await thirdWaits(w, c); c.writes(); c.written(); c.says(0);
  await w.say('停', { expectHeld: true }); assert.equal(c.cut, 1);
  await until(() => c.lines.length === 2, 'the third'); await idle(); // pause-ok: nothing may have happened by then
  assert.deepEqual(c.lines, [TO_SECOND, TO_THIRD]);
}));

test('nothing but 「停」 before she sounds: her answer that was coming is not said, whoever is clicked; still being written, she is told, and the third keeps waiting', CALL_TEST, async () => {
  for (const who of [SECOND, THIRD]) await company(async (w, c) => {
    await thirdWaits(w, c); c.writes(); c.written(); c.clicked = who;
    await w.say('停', { expectHeld: true }); assert.deepEqual([c.cut, c.hers], [1, null]);
    await until(() => c.lines.length === 2, 'the third'); assert.deepEqual(c.lines, [TO_SECOND, TO_THIRD]);
  });
  await company(async (w, c) => {
    await thirdWaits(w, c); await w.say('停', { expectHeld: true }); await idle(); // pause-ok: nothing may have happened by then
    assert.deepEqual([c.lines, c.to], [[TO_SECOND, '停'], [SECOND, SECOND]]);
  });
});

test('「停」 over the second one with the third clicked is no line for the third; to the one who speaks herself, or with more behind it, it is a line as before', CALL_TEST, async () => {
  const over = (clicked: string, text: string) => company(async (w, c) => {
    c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true }); await until(() => c.lines.length === 1, 'hers');
    c.writes(); c.written(); c.says(0); c.clicked = clicked; await w.say(text, { expectHeld: true }); assert.equal(c.cut, 1);
    await idle(); // pause-ok: nothing may have happened by then
    assert.deepEqual(c.lines.slice(1), clicked === THIRD && text === '停' ? [] : [text]);
  });
  await over(THIRD, '停'); await over(SECOND, '停'); await over(THIRD, '停一下我想先问你');
});

test('the order alone: the third one\'s sentence waits for what the second one says aloud, hers does not', () => {
  let now: ReadingNow | null = { id: 'hers', text: HERS, heard: 0 };
  const reading = new StageReading({ reading: () => now, ownerOf: () => SECOND, playing: () => true, range, now: () => 0 });
  const order = stageOrder({ call: () => false, wake: () => null, addOn: {} as never, reading, callReading: () => false });
  assert.deepEqual([order.replying(false, THIRD), order.replying(false, SECOND), order.replying(false, SECOND, true)], [true, false, true]);
  now = null; assert.equal(order.replying(false, THIRD), false);
});

test('T held: a sentence is for the one it was begun to, whoever is clicked before T comes up; the next one is asked anew', CALL_TEST, () => company(async (w, c) => {
  const id = w.host.capture!.binding.captureSessionId, began = (who: string | null) => { c.clicked = who; assert.equal(w.host.voiced(77, id, { voiced: true }), true); };
  assert.equal(w.host.voiced(77, 'another', { voiced: true }), false); assert.equal(w.host.voiced(78, id, { voiced: true }), false);
  assert.equal(w.host.voiced(77, id, 'speech-start'), null, 'the caller\'s too');
  began(SECOND); c.clicked = THIRD; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers'); assert.deepEqual(c.to, [SECOND]);
  c.written(); assert.equal(w.host.voiced(77, id, 'endpoint'), null);
  await w.say(TO_THIRD, { expectHeld: true }); await until(() => c.lines.length === 2, 'the one clicked now'); assert.deepEqual(c.to, [SECOND, THIRD]);
  c.written(); began(null); c.clicked = SECOND; await w.say(TO_FIRST); await firstSays(w, 1);
  assert.deepEqual([await w.claude.users(), c.lines.length], [[TO_FIRST], 2]);
}));

test('said twice to the second one: the second sentence goes at once, as a typed line does', CALL_TEST, () => company(async (w, c) => {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers');
  c.writes(); await w.say('那你明天还去吗', { expectHeld: true });
  await until(() => c.lines.length === 2, 'at once');
}));

test('while the second one reads, her echo is no word of yours, though the first one owes you an answer; three words of yours stop her', CALL_TEST, () => company(async (w, c) => {
  c.clicked = SECOND; await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers');
  c.clicked = null; await w.say(TO_FIRST);
  c.writes(); c.written(); c.says(0);
  await w.say('捡到一枚贝壳', { expectHeld: true });
  assert.equal(c.cut, 0, 'her own words from the speaker');
  assert.equal(w.rows().at(-1)!.text, TO_FIRST);
  await w.say('等一下我先问你');
  assert.equal(c.cut, 1, 'you spoke over her');
  await until(() => w.starts().length === 1, 'the first one goes on');
}));

test('whose voice it is: only someone else\'s, only while it lasts; nobody waits for one that never sounds, or for ever', () => {
  let now = 0, reading: ReadingNow | null = null, owner: string | null = SECOND, playing = false;
  const stage = new StageReading({ reading: () => reading, ownerOf: () => owner, playing: () => playing, range, now: () => now });
  assert.deepEqual([stage.id(), stage.sounding(), stage.coming(), stage.text(), stage.waits(false)], [null, false, false, null, false]);
  reading = { id: 'a', text: HERS, heard: -1 };
  assert.deepEqual([stage.id(), stage.sounding(), stage.coming(), stage.text()], ['a', false, true, HERS]);
  owner = null; assert.deepEqual([stage.id(), stage.coming(), stage.waits(false)], [null, false, false], 'the first one\'s own reading is not this file\'s'); owner = SECOND;
  assert.equal(stage.waits(true), true); now += 30_000; assert.equal(stage.waits(true), true, 'as long as she writes');
  now += 5_900; assert.equal(stage.waits(false), true); now += 200; assert.equal(stage.waits(false), false, 'six silent seconds after it was written');
  reading = { id: 'b', text: HERS, heard: 0 }; playing = true;
  assert.equal(stage.sounding(), true); assert.equal(stage.coming(), false);
  assert.equal(stage.text(), HERS, 'the first sentence and a little of the next');
  for (let at = 0; at < 59_000; at += 1_000) { assert.equal(stage.waits(false), true); now += 1_000; }
  now += 1_000; assert.equal(stage.waits(false), false, 'a minute at most');
});

test('in the call: no short sound of the first one while you talk to the second, and stopping the second one leaves no mark on the first', () => {
  const stopped: (string | null)[] = [];
  let to = true, reads: string | null = 'hers';
  const host = new VoiceCallHost({ now: () => 0, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: true, voiceOwner: 'controls' }), turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ provider: 'system' }) as never, characterId: () => 'c1', mood: () => ({}), keepWarm() {}, broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {}, random: () => 0.01, cancelReading: id => { stopped.push(id); } });
  host.set('controls', true, 'button'); assert.equal(host.on, true);
  host.onStage({ talkedTo: () => to, reading: () => reads });
  assert.equal(host.filler('controls', null), null); to = false; assert.notEqual(host.filler('controls', null), null, 'back to the first one: as ever');
  host.noteSpeech('firsts');
  host.heardOverHer('controls', 'chars', true, { text: '等一下', chars: 3, match: 0 });
  assert.deepEqual([stopped, host.turnNote('zh-CN')], [['hers'], ''], 'the first one was not cut off, and is not told so');
  reads = null; host.heardOverHer('controls', 'chars', true, { text: '等一下', chars: 3, match: 0 });
  assert.equal(stopped[1], 'firsts'); assert.notEqual(host.turnNote('zh-CN'), '');
  host.dispose();
});

test('a telephone sentence stays with the one clicked at speech onset, past the last syllable', CALL_TEST, () => company(async (w, c) => {
  w.host.ports.call = { on: () => true, moved() {} };
  const id = w.host.capture!.binding.captureSessionId;
  c.clicked = SECOND; assert.equal(w.host.voiced(77, id, 'speech-start'), null);
  c.clicked = THIRD; w.host.voiced(78, id, 'endpoint');
  await w.say(TO_SECOND, { expectHeld: true });
  await until(() => c.lines.length === 1, 'hers'); assert.deepEqual(c.to, [SECOND]);
  c.written(); assert.equal(w.host.voiced(77, id, 'endpoint'), null);
  await w.say(TO_THIRD, { expectHeld: true }); await until(() => c.lines.length === 2, 'third');
  assert.deepEqual(c.to, [SECOND, THIRD]);
}));
