// ("没朗读出来", full screen, read-aloud on; docs/claude/2026-12-21-reading-settled.md). One reply of thirty was never
// read and left no reason. The companion window's page had been dead for half an hour, and a reply with no sentence end while it streams waited
// for a word from that page. Here: that silence, and the rule that replaces it (every completed reply is read, or leaves one reason).
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyVoiceWorld, flush, CONTROLS, SCOPE } from './helpers/reply-voice-world';
import { ManualTimers } from './helpers/manual-timers';
import { JournalExtras } from '../electron/memory/journal/extras';
import { giveTypedReplyToVoice } from '../electron/voice/typed-reply-voice';
import { registerReplyFacts, wireReadingSettlement } from '../electron/wiring/reading-settlement-wiring';
import { buildJournalEntry, describeJournalEntry, type JournalEntry, type JournalInput } from '../shared/memory/journal';
import { LateReading } from '../src/voice/late-reading';
import type { ReadingDropWhy } from '../src/voice/reading-dropped';
import { CompletedReplySpeechQueue } from '../src/voice/completed-reply-speech-queue';
import { ReadingStops } from '../src/voice/reading-stops';
import { reportHeard } from '../src/voice/heard-report';

for (const [name, parts] of [['ends in a tilde', ['好呀', '，等你回来～']], ['ends in an ellipsis', ['嗯', '……']], ['ends in a western full stop', ['Okay, ', 'see you.']], ['has no mark at the end', ['知道啦']]] as const)
  test(`20:21:48: a reply that ${name} is read although the companion page never answers`, { timeout: 60_000 }, async t => {
    const w = replyVoiceWorld(null); t.after(() => { w.host.cancel('r', 'stop'); w.plans.clear(); });
    w.accept('r'); let piece: { text: string } | null | undefined;
    const asked = w.host.next(CONTROLS, 'r').then(value => { piece = value; }); // the control window asks as soon as words show
    w.say(...parts); await flush();
    assert.equal(w.record('r', parts.join('')), true); await flush();
    assert.equal(piece?.text, parts.join(''), 'her voice has the sentence: nothing waits for the companion page');
    await asked;
  });

// ---------------------------------------------------------------- the rule, through the real journal, plan and wiring

