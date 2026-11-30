// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 1 (docs/claude/2026-11-28-i259-round1.md): the talk bar. The talk box says the one status of the moment (the first-time words, the
// call's status, 「等待麦克风就绪…」 at connect), the call tells the bar, the stop key shows by itself while she speaks, and the bar paints its own background.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { FakeElement } from './helpers/pet-window-dom';
import { css, memory, smallWindow } from './helpers/i259-small-window';
import { FIRST_MESSAGE_KEY, barPlaceholder, callPhase, isFirstTime, markFirstMessageSent, type BarTexts } from '../src/stage/window-controls/bottom-bar';
import { callStatusLine } from '../src/voice/voice-call/call-status-line';
import { WINDOW_UI_ALL_OFF } from '../shared/stage';

const TEXTS: BarTexts = { base: 'Talk to her…', first: 'Talk to her here', waiting: 'Waiting for the microphone…', listening: 'In a call · listening', her: 'In a call · she is speaking' };


test('talk bar: the talk box says the one status of the moment', () => {
  const state = (inCall: boolean, herTurn = false, waiting = false) => callPhase({ inCall, herTurn, waiting });
  assert.equal(barPlaceholder(state(false), false, TEXTS), TEXTS.base);
  assert.equal(barPlaceholder(state(false), true, TEXTS), TEXTS.first, 'before the first message: 在这里和她说话');
  assert.equal(barPlaceholder(state(true), false, TEXTS), TEXTS.listening);
  assert.equal(barPlaceholder(state(true, true), false, TEXTS), TEXTS.her);
  assert.equal(barPlaceholder(state(true, false, true), false, TEXTS), TEXTS.waiting, 'connecting: the waiting words are this same place, not a line of their own');
  assert.equal(barPlaceholder(state(true), true, TEXTS), TEXTS.listening, 'a call\'s status beats the first-time words');
  assert.equal(barPlaceholder(state(false, true, true), false, TEXTS), TEXTS.base, 'not in a call: the call flags are ignored');
});

test('talk bar: "first time" is a flag, not a count; unreadable storage reads as not yet', () => {
  const store = memory();
  assert.equal(isFirstTime(store), true);
  markFirstMessageSent(store);
  assert.equal(store.map.get(FIRST_MESSAGE_KEY), '1');
  assert.equal(isFirstTime(store), false);
  assert.equal(isFirstTime(null), true);
  assert.equal(isFirstTime({ getItem: () => { throw new Error('private'); }, setItem() {} }), true);
});

test('call status line: with the talk bar the waiting words leave the line below the chat; without it they stay; nothing else changes', () => {
  const texts = { herTurnText: 'she talks', listeningText: 'listening', waitingText: 'waiting for the mic' };
  assert.deepEqual(callStatusLine({ merge: true, message: 'waiting for the mic', foldWaiting: true, ...texts }), { show: '', herTurn: false, waiting: true });
  assert.deepEqual(callStatusLine({ merge: true, message: 'waiting for the mic', ...texts }), { show: 'waiting for the mic', herTurn: false }, 'switch off: as I-258 left it');
  assert.deepEqual(callStatusLine({ merge: false, message: 'waiting for the mic', foldWaiting: true, ...texts }), { show: 'waiting for the mic', herTurn: false }, 'other windows unchanged');
  assert.deepEqual(callStatusLine({ merge: true, message: 'The volume is low', foldWaiting: true, ...texts }), { show: 'The volume is low', herTurn: false }, 'a real problem still shows');
});

