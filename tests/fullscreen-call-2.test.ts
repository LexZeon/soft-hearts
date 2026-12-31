// The full screen after the read-through (docs/claude/2026-12-30-fullscreen-call.md, the follow-up): what changed while she was
// coming out reaches her page, the legend says when the computer's sound is not heard, and a half typed line goes home with her.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundHost, type UnboundHostPorts, type UnboundIpcEvent, type UnboundWindowLike } from '../electron/unbound/host';
import { type PetPort } from '../electron/unbound/mode'; // no-pet-ok: the existing port's name
import { unboundSource } from '../electron/unbound/source';
import { homeLines, parseHalfLines } from '../electron/unbound/draft-home';
import { createUnboundInputApi, UNBOUND_INPUT_CHANNELS } from '../electron/unbound/input-preload-api';
import { SensesLight } from '../src/unbound/bubbles';
import { VoiceDraftInput } from '../src/voice/VoiceDraftInput';
import { pastedIn } from '../src/foundation/pasted-words';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { senseLegend, type UnboundSenses } from '../shared/unbound/senses';
import type { UnboundTouchReport } from '../shared/unbound/typing';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../shared/unbound/world';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
class FakeCompanion implements PetPort { // no-pet-ok: the existing port's name
  visible = true; minimized = false; destroyed = false; bounds: Rect = { x: 1100, y: 330, width: 400, height: 560 };
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return this.minimized; }
  getBounds() { return { ...this.bounds }; } setBounds(bounds: Rect) { this.bounds = { ...bounds }; }
  hide() { this.visible = false; } showInactive() { this.visible = true; }
}
class FakeWindow implements UnboundWindowLike {
  readonly frame = {}; readonly sent: [string, unknown][] = [];
  visible = false; destroyed = false; bounds: Rect | null = null; private gone: (() => void)[] = [];
  readonly webContents = { id: 77, mainFrame: this.frame, send: (channel: string, value: unknown) => { this.sent.push([channel, value]); }, isDestroyed: () => this.destroyed };
  constructor(bounds?: Rect) { this.bounds = bounds ?? null; }
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
  showInactive() { this.visible = true; } hide() { this.visible = false; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; for (const callback of this.gone.splice(0)) callback(); }
  setIgnoreMouseEvents() {} setBounds(bounds: Rect) { this.bounds = bounds; } onGone(callback: () => void) { this.gone.push(callback); }
  event(frame: unknown = this.frame): UnboundIpcEvent { return { sender: { id: this.webContents.id, mainFrame: this.frame }, senderFrame: frame }; }
}
class FakeIpc {
  readonly handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  handle(channel: string, listener: (event: UnboundIpcEvent, ...args: unknown[]) => unknown) { this.handlers.set(channel, listener); }
  removeHandler(channel: string) { this.handlers.delete(channel); }
  async call(channel: string, event: UnboundIpcEvent, ...args: unknown[]) { return this.handlers.get(channel)!(event, ...args); }
}
const DISPLAY: DisplayFacts = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2.5, internal: true };

function hostSetup() {
  const ipc = new FakeIpc(), companion = new FakeCompanion(), windows: FakeWindow[] = [], touches: UnboundTouchReport[] = [];
  let timers: { ms: number; run: () => void }[] = [], now = 5_000_000;
  const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\m\\her.pmx', url: 'mmd-asset://token/her.pmx', name: 'her.pmx' } };
  const fullscreen: { send?: (value: 'fullscreen' | 'clear') => void } = {};
  const ports: UnboundHostPorts = {
    ipcMain: ipc, pet: () => companion, petWanted: () => true, developerMode: () => true, source: () => unboundSource(settings, null), reviewed: async () => true, // no-pet-ok: the existing port's name
    display: () => DISPLAY, measure: async () => null, openWindow: bounds => { const win = new FakeWindow(bounds); windows.push(win); return { window: win, loaded: Promise.resolve() }; },
    fullscreen: { start: send => { fullscreen.send = send; }, stop: () => {} }, restored: () => {}, publish: () => {}, readyTimeoutMs: 600_000, headTimeoutMs: 600_000, touch: report => { touches.push(report); },
  };
  const host = new UnboundHost(ports);
  return { host, ports, ipc, windows, touches, companion, fullscreen };
}
async function enter(t: ReturnType<typeof hostSetup>) {
  t.host.apply({ active: true }); await settle();
  const win = t.windows.at(-1)!;
  await t.ipc.call(UNBOUND_REQUESTS.getScene, win.event());
  await t.ipc.call(UNBOUND_REQUESTS.ready, win.event(), { ok: true, modelHeightM: 1.6 });
  await settle();
  return win;
}
const sentOn = (win: FakeWindow, channel: string) => win.sent.filter(([name]) => name === channel).map(([, value]) => value);

/** Out, but with the page loaded and not yet shown; `show` is her report that she is on screen. */
async function comingOut(t: ReturnType<typeof hostSetup>) {
  t.host.apply({ active: true }); await settle();
  const win = t.windows.at(-1)!;
  await t.ipc.call(UNBOUND_REQUESTS.getScene, win.event());
  return { win, show: async () => { await t.ipc.call(UNBOUND_REQUESTS.ready, win.event(), { ok: true, modelHeightM: 1.6 }); await settle(); } };
}

test('hung up while she was coming out: her page hears it when she shows, and nothing says a call is on', async () => {
  const t = hostSetup();
  t.host.callLine.set('her');
  const out = await comingOut(t);
  assert.equal(await t.ipc.call(UNBOUND_REQUESTS.call, out.win.event()), 'her', 'what the page read while loading');
  t.host.callLine.set(null);
  await out.show();
  assert.deepEqual(sentOn(out.win, UNBOUND_EVENTS.callLine), [null]);
});

