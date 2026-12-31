// Half a line typed on the full screen is in the small window's box whichever way she leaves (docs/claude/2026-12-30-fullscreen-call.md):
// the box's page says what it holds as it changes, the host keeps that in memory only and hands it over before the box goes.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { UnboundHost, type UnboundHostPorts, type UnboundIpcEvent, type UnboundWindowLike } from '../electron/unbound/host';
import { UnboundTyping, type TypingPorts } from '../electron/unbound/typing';
import { goingHome, homeLines } from '../electron/unbound/draft-home';
import { PageCatchUp } from '../electron/brain/page-catch-up';
import { unboundSource } from '../electron/unbound/source';
import { createUnboundInputApi } from '../electron/unbound/input-preload-api';
import { BoxLine } from '../src/unbound/input-line';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import type { HalfLine } from '../shared/unbound/typing';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const rect = { x: 1, y: 2, width: 320, height: 78 };

/** The real host, typing and box window; only Electron is fake. */
function world(t: TestContext) {
  t.mock.method(console, 'error', () => {});
  const boxes: Win[] = [], handlers = new Map<string, (event: any, ...args: unknown[]) => unknown>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  class Win extends EventEmitter {
    visible = false; destroyed = false; url = '';
    readonly sent: unknown[] = []; readonly webContents: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    constructor() {
      super(); boxes.push(this);
      this.webContents = Object.assign(new EventEmitter(), { mainFrame: { url: '' }, getURL: () => this.url, isDestroyed: () => this.destroyed,
        focus() {}, send: (_c: string, value: unknown) => this.sent.push(value), setWindowOpenHandler: () => {} });
    }
    die() { this.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; }
    setAlwaysOnTop() {} getBounds() { return { ...rect }; } setBounds() {}
    loadURL(url: string) { this.url = url; return Promise.resolve(); }
    loadFile(file: string) { return this.loadURL(file); }
    show() { this.visible = true; } focus() {} hide() { this.visible = false; }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.emit('closed'); }
  }
  const ipcMain = { handle: (channel: string, run: never) => { handlers.set(channel, run); }, removeHandler: (channel: string) => { handlers.delete(channel); } };
  const electron = { BrowserWindow: Win, ipcMain, screen: {} };
  const filename = new URL('../electron/unbound/input-window.ts', import.meta.url), localRequire = createRequire(filename), module = { exports: {} as typeof import('../electron/unbound/input-window') };
  new Function('require', 'module', 'exports', '__dirname', transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code)(
    (name: string) => name === 'electron' ? electron : name === '../stage' ? { joinEverySpace() {} } : localRequire(name), module, module.exports, path.dirname(fileURLToPath(filename)));

  const got: { text: string; meant?: string; pasted?: unknown }[] = [];
  let typing!: UnboundTyping, main = 'g', ids = ['g', 'm'], broken = false;
  const cards = () => ({ getActive: () => ({ id: main }), publicState: () => ({ cards: [{ id: 'g', name: 'Gene' }, { id: 'm', name: 'Mumi' }] }) });
  const box = new module.exports.InputBoxWindow({ page: { electronDir: '.', distDir: '.' }, cancel: () => typing.cancel(), call: { isOn: () => false, subscribe: () => () => {} }, cast: () => ({ main, ids }),
    submit: (text: string, gone: () => boolean) => typing.submit(text, gone), back: () => { host.exit(); },
    home: goingHome(lines => { if (broken) throw new Error('window closing'); got.push(...lines); }, cards) } as never);
  typing = new UnboundTyping({ state: () => host.state, window: () => ({ x: 0, y: 0, width: 1920, height: 1040 }), askHead: async () => null, input: box,
    say: () => 'sent', said: () => {}, clock: () => 0, shortcut: { register: () => true, unregister: () => {} } } as unknown as TypingPorts);

  const figures: Figure[] = [];
  class Figure implements UnboundWindowLike {
    readonly frame = {}; visible = false; destroyed = false; private gone: (() => void)[] = [];
    readonly webContents = { id: 77, mainFrame: this.frame, send: () => {}, isDestroyed: () => this.destroyed };
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
    showInactive() { this.visible = true; } hide() { this.visible = false; }
    destroy() { if (this.destroyed) return; this.destroyed = true; for (const run of this.gone.splice(0)) run(); }
    setIgnoreMouseEvents() {} setBounds() {} onGone(run: () => void) { this.gone.push(run); }
    event(): UnboundIpcEvent { return { sender: { id: 77, mainFrame: this.frame }, senderFrame: this.frame }; }
  }
  const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\m\\her.pmx', url: 'mmd-asset://token/her.pmx', name: 'her.pmx' } };
  const companion = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, getBounds: () => rect, setBounds() {}, hide() {}, showInactive() {} };
  const display = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2.5, internal: true };
  const host: UnboundHost = new UnboundHost({ ipcMain: { handle: (c: string, run: never) => { handlers.set(c, run); }, removeHandler: () => {} }, pet: () => companion, petWanted: () => true, // no-pet-ok: the existing ports' names
    developerMode: () => true, source: () => unboundSource(settings, null), reviewed: async () => true, display: () => display, measure: async () => null,
    openWindow: () => { const win = new Figure(); figures.push(win); return { window: win, loaded: Promise.resolve() }; }, restored: () => {}, publish: () => {},
    modeChanged: (state: 'normal' | 'entering' | 'unbound') => typing.modeChanged(state), readyTimeoutMs: 600_000, headTimeoutMs: 600_000, touch: () => {} } as unknown as UnboundHostPorts);
  t.after(() => { host.quit(); });

  const boxEvent = () => { const win = boxes.at(-1)!; return { sender: win.webContents, senderFrame: win.webContents.mainFrame }; };
  const api = createUnboundInputApi({ invoke: async (channel: string, ...args: unknown[]) => handlers.get(channel)!(boxEvent(), ...args), on: () => {}, removeListener: () => {} } as never);
  async function out() {
    host.apply({ active: true }); await settle();
    const win = figures.at(-1)!;
    await handlers.get(UNBOUND_REQUESTS.getScene)!(win.event()); await handlers.get(UNBOUND_REQUESTS.ready)!(win.event(), { ok: true, modelHeightM: 1.6 }); await settle();
    assert.equal(host.state, 'unbound');
    box.open(rect); await settle();
  }
  /** The page's side: what its box holds, said as it changes. */
  const type = async (lines: HalfLine[]) => { await api.half(lines); };
  return { host, typing, box, boxes, figures, got, api, out, type, texts: () => got.map(line => line.text), setMain: (id: string) => { main = id; }, setIds: (next: string[]) => { ids = next; }, setBroken: (on: boolean) => { broken = on; } };
}