/** The host with its journal and the settlement wired as in the app; time is moved by hand. */
function settledWorld() {
  const timers = new ManualTimers(), rows: JournalEntry[] = [];
  const extras = new JournalExtras({ sink: { record: (input: JournalInput) => { const e = buildJournalEntry(input, 1); if (e) rows.push(e); return e; }, accepting: () => true } as never, characterId: () => 'c1', engine: () => 'local', uptimeMs: () => 0, blushStage() {}, timers });
  const w = replyVoiceWorld(extras), facts = { sounding: false, call: false, seen: true };
  wireReadingSettlement({ needs: { store: { current: { get voice() { return { enabled: w.state.voiceOn }; } } }, pet: w.windows.companion, controls: w.windows.controls, unbound: null, journalExtras: extras } as never, here: () => facts.seen, // no-pet-ok: the wiring's own name
    windows: () => [w.windows.companion, w.windows.controls] as never, plan: w.plans, styles: w.styles, voiceCall: { get on() { return facts.call; } }, sounding: () => facts.sounding, speechScope: () => w.state.scope, cancelSpeech() {},
    freezeNow: (sender, id) => { w.styles.begin(sender, id, w.state.scope); w.styles.freeze(sender, id, w.state.scope, { primary: 'calm', context: 'neutral' }, { instruction: 'now', emotion: 'calm' }); } });
  const handlers = new Map<string, (sender: number, ...args: unknown[]) => unknown>();
  registerReplyFacts({ scopedHost: (name: string, run: never) => { handlers.set(name, run); } } as never, { needs: { store: { current: { voice: { enabled: true } } }, pet: w.windows.companion, unbound: null, journalExtras: extras } as never, // no-pet-ok: the wiring's own name
    completedReplySpeech: w.plans, windows: () => [w.windows.companion, w.windows.controls] as never, voiceCall: { addOn: { voiced() {} }, sentenceHeard() {} } as never, speechScope: () => w.state.scope });
  /** A window's fact about a reading (noteReplySpeechHeard). */
  const fact = (id: string, phase: string, index = -1) => handlers.get('noteReplySpeechHeard')!(CONTROLS, id, index, phase);
  const finish = (id: string, text: string, mood: object | null = { primary: 'calm', context: 'neutral' }) => giveTypedReplyToVoice({ plan: w.plans, styles: w.styles, ledger: extras.readingLedger },
    { sender: CONTROLS, id, scope: SCOPE, text, fence: w.fence(), voiceOn: w.state.voiceOn, performanceOnly: false, scopeSame: w.state.scope === SCOPE, mood: mood as never, complete: own => w.styles.complete(CONTROLS, id, SCOPE, own, { instruction: 'x', emotion: 'calm' }), inCall: facts.call });
  const heard = (id: string, segmentIndex: number | null = 0, outcome: 'ended' | 'cancelled' = 'ended', sounded = true) => extras.speechRecord({ v: 1, provider: 'fish', voice: 'v', kind: 'reply', segmentIndex, textLength: 5, outcome, errorCode: null, t: { queued: 0, ...(sounded ? { playbackStart: 100 } : {}) }, hostFirstAudioMs: null, baseLatencyMs: null,
    outputLatencyMs: null, clockLagMs: null, startLeadMs: null, deviceColdStartMs: null, sendToFirstAudioMs: null, interSegmentGapMs: null, stalls: 0, quickEnd: false }, id);
  return { ...w, timers, facts, extras, finish, heard, fact, late: () => w.sent.filter(([, channel]) => channel === 'desk:reply-read-late').map(([to, , id]) => [to, id]),
    rows: () => rows.filter(row => row.type === 'reading-time') as Array<Extract<JournalEntry, { type: 'reading-time' }>>, all: rows };
}
const TEXT = '好呀，等你回来～';

test('no window asks for it: the host plans it again and tells the reading window; that reading is the one row, and says it was late', { timeout: 60_000 }, async () => {
  const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT);
  w.timers.pass(4_000); assert.deepEqual(w.late(), [[CONTROLS, 'r']]);
  const piece = await w.host.next(CONTROLS, 'r'); assert.equal(piece?.text, TEXT);
  w.heard('r'); w.timers.pass(600_000);
  assert.deepEqual(w.rows().map(row => [row.result, row.lateAfter]), [['played', 'not-asked']]); assert.equal(w.late().length, 1);
  assert.match(describeJournalEntry(w.rows()[0], (s, ...v) => s.replace(/\{(\d+)\}/g, (_m, i) => String(v[Number(i)]))), /又补读了一次/);
  w.plans.clear();
});

test('the reading window died: another window that is alive reads it; none alive: one row', () => {
  for (const [dead, reader] of [[[CONTROLS], [[7, 'r']]], [[CONTROLS, 7], []]] as const) {
    const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT);
    for (const win of [w.windows.controls, w.windows.companion]) if ((dead as readonly number[]).includes(win.webContents.id)) win.webContents.isCrashed = () => true;
    w.timers.pass(600_000); assert.deepEqual(w.late(), reader); assert.deepEqual(w.rows().map(row => row.cancelBy), ['not-asked']); w.plans.clear();
  }
});

