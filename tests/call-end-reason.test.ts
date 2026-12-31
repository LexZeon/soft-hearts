// A call that ends by itself says why (12-21): docs/claude/2026-12-21-call-end-reason.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import { VOICE_CALL_END_REASONS, VOICE_CALL_TEXT, callEndLine, type VoiceCallEndReason } from '../shared/voice/voice-call';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { UnboundCallEnd } from '../electron/unbound/call-end-notice';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';
import { CallEndedLine } from '../src/voice/voice-call/call-ended-line';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { MediaInput } from '../src/senses/MediaInput';

const HERS = 'pet' as const; // no-pet-ok: the call host's name for her companion window (VoiceCallOwner)
const SILENT: readonly VoiceCallEndReason[] = ['user', 'quit'];

test('every way a call ends by itself has its own line, in Chinese and English; the user hanging up and quitting say nothing', () => {
  const seen = new Set<string>();
  for (const reason of VOICE_CALL_END_REASONS) {
    const line = callEndLine(true, { on: false, ended: reason });
    if (SILENT.includes(reason)) { assert.equal(line, null, reason); continue; }
    assert.ok(line && line.includes('挂断'), `${reason}: ${line}`);
    assert.ok(!seen.has(line), `${reason} shares a line: ${line}`); seen.add(line);
    assert.ok(ENGLISH_UI_COPY[line], `${reason} has no English`);
    assert.ok(ENGLISH_UI_COPY[line].length <= 120 && line.length <= 120, `${reason} is too long for her bubble`);
    assert.equal(callEndLine(false, { on: false, ended: reason }), null, 'a window that saw no call says nothing');
    assert.equal(callEndLine(true, { on: true, ended: null }), null);
  }
  assert.ok(ENGLISH_UI_COPY[VOICE_CALL_TEXT.title], 'the call button\'s tooltip has English');
});

test('the journal keeps and words every end reason, in both languages', () => {
  try {
    for (const reason of VOICE_CALL_END_REASONS) {
      const entry = buildJournalEntry({ type: 'voice-call', characterId: 'c', event: 'end', reason, seconds: 3, turns: 0, bargeIns: 0 }, Date.now());
      assert.ok(entry, reason);
      setUiLanguage('en');
      assert.doesNotMatch(describeJournalEntry(entry!, key => ENGLISH_UI_COPY[key] ?? key), /[一-龥]/u, reason);
      setUiLanguage('zh-CN');
    }
  } finally { setUiLanguage('zh-CN'); }
});

// ---------------------------------------------------------------- the host's call: the true cause

function controller(owner: typeof HERS | 'controls' = HERS, hangUpMs: number | null = null) {
  let now = 0;
  const state = { voice: { on: true, owner: owner as typeof HERS | 'controls' | null }, shown: true };
  const c = new VoiceCallController({ now: () => now, timers: { set: () => 0, clear() {} }, voiceInput: () => ({ ...state.voice }), turnOnVoice: () => true,
    turnOffVoice: () => { state.voice = { on: false, owner: null }; }, windowShown: (who: string) => state.shown || (who === HERS && owner === 'controls'), asleep: () => false, fillers: () => null, keepWarm() {},
    silenceHangUpMs: () => hangUpMs, publish() {} });
  const off = () => { state.voice = { on: false, owner: null }; c.check(); };
  return { c, state, off, pass: (ms: number) => { now += ms; } };
}

test('the cause of the microphone closing is the call\'s reason; without one it is voice input off; a cause never outlives its action', async () => {
  const h = controller();
  await h.c.start(HERS, 'button');
  h.c.because('mic', h.off);
  assert.equal(h.c.view().ended, 'mic');
  const next = controller();
  await next.c.start(HERS, 'button');
  next.c.because('character', () => next.c.because('settings', () => { /* nothing closes */ }));
  next.off();
  assert.equal(next.c.view().ended, 'voice-off');
  const nested = controller();
  await nested.c.start(HERS, 'button');
  nested.c.because('character', () => nested.c.because('settings', nested.off));
  assert.equal(nested.c.view().ended, 'character', 'the outer, first cause is the true one');
});

test('a window that left the screen is the reason even though hiding it also closed the microphone; the control window is named as itself', async () => {
  for (const [owner, reason] of [[HERS, 'hidden'], ['controls', 'controls-hidden']] as const) {
    const h = controller(owner);
    await h.c.start(owner, 'button');
    h.state.shown = false; h.off();
    assert.equal(h.c.view().ended, reason);
  }
});