test('a call that began, a light that changed and her voice that started while she was coming out reach her page when she shows', async () => {
  const t = hostSetup();
  const out = await comingOut(t);
  t.host.callLine.set('listening');
  t.host.senses({ camera: false, microphone: true, screen: false, audio: false });
  t.host.speaking(true);
  await out.show();
  assert.equal(sentOn(out.win, UNBOUND_EVENTS.callLine).at(-1), 'listening');
  assert.equal((sentOn(out.win, UNBOUND_EVENTS.senses).at(-1) as UnboundSenses).microphone, true);
  assert.equal(sentOn(out.win, UNBOUND_EVENTS.speaking).at(-1), true);
});

const El = class {
  children: any[] = []; hidden = false; className = ''; textContent = ''; type = ''; tabIndex = 0; disabled = false; dataset: Record<string, string> = {}; style: Record<string, string> = {};
  offsetWidth = 120; offsetHeight = 28; private heard: Record<string, ((e: unknown) => void)[]> = {};
  constructor(readonly ownerDocument: any) {}
  append(...n: any[]) { this.children.push(...n); } replaceChildren(...n: any[]) { this.children = n; } setAttribute() {}
  get childElementCount() { return this.children.length; }
  addEventListener(type: string, run: (e: unknown) => void) { (this.heard[type] ??= []).push(run); }
  press() { for (const run of this.heard.click ?? []) run({ stopPropagation() {} }); }
};

test('「挂断」 answered "there is no call" takes the strip away', async () => {
  const api = { onCall: () => () => {}, call: async (hangUp?: true) => (hangUp ? null : 'her' as const) };
  const owner: any = { createElement: () => new El(owner), defaultView: { unbound: api } };
  const root = new El(owner); new SensesLight(root as never);
  await settle();
  const strip = root.children.find(n => n.className === 'unbound-call');
  assert.equal(strip.hidden, false);
  strip.children[1].press(); await settle();
  assert.equal(strip.hidden, true);
});

const view = (phase: string, intent = true) => ({ sources: { 'system-audio': { music: { intent }, movie: { intent: false }, capture: { phase } }, microphone: { music: { intent: false }, movie: { intent: false }, capture: { phase: 'idle' } } } });

test('the computer\'s sound switched on and not heard: its dot stays lit and the legend says so; switched off it goes out', async () => {
  const t = hostSetup(), out = await comingOut(t);
  await out.show();
  const last = () => sentOn(out.win, UNBOUND_EVENTS.senses).at(-1) as UnboundSenses;
  const audio = () => senseLegend(last()).find(row => row.key === 'audio')!;
  t.host.senses({ camera: false, microphone: false, screen: false, audio: false });
  t.host.retracted('desk:audio-reading-view', view('error'));
  assert.equal(last().audio, true);
  assert.equal(audio().state, '开着，听不到');
  t.host.retracted('desk:audio-reading-view', view('active'));
  assert.equal(audio().state, '开着');
  t.host.retracted('desk:audio-reading-view', view('idle', false));
  assert.equal(last().audio, false);
  assert.equal(audio().state, '关着');
});

test('the half lines cross as bounded text, and each becomes a line that was not sent, named when it was for someone else', () => {
  const calls: unknown[][] = [];
  const api = createUnboundInputApi({ invoke: async (...args: unknown[]) => { calls.push(args); }, on: () => {}, removeListener: () => {} } as never);
  void api.half([{ text: '半句', who: 'm' }]); void api.back();
  assert.deepEqual(calls, [[UNBOUND_INPUT_CHANNELS.half, [{ text: '半句', who: 'm' }]], [UNBOUND_INPUT_CHANNELS.back]]);
  assert.deepEqual(parseHalfLines([{ text: '甲', who: 'm', pasted: [[0, 1]] }, { text: '  ' }, 7, { text: '长'.repeat(20_000) }]),
    [{ text: '甲', who: 'm', pasted: [[0, 1]] }, { text: '长'.repeat(4_000) }]);
  assert.deepEqual(parseHalfLines('junk'), []);
  const store = { getActive: () => ({ id: 'g' }), publicState: () => ({ cards: [{ id: 'g', name: 'Gene' }, { id: 'm', name: 'Mumi' }] }) };
  const events = homeLines([{ text: '给她', who: 'g' }, { text: '给 Mumi', who: 'm', pasted: 'all' }], store);
  assert.deepEqual(events.map(e => [e.type, e.owner, e.left, e.unsent, e.text, e.meant, e.pasted]),
    [['draft', 'pet', true, true, '给她', undefined, undefined], ['draft', 'pet', true, true, '给 Mumi', 'Mumi', 'all']]); // no-pet-ok: the companion window's owner id
  assert.notEqual(events[0].groupId, events[1].groupId);
});

test('in the small window the half line goes into an empty box, or under what is there; what was pasted stays marked', () => {
  const drafts = new VoiceDraftInput(), empty = { value: '' }, busy = { value: '我正打着' };
  drafts.giveBack(empty, 'a', '全屏里的半句');
  assert.equal(empty.value, '全屏里的半句');
  drafts.giveBack(busy, 'b', '全屏里的半句');
  assert.equal(busy.value, '我正打着\n全屏里的半句');
  const box = { value: '我打的' };
  drafts.giveBack(box, 'c', '贴进来的', [[0, 4]]);
  assert.equal(box.value, '我打的\n贴进来的');
  const marks = pastedIn(box, box.value);
  assert.deepEqual(marks, [[4, 8]]);
  assert.equal(drafts.returned(box), '', 'pasted words are not said for you in a call');
});