test('stopped, a newer message, another character, a call, read-aloud off: not read late, one row with that reason', () => {
  const cases: Array<[(w: ReturnType<typeof settledWorld>) => void, string]> = [
    [w => w.host.cancel(undefined, 'stop'), 'stop'], [w => w.host.cancel(undefined, 'newer-line'), 'newer-line'], [w => { w.state.scope = 'other'; }, 'switch'], [w => { w.facts.call = true; }, 'switch'],
    [w => { w.state.voiceOn = false; }, 'switch'], [w => { w.facts.seen = false; }, 'hidden'], [w => { w.extras.fact('reading-dropped', { why: 'chat-busy', id: 'r' }, false); }, 'chat-busy']];
  for (const [what, reason] of cases) {
    const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT); what(w); w.timers.pass(600_000);
    assert.deepEqual(w.late(), [], reason); assert.deepEqual(w.rows().map(row => row.cancelBy), [reason]); w.plans.clear();
  }
});

test('another line of hers sounds: it waits for its turn, then it is read', () => {
  const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT); w.facts.sounding = true;
  w.timers.pass(20_000); assert.deepEqual(w.late(), []); w.facts.sounding = false; w.timers.pass(1_000); assert.deepEqual(w.late(), [[CONTROLS, 'r']]); w.plans.clear();
});

test('no mood reading at the end: the sentence being read is not cut, and a reply that had not begun is read in the voice it was accepted with', async () => {
  const w = settledWorld(); w.accept('r'); const first = w.host.next(CONTROLS, 'r'); w.say('好呀。'); await flush();
  assert.equal((await first)?.text, '好呀。'); w.say('等你回来～'); assert.equal(w.finish('r', '好呀。等你回来～', null), true);
  assert.equal((await w.host.next(CONTROLS, 'r', 0))?.text, '等你回来～'); w.plans.clear();
});

test('her voice for the reply was lost (its style was dropped): read at once in her voice of now', () => {
  const w = settledWorld(); w.accept('r'); w.say(TEXT); w.styles.cancel('r'); assert.equal(w.finish('r', TEXT), false);
  assert.deepEqual(w.late(), [[CONTROLS, 'r']]); w.plans.clear();
});

test('too long to be read: one row says so', () => {
  const long = '好呀，'.repeat(2_500), w = settledWorld(); w.accept('r'); w.say(long); w.finish('r', long); w.timers.pass(600_000);
  assert.deepEqual([w.late(), w.rows().map(row => row.cancelBy)], [[], ['too-long']]); w.plans.clear();
});

test('thirty replies, each with its own fate: thirty rows, none twice', () => {
  const w = settledWorld();
  for (let i = 0; i < 30; i++) {
    const id = 'r' + i; w.accept(id); w.say(TEXT); w.finish(id, TEXT);
    if (i % 5 === 0) w.heard(id); else if (i % 5 === 1) w.host.cancel(undefined, 'stop'); else if (i % 5 === 2) w.host.cancel(id, 'error'); else if (i % 5 === 3) w.timers.pass(2_000);
    w.timers.pass(500); w.host.cancel(undefined, 'newer-line');
  }
  w.timers.pass(600_000); assert.equal(w.rows().length, 30); assert.equal(w.extras.readingLedger.waiting, 0); w.plans.clear();
});

test('a record of a reply that has its row already writes no second one', () => {
  const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT); w.host.cancel(undefined, 'stop'); w.heard('r'); w.timers.pass(600_000);
  assert.deepEqual(w.rows().map(row => row.cancelBy), ['stop']); w.plans.clear();
});

// ---------------------------------------------------------------- the window's half

