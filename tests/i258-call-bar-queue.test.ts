// no-pet-ok-file: the window-kind value 'pet' of the small window
/** I-258 block 2: the call's hints take turns, wait for the first turn, empty on hang-up; one status line beside the button. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CallBarQueue } from '../src/voice/voice-call/call-bar-queue';
import { callStatusLine } from '../src/voice/voice-call/call-status-line';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { CALL_DEVICES_KNOBS } from '../shared/behaviors/call-devices/knobs';
import { VOICE_CALL_TEXT } from '../shared/voice/voice-call';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

/** A drawing that records what is on screen the way CallDeviceBar does: lines pile up until clear(). */
function screen() {
  const lines: string[] = [];
  let answerCard: ((value: 'yes' | 'no' | 'later') => void) | null = null;
  return {
    lines, answer: (value: 'yes' | 'no' | 'later') => answerCard?.(value),
    inner: { line: (text: string) => { lines.push(text); }, card: (text: string, answer: (value: 'yes' | 'no' | 'later') => void) => { lines.push(text); answerCard = answer; }, clear: () => { lines.length = 0; } },
  };
}
function clock() {
  const timers: Array<{ at: number; run(): void; id: number }> = []; let now = 0, next = 1;
  return {
    set: (run: () => void, ms: number) => { const id = next++; timers.push({ at: now + ms, run, id }); return id; },
    clear: (id: unknown) => { const at = timers.findIndex(timer => timer.id === id); if (at >= 0) timers.splice(at, 1); },
    advance(ms: number) { const end = now + ms; for (;;) { timers.sort((a, b) => a.at - b.at); const due = timers[0]; if (!due || due.at > end) break; now = due.at; timers.shift(); due.run(); } now = end; },
    get waiting() { return timers.length; },
  };
}
function setup(noticeMs = 1000, settleMs = 5000) {
  const view = screen(), time = clock();
  const queue = new CallBarQueue({ inner: view.inner, timers: time, noticeMs, settleMs });
  return { view, time, queue };
}

test('right after connecting nothing shows; the first turn done releases the first hint', () => {
  const { view, queue } = setup();
  queue.connected();
  queue.line('headphones hint');
  assert.deepEqual(view.lines, [], 'still settling');
  queue.firstTurnDone();
  assert.deepEqual(view.lines, ['headphones hint']);
});

test('nobody talking: the first hint comes after settleMs, not before', () => {
  const { view, time, queue } = setup(1000, 5000);
  queue.connected(); queue.line('hint');
  time.advance(4999); assert.deepEqual(view.lines, []);
  time.advance(2); assert.deepEqual(view.lines, ['hint']);
});

test('only one hint is on screen at a time; plain lines fold away and the next one comes', () => {
  const { view, time, queue } = setup(1000);
  queue.connected(); queue.firstTurnDone();
  queue.line('one'); queue.line('two');
  assert.deepEqual(view.lines, ['one']);
  time.advance(1001); assert.deepEqual(view.lines, ['two']);
  time.advance(1001); assert.deepEqual(view.lines, [], 'the last one folds away and nothing is left behind');
});

test('the question goes first and nothing pushes it off until it is answered (folded or not)', () => {
  const { view, time, queue } = setup(1000);
  queue.connected(); queue.firstTurnDone();
  queue.line('hint');
  let answered = '';
  queue.card('change the microphone?', value => { answered = value; queue.clear(); });
  assert.deepEqual(view.lines, ['change the microphone?'], 'the question took the place of the hint at once');
  queue.line('another hint'); time.advance(60_000);
  assert.deepEqual(view.lines, ['麦克风可以换一个'], 'a long time passes: folded, still in its place');
  view.answer('no');
  assert.equal(answered, 'no');
  assert.deepEqual(view.lines, ['hint'], 'after the answer the hint that gave way comes back');
  time.advance(1001); assert.deepEqual(view.lines, ['another hint']);
});