const WAYS: [string, (w: ReturnType<typeof world>) => unknown][] = [
  ['the tray, Ctrl+Alt+U, the window button and 「让她看得见」 (all of them: the host\'s exit)', w => w.host.exit()],
  ['the control window\'s set (active: false)', w => w.host.apply({ active: false })],
  ['「回到小窗」 on the box\'s panel', w => w.api.back()],
  ['her full-screen page died', w => w.figures.at(-1)!.destroy()],
];
for (const [name, leave] of WAYS) {
  test(`half a line goes home, once: ${name}`, async t => {
    const w = world(t); await w.out();
    await w.type([{ text: '打了一半', who: 'g', pasted: [[0, 2]] }]);
    await leave(w); await settle();
    assert.equal(w.host.state, 'normal');
    assert.deepEqual(w.got.map(line => [line.text, line.meant, line.pasted]), [['打了一半', undefined, [[0, 2]]]]);
    await w.out(); w.host.exit(); await settle();
    assert.equal(w.got.length, 1, 'forgotten once handed over');
  });
}

test('the box was hidden (Esc, another window) and she leaves: the half line it still holds goes home, each named when for someone else', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '给她', who: 'g' }, { text: '给 Mumi', who: 'm' }]);
  w.box.close(); w.host.exit(); await settle();
  assert.deepEqual(w.got.map(line => [line.text, line.meant]), [['给她', undefined], ['给 Mumi', 'Mumi']]);
});