function windowWorld(state: { drop?: ReadingDropWhy | null; other?: boolean; cut?: boolean } = {}) {
  const read: string[] = [], over: string[] = [], told: Array<[string, string]> = [];
  const late = new LateReading({ obstacle: () => state.drop ?? null, readingOther: () => !!state.other, cut: () => !!state.cut, read: async id => { read.push(id); }, over: id => { over.push(id); }, failed() {}, report: (why, id) => { told.push([why, id]); } });
  return { late, read, over, told };
}
test('the window reads a late reply once; one that sounded here, was cut, or has no place now is not read, and the host hears why', async () => {
  const fine = windowWorld(); assert.equal(fine.late.receive('r'), true); await flush(); assert.deepEqual([fine.read, fine.over, fine.told], [['r'], ['r'], []]);
  const sounded = windowWorld(); sounded.late.heard('r'); assert.equal(sounded.late.receive('r'), false); assert.deepEqual([sounded.read, sounded.told], [[], []]);
  for (const [state, why] of [[{ cut: true }, 'voice-input'], [{ drop: 'chat-busy' }, 'chat-busy'], [{ drop: 'switch' }, 'switch'], [{ drop: 'not-shown' }, 'not-shown'], [{ other: true }, 'chat-busy']] as const) {
    const w = windowWorld(state); assert.equal(w.late.receive('r'), false); assert.deepEqual([w.read, w.told], [[], [[why, 'r']]]);
  }
  for (const bad of [null, 3, '', '../x']) assert.equal(windowWorld().late.receive(bad), false);
});

test('the queue asked for the same reply again starts over without cancelling the plan the host just made', async () => {
  const cancels: unknown[] = []; let answer: (value: null) => void = () => {};
  const queue = new CompletedReplySpeechQueue({ nextReplySpeechSegment: () => new Promise(resolve => { answer = resolve; }), cancelReplySpeech: async (id, by) => { cancels.push([id, by]); } }, async () => {}, () => true);
  void queue.speak('r'); const again = queue.speak('r'); assert.deepEqual(cancels, []); assert.equal(queue.replyId, 'r'); answer(null); await again;
  void queue.speak('a'); void queue.speak('b'); assert.deepEqual(cancels, [['a', 'superseded']], 'another reply still takes its place'); queue.cancel('stop');
});

// ---------------------------------------------------------------- both halves together (review, 2026-12-21)

/** The control window's own queue and stops around the real host: what the host sends reaches them, what they answer reaches the host. */
function bothHalves() {
  const w = settledWorld(), told: Array<[string, unknown]> = [], stopped: string[] = [];
  const queue = new CompletedReplySpeechQueue({ nextReplySpeechSegment: (id, prior) => w.host.next(CONTROLS, id, prior) as never,
    cancelReplySpeech: async (id, by) => { told.push([id, by]); w.host.cancelled(CONTROLS, id, by); } }, () => new Promise(() => {}), () => true);
  const stops = new ReadingStops({ queue, output: { noteStop() {}, stop() { stopped.push('voice'); } }, waiting: () => null, endPause() {}, cancelCues() {}, tellHost: (id, by) => { told.push([id, by]); w.host.cancelled(CONTROLS, id, by); } });
  /** The host's messages to the control window so far, handled in order. */
  let seen = 0;
  const deliver = () => { for (; seen < w.sent.length; seen++) { const [to, channel, value] = w.sent[seen]; if (to !== CONTROLS) continue;
    if (channel === 'desk:reply-speech-cancelled') stops.hostEnded(value as string); else if (channel === 'desk:reply-read-late') void queue.speak(value as string).catch(() => {}); } };
  return { ...w, queue, stops, told, stopped, deliver };
}

for (const by of ['error', 'window'] as const)
  test(`the host loses a reading by accident (${by}): the window stops and says nothing back, and the reply is read late, once, for that reason`, { timeout: 60_000 }, async () => {
    const w = bothHalves(); w.accept('r'); w.bubble.show(null); // her bubble never comes up
    void w.queue.speak('r').catch(() => {}); w.say(TEXT); w.finish('r', TEXT); await flush();
    w.host.cancel('r', by); w.deliver(); await flush();
    assert.deepEqual([w.told, w.stopped, w.queue.replyId], [[], ['voice'], null]);
    w.bubble.show(''); w.timers.pass(5_000); assert.deepEqual(w.late(), [[CONTROLS, 'r']]);
    w.deliver(); await flush(); w.heard('r'); w.timers.pass(600_000);
    assert.deepEqual(w.rows().map(row => [row.result, row.lateAfter]), [['played', by]]); assert.equal(w.late().length, 1); w.plans.clear();
  });

