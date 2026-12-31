// While a call is still being connected, the call button is already 「挂断」 (docs/claude/2026-12-24-hang-up-while-connecting.md):
// in the companion window, the chat page and the Unbound input box. Fakes only: no microphone, no window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { openCallMicrophone } from '../electron/voice/voice-call/open-microphone';
import { inputCallPort } from '../electron/unbound/input-call';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { VOICE_CALL_TEXT, type VoiceCallOwner, type VoiceCallView } from '../shared/voice/voice-call';
import { CallControls } from '../src/voice/voice-call/call-controls';
import type { RuntimeState } from '../shared/foundation/runtime-state';

const HERS = 'pet' as const; // no-pet-ok: the call host's name for her companion window (VoiceCallOwner)
const turns = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };

/** The real call host over a microphone whose opening the test lets through (`answer`). */
function rig() {
  const state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState;
  const views: VoiceCallView[] = [], waiting: ((ok?: boolean) => void)[] = [];
  const update = (on: boolean, owner: VoiceCallOwner) => { Object.assign(state, { voiceInput: on, voiceOwner: on ? owner : null }); };
  const host: VoiceCallHost = new VoiceCallHost({
    now: () => 0, timers: { set: () => 0, clear() {} }, media: () => state,
    turnOnVoice: (owner, wanted) => new Promise<boolean>(resolve => { waiting.push((ok = true) => { const open = ok && wanted(); if (open) update(true, owner); resolve(open); }); }),
    turnOffVoice: owner => update(false, owner), windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {},
    broadcast: view => { views.push(view); }, journal() {}, directory: () => null, synthesize: async () => {},
  });
  return { host, state, views, waiting, answer: (ok?: boolean) => waiting.shift()!(ok), last: () => views[views.length - 1] };
}

test('the host says a call is being connected, hanging up ends that, and calling again at once gives the second call', async () => {
  const r = rig(), box = inputCallPort(r.host), first = r.host.set(HERS, true);
  await turns();
  assert.equal(r.last()?.connecting, HERS); assert.equal(r.last()?.on, false);
  assert.equal(r.host.view().connecting, HERS, 'a window that opens now learns it too');
  assert.equal(box.on(), true, 'the input box reads 挂断');
  await r.host.set(HERS, false);
  assert.equal(r.last().connecting, undefined); assert.equal(box.on(), false);
  const second = r.host.set(HERS, true);
  await turns();
  assert.equal(r.last().connecting, HERS, 'the second one can be hung up although the first is not settled yet');
  r.answer(); assert.equal((await first).on, false);
  await turns(); r.answer(); assert.equal((await second).on, true);
  assert.equal(r.host.view().connecting, undefined); assert.equal(r.state.voiceInput, true);
});

test('a call that does not get its microphone takes "being connected" back', async () => {
  const r = rig(), starting = r.host.set(HERS, true).catch((error: Error) => error.message);
  await turns(); r.answer(false);
  assert.match(String(await starting), /麦克风没有打开/u);
  assert.equal(r.last().connecting, undefined); assert.equal(r.last().on, false);
});

test('a call that opened the microphone and then fails to tell the windows leaves no microphone open; one that was on stays', async () => {
  for (const was of [false, true]) {
    const state = { voiceInput: was, voiceOwner: was ? HERS : null } as unknown as RuntimeState, told: boolean[] = [];
    const update = (value: unknown, owner: VoiceCallOwner) => { const on = (value as { voiceInput: boolean }).voiceInput; Object.assign(state, { voiceInput: on, voiceOwner: on ? owner : null }); return state; };
    const ok = await openCallMicrophone({ media: { state, update: update as never }, audioCapture: null, localAsr: null }, HERS,
      () => { told.push(state.voiceInput); if (told.length === 1) throw Error('a window is gone'); }).catch(() => false);
    assert.notEqual(ok, true);
    assert.equal(state.voiceInput, was, was ? 'it was on before: left as it was' : 'closed again');
    if (!was) assert.deepEqual(told, [true, false], 'the windows are told it closed');
  }
});

