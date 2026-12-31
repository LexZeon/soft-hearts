// The full screen's input box and bubble (docs/claude/2026-12-25-audit-c649-651-box.md): a line that does not go out after its page died is
// in the new page, nothing is sent twice or cut off, and a call reply that ends without a word takes the last one's words off the screen.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { UnboundTyping, type TypingPorts } from '../electron/unbound/typing';
import type { SayHeard } from '../electron/unbound/say-ack';
import { ReplyBubble } from '../src/unbound/bubbles';
import { createUnboundInputApi, UNBOUND_INPUT_CHANNELS } from '../electron/unbound/input-preload-api';
import { UNBOUND_EVENTS, type UnboundBubble } from '../shared/unbound/scene';
import { stageWorld } from './helpers/stage-world';

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const rect = { x: 1, y: 2, width: 320, height: 78 };

/** The real box window; only Electron is fake. */
function world(t: TestContext, wiring: Record<string, unknown> = {}) {
  t.mock.method(console, 'error', () => {});
  const windows: Win[] = [], handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  class Win extends EventEmitter {
    visible = false; destroyed = false; url = ''; bounds = { ...rect };
    readonly sent: any[] = []; readonly webContents: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    constructor() {
      super(); windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), { mainFrame: { url: '' }, getURL: () => this.url, isDestroyed: () => this.destroyed,
        focus() {}, send: (_channel: string, value: unknown) => this.sent.push(value), setWindowOpenHandler: () => {} });
    }
    die() { this.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; }
    setAlwaysOnTop() {} getBounds() { return { ...this.bounds }; } setBounds(value: typeof rect) { this.bounds = { ...value }; }
    loadURL(url: string) { this.url = url; return Promise.resolve(); }
    loadFile(file: string) { return this.loadURL(file); }
    show() { this.visible = true; } focus() {} hide() { this.visible = false; }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.emit('closed'); }
  }
  const electron = { BrowserWindow: Win, ipcMain: { handle: (channel: string, run: never) => { handlers.set(channel, run); }, removeHandler() {} }, screen: {} };
  const filename = new URL('../electron/unbound/input-window.ts', import.meta.url), localRequire = createRequire(filename), module = { exports: {} as typeof import('../electron/unbound/input-window') };
  new Function('require', 'module', 'exports', '__dirname', transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code)(
    (name: string) => name === 'electron' ? electron : name === '../stage' ? { joinEverySpace() {} } : localRequire(name), module, module.exports, path.dirname(fileURLToPath(filename)));
  const box = new module.exports.InputBoxWindow({ page: { electronDir: '.', distDir: '.' }, cancel: () => {}, call: { isOn: () => false, subscribe: () => () => {} }, ...wiring } as never);
  const press = (text: string, ...pasted: unknown[]) => { const win = windows.at(-1)!; return Promise.resolve(handlers.get('unbound:input-submit')!({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, text, ...pasted)); };
  /** What the newest page was last opened with. */
  const last = () => windows.at(-1)!.sent.filter(value => typeof value === 'string' || typeof value?.language === 'string').at(-1) as { text?: string; pasted?: unknown } | undefined;
  return { box, windows, press, shownText: () => last()?.text, shownMarks: () => last()?.pasted };
}

/** The box with the real typing host: each line's word from the control window is given by hand. */
function typingWorld(t: TestContext) {
  let typing!: UnboundTyping;
  const words: ((heard: SayHeard) => void)[] = [], said: string[] = [], lines: string[] = [], tags: unknown[] = [];
  const w = world(t, { submit: (text: string, gone: () => boolean, pasted?: unknown) => typing.submit(text, gone, undefined, pasted) });
  typing = new UnboundTyping({ state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 1920, height: 1040 }), askHead: async () => null, input: w.box,
    say: (text: string, tag?: unknown) => { lines.push(text); tags.push(tag); return 'sent'; }, said: (text: string) => said.push(text), clock: () => 0,
    acks: { start: () => ({ line: words.length + 1, sentAt: 0 }), wait: () => new Promise<SayHeard>(resolve => words.push(resolve)), forget() {} },
  } as unknown as TypingPorts);
  return { ...w, typing, words, said, lines, tags };
}