test('a question that arrives while settling still comes before the plain lines that arrived first', () => {
  const { view, queue } = setup();
  queue.connected(); queue.line('headphone hint'); queue.card('change the microphone?', () => {});
  queue.firstTurnDone();
  assert.deepEqual(view.lines, ['change the microphone?']);
});

test('Claude\'s reading replaces the keyword question (shown or waiting) instead of adding a second one', () => {
  const { view, queue } = setup();
  queue.connected(); queue.card('keyword question', () => {}); queue.card('Claude question', () => {});
  assert.equal(queue.pending, 1, 'one question waiting while settling');
  queue.firstTurnDone(); assert.deepEqual(view.lines, ['Claude question']);
  queue.card('Claude again', () => {});
  assert.deepEqual(view.lines, ['Claude again']); assert.equal(queue.pending, 0);
});

test('a plain line\'s own button (「不再提醒」) ends it and the next one shows', () => {
  const { view, queue } = setup();
  queue.connected(); queue.firstTurnDone();
  queue.line('speakers hint', { label: 'off', run: () => queue.clear() }); queue.line('headset note');
  assert.deepEqual(view.lines, ['speakers hint']);
  queue.clear();
  assert.deepEqual(view.lines, ['headset note']);
});

test('hanging up empties the screen and the queue; the next call starts quiet again', () => {
  const { view, time, queue } = setup(1000, 5000);
  queue.connected(); queue.firstTurnDone();
  queue.card('question', () => {}); queue.line('hint');
  queue.hangUp();
  assert.deepEqual(view.lines, []); assert.equal(queue.pending, 0); assert.equal(queue.current, null);
  time.advance(60_000); assert.deepEqual(view.lines, [], 'no timer brings anything back');
  queue.connected(); queue.line('new call hint');
  assert.deepEqual(view.lines, [], 'quiet right after connecting again');
});

test('the knobs are sane (hints stay long enough to read; the settle wait is longer)', () => {
  assert.ok(CALL_DEVICES_KNOBS.noticeShowMs >= 5000);
  assert.ok(CALL_DEVICES_KNOBS.settleMs > CALL_DEVICES_KNOBS.noticeShowMs);
});

test('status line: in the small window a call says it once, beside the button', () => {
  const texts = { herTurnText: 'she is talking', listeningText: 'listening' };
  assert.deepEqual(callStatusLine({ merge: true, message: 'she is talking', ...texts }), { show: '', herTurn: true });
  assert.deepEqual(callStatusLine({ merge: true, message: 'listening', ...texts }), { show: '', herTurn: false });
  assert.deepEqual(callStatusLine({ merge: true, message: 'The volume is low', ...texts }), { show: 'The volume is low', herTurn: false }, 'a real problem still shows');
  assert.deepEqual(callStatusLine({ merge: false, message: 'she is talking', ...texts }), { show: 'she is talking', herTurn: false }, 'other windows unchanged');
});

/** A just-enough fake page for CallControls with a slot (the mark and the button). */
function fakeElement(): any {
  const element: any = { children: [] as unknown[], hidden: false, textContent: '', title: '', className: '', disabled: false, attributes: {} as Record<string, string>,
    classList: { toggle() {} }, setAttribute(name: string, value: string) { this.attributes[name] = value; }, append(...nodes: unknown[]) { this.children.push(...nodes); }, replaceChildren() { this.children = []; },
    querySelector: () => null, remove() {} };
  element.ownerDocument = { createElement: fakeElement };
  return element;
}