test('computer sleep: an end it caused says so; one that was due before it, or comes long after, does not', async () => {
  const MIN = 60_000;
  const slept = controller(HERS, 5 * MIN);
  await slept.c.start(HERS, 'button');
  slept.pass(MIN); slept.c.suspended(); slept.pass(60 * MIN); slept.c.resumed();
  assert.equal(slept.c.check(), 'silence');
  assert.equal(slept.c.view().ended, 'suspend');
  const due = controller(HERS, 5 * MIN);
  await due.c.start(HERS, 'button');
  due.pass(6 * MIN); due.c.suspended(); due.pass(MIN); due.c.resumed(); due.c.check();
  assert.equal(due.c.view().ended, 'silence');
  // A short sleep, then an ordinary silence that runs out long after waking; and one that ran out in the sleep, resume not yet told.
  const short = controller(HERS, 5 * MIN);
  await short.c.start(HERS, 'button');
  short.pass(MIN); short.c.suspended(); short.pass(10_000); short.c.resumed(); short.pass(5 * MIN);
  assert.equal(short.c.check(), 'silence');
  assert.equal(short.c.view().ended, 'silence');
  const early = controller(HERS, 5 * MIN);
  await early.c.start(HERS, 'button');
  early.pass(MIN); early.c.suspended(); early.pass(60 * MIN); early.c.check();
  assert.equal(early.c.view().ended, 'suspend', 'a check before the resume event: the time ran out in the sleep');
  const lost = controller();
  await lost.c.start(HERS, 'button');
  lost.c.suspended(); lost.pass(60 * MIN); lost.c.resumed(); lost.pass(2000); lost.c.because('mic', lost.off);
  assert.equal(lost.c.view().ended, 'suspend');
  const later = controller();
  await later.c.start(HERS, 'button');
  later.c.suspended(); later.c.resumed(); later.pass(10 * MIN); later.c.because('mic', later.off);
  assert.equal(later.c.view().ended, 'mic');
  const spoke = controller();
  await spoke.c.start(HERS, 'button');
  spoke.c.suspended(); spoke.c.resumed(); spoke.c.heard(); spoke.c.because('mic', spoke.off);
  assert.equal(spoke.c.view().ended, 'mic', 'the user spoke after waking: the sleep is behind');
  const user = controller();
  await user.c.start(HERS, 'button');
  user.c.suspended(); user.c.resumed();
  assert.equal(user.c.stop('user').ended, 'user');
});

test('the voice host passes why it closed the microphone', () => {
  const closed: unknown[] = [];
  const host = new VoiceChatHost({ media: () => ({ voiceInput: true, voiceOwner: HERS }), turnOffVoiceInput: (owner: string, ends?: string) => { closed.push([owner, ends]); },
    broadcast() {} } as never);
  const inner = host as unknown as { captureValue: unknown; pipeline: { cancel(): void } };
  inner.pipeline.cancel = () => {};
  const capture = () => { inner.captureValue = { sender: 1, owner: HERS, binding: { captureSessionId: 'c', epoch: 'e' } }; };
  capture(); host.revoke('scope-change', false, 'character');
  capture(); host.revoke('voice-off');
  capture(); host.revoke('scope-change', true, 'character');
  assert.deepEqual(closed, [[HERS, 'character'], [HERS, undefined]]);
});

// ---------------------------------------------------------------- where the line is shown

test('her Unbound screen says the line once when a call ends, never for a hang-up or a repeated view', () => {
  const said: string[] = [];
  const relay = new UnboundCallEnd({ notice: text => { said.push(text); } });
  relay.broadcast('desk:voice-call', { on: true, ended: null });
  relay.broadcast('desk:stream', { on: false, ended: 'mic' });
  assert.deepEqual(said, []);
  relay.broadcast('desk:voice-call', { on: false, ended: 'mic' });
  relay.broadcast('desk:voice-call', { on: false, ended: 'mic' }); // listening for her name republishes the last end
  assert.deepEqual(said, [VOICE_CALL_TEXT.ended.mic]);
  relay.broadcast('desk:voice-call', { on: true, ended: null });
  relay.broadcast('desk:voice-call', { on: false, ended: 'user' });
  assert.equal(said.length, 1);
});

test('the view says the call\'s window is off screen until it is back, and tells the windows then', async () => {
  for (const owner of [HERS, 'controls'] as const) {
    let now = 0, shown = true;
    const views: { on: boolean; away?: string; ended: string | null }[] = [];
    const c = new VoiceCallController({ now: () => now, timers: { set: () => 0, clear() {} }, voiceInput: () => ({ on: true, owner }), turnOnVoice: () => true,
      turnOffVoice() {}, windowShown: who => who !== owner || shown, asleep: () => false, fillers: () => null, keepWarm() {}, publish: view => { views.push(view); } });
    await c.start(owner, 'button');
    shown = false; c.check();
    assert.equal(views.at(-1)!.away, owner);
    const published = views.length;
    now += 8000; c.check();
    assert.equal(views.length, published, 'still off screen: nothing to say');
    shown = true; c.check();
    assert.equal(views.length, published + 1);
    assert.equal(views.at(-1)!.away, undefined);
    assert.equal(views.at(-1)!.ended, c.view().ended);
    await c.start(owner, 'button');
    c.stop('silence');
    assert.equal(views.at(-1)!.away, undefined, 'a window on screen is never called away');
  }
});