test('I-316: what was pasted into a line stays marked: on its way out, back in a new page, and behind another line that came back', async t => {
  const w = typingWorld(t);
  w.box.open(rect); await settle();
  const first = w.press(' 念 abc ', [[3, 6]]); // the box's own text, with its spaces
  const second = w.press('def', [[0, 3]]);
  assert.deepEqual(w.lines, ['念 abc', 'def']);
  assert.deepEqual(w.tags.map(tag => (tag as { pasted?: unknown }).pasted), [[[2, 5]], [[0, 3]]]);
  w.windows[0]!.die(); await settle();
  w.words[0]!({ dropped: 'no-ack' }); await first; w.words[1]!({ dropped: 'no-ack' }); await second; await settle();
  assert.deepEqual([w.shownText(), w.shownMarks()], ['念 abc def', [[2, 5], [6, 9]]]);
  w.windows[1]!.die(); await settle(); // it stands in the box when that page dies too
  assert.deepEqual([w.shownText(), w.shownMarks()], ['念 abc def', [[2, 5], [6, 9]]]);
});

test('I-316: a line the host turns down stands in the box with its marks when its page dies', async t => {
  const w = world(t, { submit: async () => ({ ok: false, hint: '现在发不出去' }) });
  w.box.open(rect); await settle();
  await w.press('念 abc', [[2, 5]]); w.windows[0]!.die(); await settle();
  assert.deepEqual([w.shownText(), w.shownMarks()], ['念 abc', [[2, 5]]]);
});

test('a line that does not go out after its page died is in the new page', async t => {
  const w = typingWorld(t);
  w.box.open(rect); await settle();
  const result = w.press('这句没发出去');
  w.windows[0]!.die(); await settle();
  assert.equal(w.windows.length, 2); assert.equal(w.shownText(), undefined, 'not known to have failed yet');
  w.words[0]!({ dropped: 'no-ack' }); await result; await settle();
  assert.equal(w.shownText(), '这句没发出去');
  assert.equal(w.box.isOpen(), true);
});

test('its page died and the line went out after all: nothing comes back, and the new box is not shut under your next words', async t => {
  const w = typingWorld(t);
  w.box.open(rect); await settle();
  const result = w.press('发出去了');
  w.windows[0]!.die(); await settle();
  w.words[0]!('sent'); await result; await settle();
  assert.equal(w.box.isOpen(), true, 'what you are typing in the new box stays');
  assert.equal(w.shownText(), undefined);
  assert.deepEqual(w.said, ['发出去了']);
});

test('a second line sent from the new page while the first is unheard: the first comes back after it, and the second is sent once', async t => {
  const w = typingWorld(t);
  w.box.open(rect); await settle();
  const first = w.press('第一句');
  w.windows[0]!.die(); await settle();
  const second = w.press('第二句');
  w.words[0]!({ dropped: 'no-ack' }); await first; await settle();
  assert.equal(w.shownText(), undefined, 'the second line is still in that box: nothing is put in front of it');
  w.words[1]!('sent'); await second; await settle();
  assert.equal(w.shownText(), '第一句');
  assert.deepEqual(w.lines, ['第一句', '第二句']);
});

test('a line standing when its page died away is kept with the one that comes back as the box opens', async t => {
  const w = world(t);
  w.box.open(rect, false, { text: '第一句', hint: '没发出去' }); await settle();
  w.box.close(); w.windows[0]!.die(); await settle();
  w.box.open(rect, false, { text: '第二句', hint: '没发出去' }); await settle();
  assert.equal(w.shownText(), '第二句 第一句');
});

test('a line returning while the new page is still loading joins what that page has not had yet', async t => {
  const w = world(t);
  w.box.open(rect, false, { text: '第一句', hint: '没发出去' }); await settle();
  w.windows[0]!.die(); // the new page is loading
  w.box.open(rect, false, { text: '第二句', hint: '没发出去', keep: true }); await settle();
  assert.deepEqual(w.windows.at(-1)!.sent.map(value => value?.text).filter(Boolean), ['第二句 第一句']); // once, both (a plain open after it leaves a returned line in place)
});

test('a line the box could not hand on is still there after its page dies', async t => {
  const w = world(t, { submit: () => { throw new Error('no window'); } });
  w.box.open(rect); await settle();
  await assert.rejects(w.press('没交出去'));
  w.windows[0]!.die(); await settle();
  assert.equal(w.shownText(), '没交出去');
});

test('two returned lines and new words over the box\'s length are not cut: nothing is sent, all stays', async t => {
  const w = typingWorld(t);
  w.box.open(rect); await settle();
  const long = '长'.repeat(2_001);
  const pending = w.press(long); await settle();
  assert.deepEqual(w.lines, [], 'not sent, and not sent in part');
  const result = await pending as { ok: boolean; hint?: string };
  assert.equal(result.ok, false); assert.ok(result.hint);
  w.windows[0]!.die(); await settle();
  assert.equal(w.shownText(), long);
});