test('talk bar stylesheet: the status gap, the stop key by itself, send replaced by stop, one painted pill', () => {
  assert.match(css, /\.pet-chat\.ub-bar>\.ub-bar-pill\s*\{[^}]*background:#15222cf2/, 'the bar paints its own background as a real element');
  assert.match(css, /\.pet-chat\.ub-bar #stop-chat:not\(\.hidden\)\s*\{[^}]*opacity:1;[^}]*pointer-events:auto/, 'she speaks: the stop key shows even when the bar is not in sight');
  assert.match(css, /\.pet-chat\.ub-bar \.voice-action-slot \.voice-call-mark\s*\{\s*display:none/, 'the status is the talk box\'s placeholder, not a second line beside the button');
  assert.match(css, /grid-template-areas:"hint hint hint hint hint" "att att att att att" "call input look lookme send" "foot foot foot foot foot"/, 'phone, talk box, send on one line; hints above');
  assert.match(css, /\.voice-call-button\s*\{[^}]*margin:0 4px 0 6px/, 'the hang-up key has its own space beside the talk box');
  assert.match(css, /#chat-input\s*\{[^}]*position:relative/, 'the talk box sits above the pill (its backdrop filter paints over unpositioned siblings: seen in the real window)');
  assert.match(css, /:is\(#send-chat, #stop-chat\)\s*\{[^}]*position:relative/, 'send and stop sit above the pill too');
});

test('switches: only the talk bar on changes the talk bar and nothing else', t => {
  const w = smallWindow(t, { ...WINDOW_UI_ALL_OFF, registry: true, bottomBar: true });
  assert.ok(w.document.querySelector('.pet-chat')!.classList.contains('ub-bar'));
  assert.equal(w.document.getElementById('ub-sense-bar'), null);
  assert.equal(w.document.getElementById('ub-more-panel'), null);
  assert.equal(w.document.querySelector('.ub-bar-pill') !== null, true);
  assert.equal((w.byId('chat-input') as FakeElement & { placeholder?: string }).placeholder, '在这里和她说话', 'first time in this profile');
});

test('talk bar: the first message turns the first-time words into the usual ones', t => {
  const store = memory();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: store });
  t.after(() => { Reflect.deleteProperty(globalThis, 'localStorage'); });
  const w = smallWindow(t, { ...WINDOW_UI_ALL_OFF, registry: true, bottomBar: true });
  const input = w.byId('chat-input') as FakeElement & { placeholder?: string };
  const form = w.byId('chat-form');
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(input.placeholder, '在这里和她说话', 'an empty box is not a message');
  input.value = 'hello';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(input.placeholder, '和她说话…');
  assert.equal(store.map.get(FIRST_MESSAGE_KEY), '1');
});

// ---------- the call tells the talk bar (CallControls.onBarState) ----------

function fakeNode(): any {
  const element: any = { children: [] as unknown[], hidden: false, textContent: '', title: '', className: '', disabled: false, attributes: {} as Record<string, string>,
    classList: { toggle() {} }, setAttribute(name: string, value: string) { this.attributes[name] = value; }, append(...nodes: unknown[]) { this.children.push(...nodes); }, replaceChildren() { this.children = []; }, querySelector: () => null, remove() {} };
  element.ownerDocument = { createElement: fakeNode };
  return element;
}

async function callWindow(foldWaiting: boolean) {
  const { CallControls } = await import('../src/voice/voice-call/call-controls');
  const { DEFAULT_SETTINGS } = await import('../shared/foundation/defaults');
  let push: (view: unknown) => void = () => {};
  const api = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => name === 'getVoiceCall' ? Promise.resolve({ on: false, owner: null, since: null, ended: null, fillers: null })
    : name === 'onVoiceCall' ? (push = args[0] as typeof push, () => {}) : Promise.resolve(null) });
  (globalThis as any).document = { createElement: fakeNode, body: fakeNode() };
  const states: Array<{ inCall: boolean; herTurn: boolean; waiting: boolean }> = [];
  const controls = new CallControls({ windowKind: 'pet', api: api as never, audio: { duck() {}, sinkChanged() {} } as never, voice: () => DEFAULT_SETTINGS.voice,
    media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => false, notify() {}, onBarState: state => states.push(state), foldWaiting: () => foldWaiting });
  await controls.init(fakeNode());
  return { controls, states, connect: () => push({ on: true, owner: 'pet', since: 1, ended: null, fillers: null }), hangUp: () => push({ on: false, owner: null, since: null, ended: 'user', fillers: null }) };
}


test('CallControls with the talk bar: the status goes to the talk box (waiting, listening, she speaks, hung up); the waiting words are no line of their own', async t => {
  const original = (globalThis as { document?: unknown }).document;
  t.after(() => { (globalThis as { document?: unknown }).document = original; });
  const { t: translate } = await import('../shared/foundation/ui-language');
  const call = await callWindow(true);
  call.connect();
  assert.deepEqual(call.states.at(-1), { inCall: true, herTurn: false, waiting: false }, 'connected: listening');
  assert.equal(call.controls.voiceLine(translate('voice.capture.waiting')), '', 'the line below the chat does not say 等待麦克风就绪 (no extra line at connect)');
  assert.deepEqual(call.states.at(-1), { inCall: true, herTurn: false, waiting: true }, 'it is the talk box\'s one status instead');
  call.controls.voiceLine(translate('voice.capture.listening'));
  assert.deepEqual(call.states.at(-1), { inCall: true, herTurn: false, waiting: false });
  call.controls.voiceLine(translate('voice.capture.callReading'));
  assert.deepEqual(call.states.at(-1), { inCall: true, herTurn: true, waiting: false });
  call.hangUp();
  assert.deepEqual(call.states.at(-1), { inCall: false, herTurn: false, waiting: false });
});

test('CallControls without the talk bar: the waiting words stay where they were', async t => {
  const original = (globalThis as { document?: unknown }).document;
  t.after(() => { (globalThis as { document?: unknown }).document = original; });
  const { t: translate } = await import('../shared/foundation/ui-language');
  const call = await callWindow(false);
  call.connect();
  const waiting = translate('voice.capture.waiting');
  assert.equal(call.controls.voiceLine(waiting), waiting);
  assert.equal(call.states.at(-1)?.waiting, false);
});

test('「给她看看屏幕」 and 「让她看看我」 keep their own slots in the bar (between the talk box and send) and fade with it; they are not a row of their own', () => {
  assert.match(css, /\.pet-chat\.ub-bar #pet-look-screen\s*\{\s*grid-area:look;/);
  assert.match(css, /\.pet-chat\.ub-bar #pet-look-me\s*\{\s*grid-area:lookme;/);
  assert.match(css, /\.pet-chat\.ub-bar :is\([^)]*#pet-look-screen, #pet-look-me[^)]*\)\s*\{\s*opacity:var\(--ub-fade\)/, 'they fade in and out with the bar like its other parts');
});