test('sent, emptied or taken back: what the host held is forgotten', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '要发的', who: 'g' }]); await w.type([]);
  w.host.exit(); await settle();
  assert.deepEqual(w.texts(), []);
});

test('the box\'s own page died and was not typed in since: what it had said still goes home', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '页面崩前打的', who: 'g' }]);
  w.boxes.at(-1)!.die(); await settle();
  await w.type([]); // the new page's first word: it holds nothing
  w.host.exit(); await settle();
  assert.deepEqual(w.texts(), ['页面崩前打的']);
});

test('the small window could not take it: it is kept and handed over the next time', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '别丢', who: 'g' }]);
  w.setBroken(true); w.host.exit(); await settle();
  w.setBroken(false); await w.out(); await w.type([]); w.host.exit(); await settle();
  assert.deepEqual(w.texts(), ['别丢']);
});

test('quitting does not wait for the page', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '退出前', who: 'g' }]);
  w.host.quit(); w.typing.quit();
  assert.equal(w.boxes.at(-1)!.destroyed, true, 'at once, nothing asked of the page');
});

test('a spoken sentence standing in the box goes home once, with the line typed after it', async t => {
  const w = world(t); await w.out();
  const homes: string[] = [];
  (w.typing as unknown as { inBox: (() => void)[] }).inBox.push(() => homes.push('spoken'));
  await w.type([{ text: '说的那句 接着打的', who: 'g' }]);
  w.host.exit(); await settle();
  assert.deepEqual([w.texts(), homes], [['说的那句 接着打的'], []]);
});

test('a spoken sentence the page has not reported yet keeps its own way home', async t => {
  const w = world(t); await w.out();
  const homes: string[] = [];
  await w.type([{ text: '给 Mumi 的半句', who: 'm' }]);
  w.box.open(rect, false, { text: '说的那句', hint: '没发出去' });
  (w.typing as unknown as { inBox: (() => void)[] }).inBox.push(() => homes.push('spoken'));
  w.host.exit(); await settle();
  assert.deepEqual([w.texts(), homes], [['给 Mumi 的半句'], ['spoken']]);
});

test('the box\'s lines are read without being taken: the field and every one put by, each with whom', () => {
  const box = new BoxLine();
  box.opened('', undefined, 'Gene', 'g');
  box.opened('给 Gene 的半句', undefined, 'Mumi', 'm');
  const lines = [{ text: '给 Mumi 的半句', who: 'm' }, { text: '给 Gene 的半句', who: 'g' }];
  assert.deepEqual(box.halfLines({ text: '给 Mumi 的半句' }), lines);
  assert.deepEqual(box.halfLines({ text: '给 Mumi 的半句' }), lines);
});