/** What the box's page really gets: the host's open message through its preload. */
function throughPreload(value: unknown): string | undefined {
  let heard: string | undefined;
  const listeners = new Map<string, (event: unknown, value?: unknown) => void>();
  createUnboundInputApi({ invoke: async () => undefined, on: (channel: string, listener: never) => { listeners.set(channel, listener); }, removeListener: () => {} } as never)
    .onOpen((_language, refill) => { heard = refill?.text; });
  listeners.get(UNBOUND_INPUT_CHANNELS.open)!({}, value);
  return heard;
}

test('two long returned lines reach the new page whole: nothing is cut on the way in', async t => {
  const w = world(t);
  const first = '一'.repeat(1_500), second = '二'.repeat(1_500);
  w.box.open(rect, false, { text: first, hint: '没发出去' }); await settle();
  w.box.close(); w.windows[0]!.die(); await settle();
  w.box.open(rect, false, { text: second, hint: '没发出去' }); await settle();
  assert.equal(throughPreload([...w.windows.at(-1)!.sent].reverse().find(value => value?.text)), `${second} ${first}`);
});

// ---- the bubble -----------------------------------------------------------------------------------------------------------------

class El {
  hidden = true; className = ''; scrollTop = 0; scrollHeight = 0; offsetWidth = 72; offsetHeight = 44; textContent = '';
  readonly style: Record<string, string> = {};
  readonly classList = { add: () => {}, remove: () => {} };
  constructor(readonly ownerDocument: unknown) {}
  append() {} replaceChildren() { this.textContent = ''; } addEventListener() {} setAttribute() {} getAttribute() { return null; }
  getBoundingClientRect() { return { x: 0, y: 0, width: 100, height: 40 }; }
}
const voice = (type: string, replyId: string, more: Record<string, unknown> = {}) => ({ type, replyId, groupId: 'g', epoch: 'e', owner: 'pet', ...more }); // no-pet-ok: the window owner's existing name
const ENDS: [string, Record<string, unknown>][] = [['cancelled', {}], ['terminal', { complete: false }], ['terminal', { complete: true }], ['terminal', { complete: false, superseded: true }]];

test('in a call, a new reply that ends without a word takes the last reply\'s words off the screen; an older one\'s late end does not', async t => {
  for (const [type, more] of ENDS) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const stage = stageWorld({ peek: true }), win = await stage.enter();
    (stage.host as unknown as { ports: { peek: { inCall(): boolean } } }).ports.peek.inCall = () => true;
    const doc = { createElement: (): El => new El(doc) };
    const bubble = new ReplyBubble(new El(doc) as never);
    let taken = 0;
    const page = () => { for (const event of (win.of(UNBOUND_EVENTS.bubble) as UnboundBubble[]).slice(taken)) { taken++; bubble.receive(event); } };
    const host = (event: ReturnType<typeof voice>) => { stage.host.voiceReply('desk:voice-conversation', event); page(); };
    host(voice('start', 'v1')); host(voice('delta', 'v1', { text: '上一条回复。' })); host(voice('terminal', 'v1', { complete: true }));
    host(voice('start', 'v2'));
    assert.equal(bubble.current, '上一条回复。', 'still there while she thinks: a call adds no dots');
    host(voice(type, 'v2', more));
    t.mock.timers.tick(1); t.mock.timers.tick(700);
    assert.equal(bubble.shown, false, `${type} ${JSON.stringify(more)}`);
    // the newer reply has words: the older one's late end leaves them
    host(voice('start', 'v3')); host(voice('delta', 'v3', { text: '新的。' })); host(voice(type, 'v2', more));
    t.mock.timers.tick(1); t.mock.timers.tick(700);
    assert.equal(bubble.current, '新的。', 'late end of an older reply');
    t.mock.timers.reset();
  }
});

test('in a call, a line of hers that went up while she was thinking is not taken off when that silent reply ends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stage = stageWorld({ peek: true }), win = await stage.enter();
  (stage.host as unknown as { ports: { peek: { inCall(): boolean } } }).ports.peek.inCall = () => true;
  const doc = { createElement: (): El => new El(doc) };
  const bubble = new ReplyBubble(new El(doc) as never);
  stage.host.voiceReply('desk:voice-conversation', voice('start', 'v1'));
  assert.deepEqual(stage.host.holdLine('t1', '她自己的一句。'), { held: true });
  stage.host.voiceReply('desk:voice-conversation', voice('cancelled', 'v1'));
  for (const event of win.of(UNBOUND_EVENTS.bubble) as UnboundBubble[]) bubble.receive(event);
  t.mock.timers.tick(1); t.mock.timers.tick(700);
  assert.equal(bubble.current, '她自己的一句。');
});