test('a stop of yours still reaches the host with its reason, begun or not, and the reply is not read late', { timeout: 60_000 }, async () => {
  for (const by of ['stop', 'voice-input'] as const) for (const begun of [true, false]) {
    const w = bothHalves(); w.accept('r'); w.bubble.show(null); if (begun) void w.queue.speak('r').catch(() => {}); else w.queue.last = 'r';
    w.say(TEXT); w.finish('r', TEXT); await flush(); w.stops.stop(by); w.deliver(); w.timers.pass(600_000);
    assert.deepEqual([w.late(), w.rows().map(row => row.cancelBy)], [[], [by]], `${by}, begun ${begun}`); w.plans.clear();
  }
});

test('a reading lost before it sounded: the window\'s record of the stopped sentence is not the end of it, also while the reply is still written', () => {
  for (const whole of [true, false]) {
    const w = settledWorld(); w.accept('r'); w.say('好呀。'); if (whole) w.finish('r', '好呀。');
    w.host.cancel('r', 'window'); w.heard('r', 0, 'cancelled', false); if (!whole) w.finish('r', '好呀。');
    w.timers.pass(5_000); assert.deepEqual(w.late(), [[CONTROLS, 'r']]); w.heard('r'); w.timers.pass(600_000);
    assert.deepEqual(w.rows().map(row => [row.result, row.lateAfter]), [['played', 'window']]); w.plans.clear();
  }
  const never = settledWorld(); never.accept('r'); never.say('好呀。'); never.host.cancel('r', 'window'); never.heard('r', 0, 'cancelled', false); never.timers.pass(600_000);
  assert.deepEqual(never.rows().map(row => row.cancelBy), ['window'], 'it was never whole: the accident is its row');
});

test('the window that was to read it dies while it holds or reads a whole reply: another window reads it, unless it was heard', () => {
  for (const [facts, late, rows] of [[['held'], 1, []], [['held', 'start'], 0, ['window']]] as const) {
    const w = settledWorld(); w.extras.readingLedger.expect('r', { sender: CONTROLS, scope: SCOPE, text: TEXT, how: 'voice', inCall: false });
    for (const phase of facts) w.fact('r', phase);
    w.extras.readingLedger.ownerGone(CONTROLS); w.timers.pass(5_000);
    assert.equal(w.late().length, late); assert.deepEqual(w.rows().map(row => row.cancelBy), rows); w.plans.clear();
  }
});

// A spoken reply whose mood reading failed was never begun: nobody froze a voice for it. The host reads it late, in her mood now.
test('a reply that was never begun is read late all the same, however many readings came before it', () => {
  const w = settledWorld(); for (let i = 0; i < 300; i++) w.styles.begin(CONTROLS, `before-${i}`, SCOPE);
  w.extras.readingLedger.expect('r', { sender: CONTROLS, scope: SCOPE, text: TEXT, how: 'voice', inCall: false }, 'no-appraisal');
  w.timers.pass(5_000); assert.equal(w.late().length, 1); w.plans.clear();
});

// A reply spoken to outside a call is read whole: no sentence is asked for, and one record comes at its end.
test('a reply read whole: held for its bubble, a minute aloud: one row, played, and never asked for late', () => {
  const w = settledWorld(); w.extras.readingLedger.expect('r', { sender: CONTROLS, scope: SCOPE, text: TEXT.repeat(40), how: 'voice', inCall: false });
  w.fact('r', 'held'); w.timers.pass(40_000); assert.deepEqual([w.late(), w.rows()], [[], []], 'its words are still running out on screen');
  w.fact('r', 'start'); w.facts.sounding = true; w.timers.pass(12 * 60_000); w.facts.sounding = false; w.heard('r', null); w.timers.pass(600_000);
  assert.deepEqual([w.late(), w.rows().map(row => [row.result, row.lateAfter ?? null])], [[], [['played', null]]]); w.plans.clear();
});