/** The real page (src/unbound/input.ts): it says what it holds at every change. */
test('the page tells the host its half lines when typed, opened for another, the cast changes, Esc and send', async () => {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>(), said: unknown[] = [];
  const field = { value: '', placeholder: '', focus() {}, blur() {}, setSelectionRange() {}, addEventListener: (name: string, run: (event: Record<string, unknown>) => void) => { listeners.set(name, run); } };
  const callButton = { textContent: '', classList: { toggle() {} }, setAttribute() {}, addEventListener() {} };
  let open!: (language: string, refill?: unknown, to?: string, who?: string) => void, cast!: (main: string, ids: string[]) => void;
  let answer: () => { ok: boolean; hint?: string } = () => ({ ok: true });
  const api = new Proxy({
    onOpen: (run: typeof open) => { open = run; return () => {}; }, onCast: (run: typeof cast) => { cast = run; return () => {}; }, onCallState: () => () => {},
    half: async (lines: HalfLine[]) => { said.push(lines.map(line => `${line.who}:${line.text}`)); }, submit: async () => answer(), cancel: async () => {}, typed: async () => {},
  }, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] });
  Object.assign(globalThis, {
    document: { title: '', documentElement: { lang: 'zh-CN' }, getElementById: (id: string) => id === 'line' ? field : id === 'call' ? callButton : id === 'hint' ? { textContent: '', dataset: {} } : null },
    window: { addEventListener() {}, unboundInput: api },
  });
  await import('../src/unbound/input');
  const last = async () => { await settle(); return said.at(-1); };
  cast('g', ['g', 'm']); open('zh-CN', undefined, 'Gene', 'g');
  field.value = '半句'; listeners.get('input')!({});
  assert.deepEqual(await last(), ['g:半句']);
  open('zh-CN', undefined, 'Mumi', 'm');
  assert.deepEqual(await last(), ['g:半句']);
  field.value = '另一句'; listeners.get('input')!({});
  assert.deepEqual(await last(), ['m:另一句', 'g:半句']);
  cast('g', ['g']);
  assert.deepEqual(await last(), ['g:半句'], 'the deleted one\'s goes, and hers in the field');
  open('zh-CN', { text: '退回的', hint: '没发出去' }, 'Gene', 'g');
  assert.deepEqual(await last(), ['g:退回的 半句']);
  listeners.get('keydown')!({ key: 'Escape', preventDefault() {} });
  assert.deepEqual(await last(), ['g:半句']);
  field.value = '要发的'; listeners.get('input')!({});
  listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(await last(), [], 'sent: nothing half typed');
  // A line that did not go out stands in the box: the host is told so, however the send failed.
  for (const [name, fail] of [['refused', () => ({ ok: false, hint: '现在发不出去' })], ['threw', () => { throw new Error('no'); }]] as const) {
    answer = fail; field.value = name; listeners.get('input')!({});
    listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
    assert.equal((await last() as string[]).join(), 'g:' + name, name);
    listeners.get('keydown')!({ key: 'Escape', preventDefault() {} });
  }
  // She stepped down while it was on its way: the box opens again with it, for another.
  answer = () => { open('zh-CN', { text: '换人了', hint: '没发出去', moved: true }, 'Gene', 'g'); return { ok: false, hint: '没发出去' }; };
  field.value = '换人了'; listeners.get('input')!({});
  listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(await last(), ['g:换人了']);
});

test('the box\'s page died with a returned line in it: the new page\'s same line is not given twice', async t => {
  const w = world(t); await w.out();
  await w.type([{ text: '退回的那句', who: 'g' }]);
  w.boxes.at(-1)!.die(); await settle();
  await w.type([{ text: '退回的那句 又打了点', who: 'g' }]);
  w.host.exit(); await settle();
  assert.deepEqual(w.texts(), ['退回的那句 又打了点']);
});

test('what a dead box page left behind goes by the cast: a deleted one\'s is dropped, and all of it when another is first', async t => {
  const w = world(t); await w.out();
  w.box.tellCast();
  await w.type([{ text: '给 Gene', who: 'g' }, { text: '给 Mumi', who: 'm' }]);
  w.boxes.at(-1)!.die(); await settle(); await w.type([]);
  w.setIds(['g']); w.box.tellCast();
  w.host.exit(); await settle();
  assert.deepEqual(w.texts(), ['给 Gene']);
  await w.out(); w.box.tellCast(); await w.type([{ text: '旧的第一位的', who: 'g' }]);
  w.boxes.at(-1)!.die(); await settle(); await w.type([]);
  w.setIds(['g', 'm']); w.setMain('m'); w.box.tellCast();
  w.host.exit(); await settle();
  assert.deepEqual(w.texts(), ['给 Gene']);
});

test('a half line is kept for the small window until it says it has it: a new page gets it when it reads', () => {
  const pages = new PageCatchUp(() => false), [line] = homeLines([{ text: '半句' }], null);
  pages.keep(line!);
  assert.deepEqual(pages.take('controls').drafts, []);
  assert.deepEqual(pages.take('pet').drafts, [line]); // no-pet-ok: the existing window kind value
  assert.deepEqual(pages.take('pet').drafts, [line], 'the page died before saying so'); // no-pet-ok: the existing window kind value
  pages.received(line!.groupId!);
  assert.deepEqual(pages.take('pet').drafts, []); // no-pet-ok: the existing window kind value
});