test('a line for a window off screen waits until the host says it is back, once; a new call drops it', () => {
  const shown: string[] = [];
  const line = new CallEndedLine(text => { shown.push(text); });
  line.say('one', false); assert.deepEqual(shown, ['one']);
  line.say('two', true); assert.deepEqual(shown, ['one']);
  line.back(); line.back(); assert.deepEqual(shown, ['one', 'two']);
  line.say('three', true); line.started(); line.back(); assert.deepEqual(shown, ['one', 'two']);
});

async function windowOfCall(windowKind: typeof HERS | 'controls') {
  const lines: string[] = [], notices: string[] = [];
  let push: ((view: unknown) => void) | null = null;
  const off = { on: false, owner: null, since: null, ended: null, fillers: null };
  const controls = new CallControls({ windowKind,
    api: { getVoiceCall: async () => off as never, setVoiceCall: async () => off as never, onVoiceCall: callback => { push = callback as never; return () => {}; },
      voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, prepareVoiceCallFillers: async () => ({ generated: 0, failed: 0 }), noteJournalFact: async () => undefined },
    audio: { sinkChanged() {}, duck() {} } as never, voice: () => ({ enabled: false }) as never, media: () => null, replyBusy: () => false,
    notify: text => { notices.push(text); }, endLine: text => { lines.push(text); } });
  if (windowKind === HERS) {
    const g = globalThis as Record<string, unknown>, before = g.document;
    g.document = { createElement: () => ({ setAttribute() {} }), body: { append() {} } };
    try { await controls.init(null); } finally { g.document = before; }
  } else await controls.init(null);
  const view = (on: boolean, over: Record<string, unknown> = {}) => push!({ on, owner: on ? 'controls' : null, since: on ? 1 : null, ended: null, fillers: null, ...over });
  return { view, lines, notices };
}

test('CallControls: the call\'s window and the other one both show why it ended, not for a hang-up, not as a silenced notice', async () => {
  for (const windowKind of ['controls', HERS] as const) {
    const w = await windowOfCall(windowKind);
    w.view(true); w.view(false, { ended: 'recognition' });
    assert.deepEqual(w.lines, [VOICE_CALL_TEXT.ended.recognition], windowKind);
    assert.deepEqual(w.notices, []);
    w.view(true); w.view(false, { ended: 'user' });
    w.view(false, { ended: 'mic' });
    assert.equal(w.lines.length, 1, windowKind);
  }
});

test('CallControls: her hidden companion window does not save a line her Unbound screen already showed', async () => {
  const w = await windowOfCall(HERS);
  w.view(true, { owner: HERS, out: true });
  w.view(false, { ended: 'silence' }); w.view(false, { ended: 'silence' });
  assert.deepEqual(w.lines, []);
});

test('CallControls: the window the call lived in, hidden by the host\'s word, shows the line when the host says it is back', async () => {
  for (const [windowKind, other] of [[HERS, 'controls'], ['controls', HERS]] as const) {
    const w = await windowOfCall(windowKind);
    w.view(true, { owner: windowKind }); w.view(false, { ended: 'hidden', away: windowKind });
    w.view(false, { ended: 'hidden', away: windowKind });
    assert.deepEqual(w.lines, [], windowKind);
    w.view(false, { ended: 'hidden' }); w.view(false, { ended: 'hidden' });
    assert.deepEqual(w.lines, [VOICE_CALL_TEXT.ended.hidden], windowKind);
    w.view(true, { owner: other }); w.view(false, { ended: 'hidden', away: other });
    assert.equal(w.lines.length, 2, 'the other window says it at once');
  }
});