test('a reply whose row says it was not read is not read afterwards: whatever a window holds of it ends, and it gets no first sentence', { timeout: 60_000 }, async () => {
  const w = settledWorld(); w.extras.readingLedger.expect('r', { sender: CONTROLS, scope: SCOPE, text: TEXT, how: 'voice', inCall: false });
  w.fact('r', 'held'); w.timers.pass(6 * 60_000); assert.deepEqual(w.rows().map(row => row.cancelBy), ['never-started']);
  assert.ok(w.sent.some(([to, channel, id]) => to === CONTROLS && channel === 'desk:reply-speech-cancelled' && id === 'r'), 'the window lets go of it');
  w.accept('r'); w.say('好呀。'); w.record('r', '好呀。'); assert.equal(await w.host.next(CONTROLS, 'r'), null); w.plans.clear();
});

test('a stale word about another reply says nothing about this one: a cancel without a reason changes nothing', () => {
  const w = settledWorld(); w.accept('r'); w.say(TEXT); w.finish('r', TEXT); w.extras.fact('reading-dropped', { why: 'chat-busy' }, false);
  w.host.cancelled(CONTROLS, 'r', null); w.timers.pass(4_000); assert.equal(w.extras.readingLedger.lateAfter('r'), 'not-asked'); assert.equal(w.late().length, 1); w.plans.clear();
});

test('a newer message settles what still waits, also when the host plans another reply now', () => {
  const w = settledWorld(); w.accept('a'); w.say(TEXT); w.finish('a', TEXT); w.facts.sounding = true; w.accept('b'); w.say(TEXT); w.finish('b', TEXT);
  w.host.cancel(undefined, 'newer-line'); w.facts.sounding = false; w.timers.pass(600_000);
  assert.deepEqual([w.late(), w.rows().map(row => row.cancelBy)], [[], ['newer-line', 'newer-line']]); w.plans.clear();
});

test('a line read whole is this window\'s too: the host ends it here, and another id ends nothing', async () => {
  const log: string[] = [], queue = { replyId: null, last: null, cancel: (by: string) => { log.push('cancel ' + by); }, hostEnded: (id: string) => { log.push('host ' + id); } };
  const stops = new ReadingStops({ queue, output: { noteStop() {}, stop() { log.push('silent'); } }, waiting: () => null, endPause() {}, cancelCues() {}, tellHost: (id, by) => { log.push(`tell ${id} ${by}`); } });
  void stops.readWhole('v', new Promise(() => {})); assert.equal(stops.hostEnded('other'), false); assert.deepEqual(log, []);
  assert.equal(stops.hostEnded('v'), true); assert.deepEqual(log, ['host v', 'silent']); assert.equal(stops.hostEnded('v'), false);
  void stops.readWhole('v', new Promise(() => {})); log.length = 0; stops.stop('stop'); assert.deepEqual(log, ['tell v stop', 'cancel stop', 'silent']);
  await stops.readWhole('w', Promise.resolve()); assert.equal(stops.hostEnded('w'), false, 'it had ended by itself');
});

test('her voice says a whole reply sounds, once and at its start; a sentence of the plan and a preview say nothing of the kind', () => {
  const log: unknown[] = [], options = { onSegmentHeard: (fact: unknown) => { log.push(fact); }, onWholeHeard: (id: string) => { log.push(id); throw new Error('listener'); } };
  for (const phase of ['start', 'end', 'skip'] as const) reportHeard(options, { replyId: 'v' }, phase);
  reportHeard(options, { replyId: 'r', segmentIndex: 0 }, 'start'); reportHeard(options, undefined, 'start');
  assert.deepEqual(log, ['v', { replyId: 'r', segmentIndex: 0, phase: 'start' }]);
});