async function callWindow(windowKind: 'pet' | 'controls') {
  let push: (view: unknown) => void = () => {};
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => name === 'getVoiceCall' ? Promise.resolve({ on: false, owner: null, since: null, ended: null, fillers: null })
    : name === 'onVoiceCall' ? (push = args[0] as typeof push, () => {}) : Promise.resolve(null) });
  (globalThis as any).document = { createElement: fakeElement, body: fakeElement() };
  const controls = new CallControls({ windowKind, api: api as never, audio: { duck() {}, sinkChanged() {} } as never, voice: () => DEFAULT_SETTINGS.voice,
    media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => false, notify() {} });
  const slot = fakeElement();
  await controls.init(slot);
  const mark = slot.children[1];
  const on = { on: true, owner: windowKind, since: 1, ended: null, fillers: null };
  return { controls, mark, connect: () => push(on), hangUp: () => push({ on: false, owner: null, since: null, ended: 'user', fillers: null }) };
}

test('CallControls: no hint until the first turn is done; hanging up empties the queue', async () => {
  const call = await callWindow('pet');
  call.connect();
  const queue = call.controls.hintQueue!;
  queue.line('a hint'); assert.equal(queue.current, null, 'just connected');
  call.controls.replyDone(); assert.equal(queue.current, null, 'her reply alone is not a turn: the user has not spoken');
  call.controls.text(); call.controls.replyDone();
  assert.equal(queue.current, 'a hint', 'the user spoke and she answered');
  call.hangUp();
  assert.equal(queue.current, null); assert.equal(queue.pending, 0);
});

test('CallControls: nobody talks after connecting: the first hint comes after settleMs (the controller starts the wait)', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = await callWindow('controls');
  call.connect();
  const queue = call.controls.hintQueue!;
  queue.line('a hint');
  t.mock.timers.tick(CALL_DEVICES_KNOBS.settleMs - 1); assert.equal(queue.current, null);
  t.mock.timers.tick(2); assert.equal(queue.current, 'a hint');
});

test('CallControls (small window): one status line; she is talking → the button\'s line says so, then back to listening', async () => {
  const call = await callWindow('pet');
  call.connect();
  assert.equal(call.mark.textContent, VOICE_CALL_TEXT.connecting, 'nothing is heard yet: it does not say 在听 (2026-12-22)');
  const her = (await import('../shared/foundation/ui-language')).t('voice.capture.callReading');
  assert.equal(call.controls.voiceLine(her), '', 'the line below the chat stays quiet');
  assert.equal(call.mark.textContent, VOICE_CALL_TEXT.herTurn);
  assert.ok(call.mark.title.length > 0, 'the tooltip keeps the "start talking and she stops" sentence');
  call.controls.voiceLine((await import('../shared/foundation/ui-language')).t('voice.capture.listening'));
  assert.equal(call.mark.textContent, VOICE_CALL_TEXT.listening);
});

test('CallControls (control window): the voice status line is left alone', async () => {
  const call = await callWindow('controls');
  call.connect();
  const her = (await import('../shared/foundation/ui-language')).t('voice.capture.callReading');
  assert.equal(call.controls.voiceLine(her), her);
  assert.equal(call.mark.textContent, VOICE_CALL_TEXT.listening);
});

// 2026-12-30: nobody clicked, so the question stops taking room.
test('an unanswered question folds to one line; 「看看」 opens it again and then it stays', () => {
  const view = screen(), time = clock();
  let open: (() => void) | undefined;
  const queue = new CallBarQueue({ timers: time, noticeMs: 1000, settleMs: 5000,
    inner: { ...view.inner, line: (text, action) => { view.inner.line(text); open = action?.run; } } });
  queue.connected(); queue.firstTurnDone();
  queue.card('change the microphone?', () => {});
  time.advance(999); assert.deepEqual(view.lines, ['change the microphone?']);
  time.advance(2); assert.deepEqual(view.lines, ['麦克风可以换一个']);
  open!(); assert.deepEqual(view.lines, ['change the microphone?']);
  time.advance(60_000); assert.deepEqual(view.lines, ['change the microphone?']);
  queue.hangUp(); assert.deepEqual(view.lines, []);
  queue.connected(); queue.firstTurnDone(); queue.card('again?', () => {}); queue.clear();
  time.advance(2000); assert.deepEqual(view.lines, [], 'answered: no folded line comes back');
});