test('a start that throws after its microphone opened (whatever threw) leaves none open', async () => {
  const state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState;
  const host = new VoiceCallHost({
    now: () => 0, timers: { set: () => 0, clear() {} }, media: () => state,
    turnOnVoice: async owner => { Object.assign(state, { voiceInput: true, voiceOwner: owner }); throw Error('after opening'); },
    turnOffVoice: () => { Object.assign(state, { voiceInput: false, voiceOwner: null }); }, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {},
    broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {},
  });
  await assert.rejects(host.set(HERS, true), /after opening/u);
  assert.equal(host.on, false); assert.equal(state.voiceInput, false);
});

/** A window's call button on a fake page: what it says, and what a click asks the host for. */
async function button() {
  class Element {
    textContent = ''; title = ''; hidden = false; disabled = false; className = ''; type = ''; onclick: ((event?: unknown) => void) | null = null; onkeydown: ((event: unknown) => void) | null = null;
    readonly attributes = new Map<string, string>(); readonly classes = new Set<string>(); readonly children: Element[] = [];
    classList = { toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); }, add() {}, remove() {}, contains: (name: string) => this.classes.has(name) };
    setAttribute(name: string, value: string) { this.attributes.set(name, value); } removeAttribute() {} addEventListener() {}
    append(...items: Element[]) { this.children.push(...items); } replaceChildren() {} remove() {}
    get ownerDocument() { return { createElement: () => new Element() }; }
  }
  const slot = new Element(), asked: { on: boolean | 'connecting'; resolve(view: unknown): void; reject(error: Error): void }[] = [], notices: string[] = [];
  let push!: (view: unknown) => void;
  const view = (over: Partial<VoiceCallView> = {}) => ({ on: false, owner: null, since: null, ended: null, fillers: null, ...over });
  const controls = new CallControls({ windowKind: 'controls',
    api: { getVoiceCall: async () => view() as never, setVoiceCall: on => new Promise((resolve, reject) => { asked.push({ on, resolve: resolve as never, reject }); }), onVoiceCall: callback => { push = callback as never; return () => {}; },
      voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, prepareVoiceCallFillers: async () => ({ generated: 0, failed: 0 }), noteJournalFact: async () => undefined },
    audio: { sinkChanged() {}, duck() {} } as never, voice: () => ({ enabled: false }) as never, media: () => null, replyBusy: () => false, notify: text => { notices.push(text); } });
  const g = globalThis as Record<string, unknown>, before = g.document;
  g.document = { createElement: () => new Element(), body: new Element() };
  try { await controls.init(slot as unknown as HTMLElement); } finally { g.document = before; }
  const [call, mark] = slot.children;
  const click = (detail = 1) => call.onclick!({ detail });
  /** Enter held down: Chromium clicks a button again on every repeated keydown that nobody cancels. */
  const enter = (repeat: boolean) => { let stopped = false; call.onkeydown?.({ key: 'Enter', repeat, preventDefault: () => { stopped = true; } }); if (!stopped) click(0); };
  return { call, mark, click, enter, asked, notices, push: (over: Partial<VoiceCallView>) => push(view(over)), view };
}
const says = (b: Awaited<ReturnType<typeof button>>, live: boolean, note: string) => {
  assert.equal(b.call.textContent, live ? VOICE_CALL_TEXT.stop : VOICE_CALL_TEXT.start, note);
  assert.equal(b.call.attributes.get('aria-pressed'), String(live), note);
  assert.equal(b.call.classes.has('is-on'), live, note);
};

test('the window button: 挂断 as soon as it is pressed, one click hangs up, the next one calls again, and the first answer arriving late changes nothing', async () => {
  const b = await button();
  b.click(); says(b, true, 'pressed'); assert.equal(b.call.disabled, false, 'it can be pressed again');
  assert.equal(b.mark.hidden, false); assert.equal(b.mark.textContent, VOICE_CALL_TEXT.connecting);
  b.push({ connecting: 'controls' });
  b.click(); assert.deepEqual(b.asked.map(a => a.on), [true, false]);
  says(b, false, 'hung up'); assert.equal(b.call.disabled, true, 'while the hang-up is on its way');
  b.push({ ended: 'user' }); b.asked[1].resolve(b.view({ ended: 'user' })); await turns();
  says(b, false, 'answered'); assert.equal(b.mark.hidden, true); assert.equal(b.call.disabled, false);
  b.click(); b.push({ connecting: 'controls' });
  b.asked[0].reject(Error('她睡着了')); await turns(); // the first call's answer, late
  says(b, true, 'the second call stays'); assert.deepEqual(b.notices, []);
  b.push({ on: true, owner: 'controls', since: 1 }); b.asked[2].resolve(b.view({ on: true, owner: 'controls', since: 1 })); await turns();
  says(b, true, 'connected'); assert.deepEqual(b.asked.map(a => a.on), [true, false, true]);
});