test('the companion shows the call line in ordinary mode while other failure notices stay silent; fixed guidance already up is kept', () => {
  class Element {
    textContent = ''; hidden = false; private names = new Set<string>();
    get className() { return [...this.names].join(' '); } set className(value: string) { this.names = new Set(value.split(/\s+/).filter(Boolean)); }
    classList = { contains: (name: string) => this.names.has(name), remove: (name: string) => this.names.delete(name) };
    addEventListener() {} removeEventListener() {} removeAttribute() {}
  }
  const nodes = Object.fromEntries(['toast', 'notice-details', 'notice-detail-panel', 'notice-detail-text', 'notice-detail-close'].map(key => [key, new Element()]));
  const notice = new ImmersiveNotice({ getElementById: (id: string) => nodes[id] } as unknown as Document, { quietOrdinaryFailures: true });
  try {
    notice.publish('raw failure', true);
    assert.equal(nodes.toast.classList.contains('show'), false);
    notice.publishAlongside('麦克风断开了，通话已挂断。');
    assert.equal(nodes.toast.textContent, '麦克风断开了，通话已挂断。'); assert.equal(nodes.toast.classList.contains('show'), true);
    notice.setDeveloperMode(false);
    assert.equal(nodes.toast.classList.contains('show'), true, 'a mood broadcast re-sends the mode');
    notice.publishAction('语音识别要先下载。');
    notice.publishAlongside('语音识别出了问题，通话已挂断。');
    assert.equal(nodes.toast.textContent, '语音识别出了问题，通话已挂断。 语音识别要先下载。');
  } finally { notice.dispose(); }
});

// ---------------------------------------------------------------- the window's microphone says why it stopped

test('the call window tells the host why its microphone stopped, before the capture is cancelled', () => {
  const g = globalThis as Record<string, unknown>, before = g.window;
  const signals: string[] = [];
  g.window = { desktop: { signalVoiceCapture: async (_id: string, signal: string) => { signals.push(signal); return true; } } };
  try {
    const run = (fail: (input: MediaInput) => void) => {
      signals.length = 0;
      const input = new MediaInput({ windowKind: HERS, onError() {}, onStatus() {}, onTranscript() {} } as never);
      Object.assign(input as never, { voiceWanted: true, voiceBinding: { captureSessionId: 'c', epoch: 'e' } });
      fail(input);
      return [...signals];
    };
    const inner = (input: MediaInput) => input as unknown as { fail(error: unknown, feature: string, revision: number): void; voiceRevision: number };
    assert.deepEqual(run(input => input.receiveVoiceFault({ type: 'fault', owner: HERS, epoch: 'e' } as never)), ['recognition-failed', 'cancel']);
    assert.deepEqual(run(input => inner(input).fail(Error('worklet'), 'voiceInput', inner(input).voiceRevision)), ['capture-failed', 'cancel']);
  } finally { g.window = before; }
});

/** tests/helpers/app-stand-in/call-ends.ts: electron/main.ts booted with the stand-ins, one call per way of ending it. */
const callEnds = () => runScenario('call-ends.ts', 'CALL-END-REPORT');

test('in the whole app the true reason reaches the call: typing, a new conversation, sleep, the window hidden and back; another character does not end it', { timeout: standInTimeout() }, async () => {
  const { character, back, model, noCall, said, voiced, ...report } = await callEnds();
  // I-298: the call goes on, on the same microphone, with a new capture for her; hanging up then closes it at once.
  for (const [name, went] of Object.entries({ character, back, model })) assert.deepEqual(went, { on: true, micClosed: false, ended: false, moved: true, hears: true, sameMic: true, leftTaken: true,
    afterHangUp: [false, 'user', false, false] }, name);
  assert.deepEqual(said, { taken: true, shown: true, on: true, old: false, odd: false }, 'what a switch gave back, sent in the call, is said in it');
  assert.deepEqual(voiced, [true, false], 'a voice begins with T held: only the open capture\'s own word');
  assert.equal(noCall, false, 'outside a call a switch still turns voice input off');
  assert.deepEqual(Object.fromEntries(Object.entries(report).map(([act, view]) => [act, [view.on, view.ended, view.away ?? null]])), {
    typed: [false, 'message', null],
    newConversation: [false, 'conversation', null],
    slept: [false, 'suspend', null],
    hidden: [false, 'controls-hidden', 'controls'],
    shownAgain: [false, 'controls-hidden', null],
  });
});

test('the other places that close the microphone say why', () => {
  // Reads as text: the places the app run above cannot reach (test-affected selects this test when they change).
  const has = (file: string, text: RegExp) => assert.match(readFileSync(file, 'utf8'), text, file);
  has('electron/brain/chat-cancel.ts', /revokeVoice\('stop-generation', false, 'stopped'\)/);
  has('electron/wiring/senses-voice-input-wiring.ts', /revokeVoice\('voice-off', false, 'settings'\)/);
  has('electron/wiring/senses-listen-wiring.ts', /voiceCallBecause\(micEndReason\(deviceLost\),/);
  has('electron/voice/voice-chat-host.ts', /this\.revoke\('stop-generation', false, 'reply'\)/);
  has('electron/voice/voice-leg-run.ts', /host\.revoke\('stop-generation', false, 'reply'\)/);
  has('electron/wiring/shell-wiring.ts', /\)\)\.broadcast\(channel, value\)/);
});