test('the window button: the second click of a double click does nothing', async () => {
  const b = await button();
  b.click(1); b.click(2);
  assert.deepEqual(b.asked.map(a => a.on), [true]);
});

test('the window button: Enter held down is one press, not a call and a hang-up by turns', async () => {
  const b = await button();
  b.enter(false); b.enter(true); b.enter(true); b.enter(true);
  assert.deepEqual(b.asked.map(a => a.on), [true]); says(b, true, 'held');
  b.enter(false); assert.deepEqual(b.asked.map(a => a.on), [true, false], 'pressed again');
});

test('the window button: a call someone else is connecting (the other window, her chat card, the user\'s own Claude) is hung up here too', async () => {
  const b = await button();
  b.push({ connecting: HERS }); says(b, true, 'connecting elsewhere');
  b.click(); assert.deepEqual(b.asked.map(a => a.on), [false]);
});

test('the window button: a call of its own that ends elsewhere while connecting is 「打电话」 again at once', async () => {
  const b = await button();
  b.click(); b.push({ connecting: 'controls' }); b.push({ ended: 'user' });
  says(b, false, 'hung up in the other window');
});

test('the input box: one click hangs up a call still being connected; a double click asks once; the late first answer changes nothing', async () => {
  const handlers = new Map<string, (event?: unknown) => void>(), attributes = new Map<string, string>(), classes = new Set<string>();
  const field = { value: '', placeholder: '', focus() {}, addEventListener() {} }, hint = { textContent: '', dataset: {} };
  const node = { textContent: '', classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } }, setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    addEventListener: (type: string, fn: (event?: unknown) => void) => { handlers.set(type, fn); } };
  const asked: { on: boolean; resolve(result: { ok: boolean; on: boolean; hint?: string }): void }[] = [];
  let state!: (on: boolean) => void;
  Object.assign(globalThis, {
    document: { title: '', documentElement: { lang: 'zh-CN' }, getElementById: (id: string) => id === 'line' ? field : id === 'call' ? node : id === 'hint' ? hint : null },
    window: { addEventListener() {}, unboundInput: { submit: async () => ({ ok: true }), cancel: async () => {}, onOpen: () => () => {},
      onCallState: (callback: (on: boolean) => void) => { state = callback; return () => {}; },
      call: (on: boolean) => new Promise(resolve => { asked.push({ on, resolve }); }) } },
  });
  await import('../src/unbound/input');
  const click = (detail = 1) => handlers.get('click')!({ detail });
  let cancelled = 0;
  handlers.get('keydown')?.({ key: 'Enter', repeat: true, preventDefault: () => { cancelled++; } } as never);
  handlers.get('keydown')?.({ key: 'Enter', repeat: false, preventDefault: () => { cancelled++; } } as never);
  assert.equal(cancelled, 1, 'a held Enter clicks once');
  click(1); click(2);
  assert.equal(node.textContent, '挂断'); assert.equal(attributes.get('aria-pressed'), 'true');
  assert.deepEqual(asked.map(a => a.on), [true], 'the double click asked once');
  state(true); click();
  assert.deepEqual(asked.map(a => a.on), [true, false]); assert.equal(node.textContent, '打电话');
  state(false); asked[1].resolve({ ok: true, on: false }); await turns();
  click(); state(true);
  asked[0].resolve({ ok: false, on: false }); await turns();
  assert.equal(node.textContent, '挂断', 'the first call\'s late answer'); assert.ok(classes.has('on'));
  assert.deepEqual(asked.map(a => a.on), [true, false, true]);
});
