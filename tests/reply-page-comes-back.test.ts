// Her bubble's own page dies and comes back (docs/claude/2026-12-24-bubble-page-comes-back.md). Until 2026-12-24 the window stayed there with
// nothing in it: what she said after that never reached a bubble. The real host classes; only Electron is fake. No process, no profile.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import type { PetReplyUpdate } from '../shared/foundation/pet-reply'; // no-pet-ok: the existing type and class names
import { PAGE_LIFE_KNOBS, type PageLifeRow } from '../electron/foundation/page-life/plan';
import { buildStageJournalEntry } from '../shared/stage/journal-entries';

const settle = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };

/** A host file, its Electron swapped for fakes. */
function host<T>(file: string, electron: unknown, stubs: Record<string, unknown> = {}): T {
  const filename = new URL(file, import.meta.url), localRequire = createRequire(filename), module = { exports: {} };
  const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  new Function('require', 'module', 'exports', '__dirname', code)((name: string) => name === 'electron' ? electron : stubs[name] ?? localRequire(name),
    module, module.exports, path.dirname(fileURLToPath(filename)));
  return module.exports as T;
}

function fakeElectron() {
  const windows: FakeWindow[] = [], handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const ipcMain = Object.assign(new EventEmitter(), { handle(channel: string, run: (event: unknown, ...args: unknown[]) => unknown) { handlers.set(channel, run); }, removeHandler() {} });
  /** How many of the next loads fail. */
  const failing = { loads: 0 };
  class FakeWindow extends EventEmitter {
    visible = false; destroyed = false; crashed = false; top = false; url = ''; loads = 0; shows = 0; ignore = true;
    bounds = { x: 100, y: 150, width: 400, height: 560 };
    readonly parent: FakeWindow | null;
    readonly sent: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    readonly webContents: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    constructor(options?: { parent?: FakeWindow }) {
      super(); this.parent = options?.parent ?? null; windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: { url: '', executeJavaScript: () => Promise.resolve(0) }, getURL: () => this.url, isDestroyed: () => this.destroyed,
        isCrashed: () => this.crashed, isDevToolsOpened: () => false, forcefullyCrashRenderer: () => this.die('killed'), focus() {},
        send: (_channel: string, value: unknown) => { if (!this.crashed) this.sent.push(value); }, setWindowOpenHandler: () => {},
      });
    }
    die(reason = 'crashed') { this.crashed = true; this.sent.length = 0; this.webContents.emit('render-process-gone', {}, { reason, exitCode: 1 }); }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return false; }
    getOpacity() { return 1; } getParentWindow() { return this.parent; }
    isAlwaysOnTop() { return this.top; } setAlwaysOnTop(value: boolean) { this.top = value; }
    getBounds() { return { ...this.bounds }; } setBounds(value: typeof this.bounds) { this.bounds = { ...value }; }
    setIgnoreMouseEvents(value: boolean) { this.ignore = value; }
    loadURL(url: string) {
      this.loads++; this.url = url; this.webContents.mainFrame.url = url;
      if (failing.loads > 0) { failing.loads--; return Promise.reject(Object.assign(new Error('failed'), { errno: -2 })); }
      this.crashed = false;
      return Promise.resolve().then(() => { this.webContents.emit('did-finish-load'); });
    }
    loadFile(file: string) { return this.loadURL(file); }
    showInactive() { this.visible = true; this.shows++; this.emit('show'); }
    show() { this.showInactive(); } focus() {}
    hide() { const changed = this.visible; this.visible = false; if (changed) this.emit('hide'); }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.webContents.emit('destroyed'); this.emit('closed'); }
  }
  const electron = { BrowserWindow: FakeWindow, ipcMain, screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) } };
  return { electron, windows, ipcMain, handlers, failing, FakeWindow };
}

interface Reply {
  update(value: PetReplyUpdate): { lingerMs: number } | undefined; dispose(): void; clear(): void; // no-pet-ok: the existing type and class names
  waitForCompletedPrefix(body: string, minimumEnd: number, signal: AbortSignal, ms: number, commit: (text: string) => boolean): Promise<boolean>;
  setPagePorts(ports: { closing(): boolean; record(row: PageLifeRow): void }): void; retryPage(): void; bubbleLost(): boolean; followingText(): string | null;
}
function bubble(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  t.mock.method(console, 'error', () => {});
  const world = fakeElectron(), rows: PageLifeRow[] = [], state = { closing: false };
  const { PetReplyWindow } = host<{ PetReplyWindow: new (owner: unknown, linger?: () => number) => Reply }>('../electron/brain/reply-window.ts', world.electron); // no-pet-ok: the existing type and class names
  const owner = new world.FakeWindow(); owner.visible = true;
  const reply = new PetReplyWindow(owner, () => 8_000); // no-pet-ok: the existing type and class names
  reply.setPagePorts?.({ closing: () => state.closing, record: row => rows.push(row) });
  t.after(() => reply.dispose());
  const child = () => world.windows[1]!;
  const tick = async (ms: number) => { await settle(); t.mock.timers.tick(ms); await settle(); };
  const say = (text: string, state: 'streaming' | 'complete' = 'streaming') => reply.update({ text, state, anchor: { x: 200, y: 210, radius: 110, visible: true } });
  const drawn = () => { const last = [...child().sent].reverse(); return { text: last.find(value => typeof value.text === 'string')?.text as string | undefined, token: last[0]?.presentationToken as string | undefined }; };
  const paint = () => world.ipcMain.emit('desk:reply-presented', { sender: child().webContents, senderFrame: child().webContents.mainFrame }, drawn().token);
  const back = async () => { for (const ms of PAGE_LIFE_KNOBS.returnAfterMs) await tick(ms); };
  return { ...world, reply, owner, rows, state, child, tick, say, drawn, paint, back };
}

test('the bubble\'s page dies: it comes back in the same window with the same words, and the next words are shown', async t => {
  const f = bubble(t); f.say('第一句。'); await f.tick(0);
  assert.equal(f.child().visible, true);
  const token = f.drawn().token;
  f.child().die(); await settle();
  assert.equal(f.child().visible, false, 'an empty window is not left up');
  await f.back();
  assert.equal(f.windows.length, 2); assert.equal(f.child().loads, 2);
  assert.equal(f.child().visible, true); assert.equal(f.drawn().text, '第一句。');
  assert.ok(f.drawn().token && f.drawn().token !== token, 'the new page paints it anew');
  f.say('第一句。第二句。'); assert.equal(f.drawn().text, '第一句。第二句。');
  assert.deepEqual(f.rows.map(row => [row.event, row.ended]), [['gone', 'crashed'], ['back', null]]);
});

test('dead while nothing is on it (the user sees nothing): it is back before her next line', async t => {
  const f = bubble(t); f.say('一句。'); await f.tick(0); f.reply.clear();
  f.child().die('oom'); await f.back();
  assert.equal(f.child().loads, 2); assert.equal(f.child().visible, false);
  f.say('又一句。'); assert.equal(f.child().visible, true); assert.equal(f.drawn().text, '又一句。');
});

test('a finished reply keeps the rest of its time through a death of the page, not a new whole one', async t => {
  const f = bubble(t); f.say('说完了。', 'complete'); await f.tick(5_000);
  f.child().die(); await f.tick(PAGE_LIFE_KNOBS.returnAfterMs[0]!); // out of sight meanwhile: not counted
  assert.equal(f.child().visible, true);
  await f.tick(2_900); assert.equal(f.child().visible, true);
  await f.tick(200); assert.equal(f.child().visible, false);
});

for (const end of [0, 4]) test(`a sentence waiting for the bubble (end ${end}) waits for the page that comes back: read once, not failed`, async t => {
  const f = bubble(t); f.say('念这一句。'); await f.tick(0);
  if (!end) { f.child().die(); await settle(); }
  const committed: string[] = [], stop = new AbortController(); let done: boolean | undefined;
  void f.reply.waitForCompletedPrefix('念这一句。', end, stop.signal, 30_000, text => { committed.push(text); return true; }).then(value => { done = value; });
  await settle();
  if (end) { f.child().die(); await settle(); }
  assert.equal(done, undefined, 'neither read blind nor given up');
  await f.back(); if (end) f.paint(); await settle();
  assert.equal(done, true); assert.deepEqual(committed, ['念这一句。']);
});

test('it keeps dying: it stops after a few, her voice waits for no bubble, and much later new words bring it back', async t => {
  const f = bubble(t); f.say('一。'); await f.tick(0);
  for (let death = 0; death < PAGE_LIFE_KNOBS.returns; death++) { f.child().die(); await f.back(); }
  assert.equal(f.child().loads, 1 + PAGE_LIFE_KNOBS.returns);
  f.child().die(); await f.back(); await f.tick(60_000);
  assert.equal(f.child().loads, 1 + PAGE_LIFE_KNOBS.returns, 'no more loads');
  assert.equal(f.rows.at(-1)!.event, 'stopped');
  assert.equal(f.reply.bubbleLost(), true); assert.equal(f.reply.followingText(), '');
  let read: boolean | undefined;
  f.say('二。');
  void f.reply.waitForCompletedPrefix('二。', 0, new AbortController().signal, 30_000, () => true).then(value => { read = value; });
  await f.tick(100); assert.equal(read, true, 'she still speaks'); assert.equal(f.child().loads, 1 + PAGE_LIFE_KNOBS.returns);
  await f.tick(PAGE_LIFE_KNOBS.recentMs);
  f.say('三。'); await f.back();
  assert.equal(f.child().loads, 2 + PAGE_LIFE_KNOBS.returns);
  assert.equal(f.child().visible, true); assert.equal(f.drawn().text, '三。'); assert.equal(f.reply.bubbleLost(), false);
});

test('a stopped bubble and her in the tray: no sentence is read from there; minimized, her voice goes on', async t => {
  const f = bubble(t); f.say('一。'); await f.tick(0);
  for (let death = 0; death <= PAGE_LIFE_KNOBS.returns; death++) { f.child().die(); await f.back(); }
  const wait = async () => { let done: boolean | undefined; void f.reply.waitForCompletedPrefix('一。', 1, new AbortController().signal, 30_000, () => true).then(value => { done = value; }); await f.tick(100); return done; };
  f.owner.visible = false; f.owner.emit('hide'); f.say('一。');
  assert.equal(f.reply.bubbleLost(), false); assert.equal(await wait(), false, 'hidden to the tray');
  f.owner.visible = true; f.owner.isMinimized = () => true; f.say('一。');
  assert.equal(await wait(), true, 'minimized is a step away');
});

test('asking to see her tries a stopped bubble again at once; a bubble that is well is left alone', async t => {
  const f = bubble(t); f.say('一。'); await f.tick(0);
  f.reply.retryPage(); await f.back(); assert.equal(f.child().loads, 1);
  for (let death = 0; death <= PAGE_LIFE_KNOBS.returns; death++) { f.child().die(); await f.back(); }
  f.reply.retryPage(); await f.back();
  assert.equal(f.child().loads, 2 + PAGE_LIFE_KNOBS.returns); assert.equal(f.drawn().text, '一。'); assert.equal(f.child().visible, true);
});

test('a first load that fails is tried again, and is not tried for ever', async t => {
  const f = bubble(t); f.failing.loads = 1; f.say('一。'); await f.back();
  assert.equal(f.child().loads, 2); assert.equal(f.child().visible, true); assert.equal(f.drawn().text, '一。');
  f.reply.clear(); f.failing.loads = 100; f.child().die(); for (let i = 0; i < 6; i++) await f.back();
  assert.equal(f.child().loads, 2 + PAGE_LIFE_KNOBS.returns - 1, 'the earlier endings count too');
});

test('quitting or disposed: a dead page is not loaded again', async t => {
  const f = bubble(t); f.say('一。'); await f.tick(0);
  f.state.closing = true; f.child().die(); await f.back(); assert.equal(f.child().loads, 1);
  f.state.closing = false; f.reply.dispose(); await f.back(); assert.equal(f.child().loads, 1); assert.equal(f.child().destroyed, true);
});

test('the journal takes a row about the bubble\'s page', () => {
  assert.ok(buildStageJournalEntry('page-life', { window: 'bubble', event: 'gone', ended: 'crashed', exitCode: 1, recent: 1, ms: null }, null));
});

test('the app side: every way of asking to see her tries a stopped bubble; the bubble gets the journal and the quit', async () => {
  const rows: Array<Record<string, unknown>> = [], quit = { exiting: false }; let tried = 0;
  const needs = { petReply: { retryPage: () => { tried++; } }, journalCharacterId: () => 'card', appJournal: { record: (row: Record<string, unknown>) => { rows.push(row); } } }; // no-pet-ok: the wiring's existing name
  const wiring = host<typeof import('../electron/wiring/page-life-wiring')>('../electron/wiring/page-life-wiring.ts', { app: {}, crashReporter: {}, dialog: {} },
    { './stage-wiring': { needs }, './stage-window-wiring': {}, './shell-wiring': {}, './quit-wiring': quit, './model-trial-wiring': {} });
  await wiring.bringSmallPage(); assert.equal(tried, 1);
  let ports: { closing(): boolean; record(row: PageLifeRow): void } | undefined;
  wiring.watchBubblePage({ setPagePorts: given => { ports = given; } });
  assert.equal(ports!.closing(), false); quit.exiting = true; assert.equal(ports!.closing(), true);
  ports!.record({ event: 'back', ended: null, exitCode: null, recent: 1, ms: 5 });
  assert.deepEqual(rows.map(row => [row.type, row.window, row.characterId]), [['page-life', 'bubble', 'card']]);
});

// ---- the two small windows of the full screen: the input box and the card beside her

function unbound<T>(file: string) {
  const world = fakeElectron();
  const module = host<T>(file, world.electron, { '../stage': { joinEverySpace() {} } });
  return { ...world, module };
}
const card = { proposalId: 'p', state: 'open' } as never;
const page = { electronDir: '.', distDir: '.' };

test('the card beside her: its dead window is taken down and the card is put up again, once', async t => {
  t.mock.method(console, 'error', () => {});
  const f = unbound<typeof import('../electron/unbound/card-window')>('../electron/unbound/card-window.ts');
  const view = new f.module.UnboundCardWindow({ page, choose: async () => null, drawn: () => {} });
  view.show({ x: 1, y: 2, width: 340, height: 250 }, card, 'end'); await settle();
  f.windows[0]!.die(); await settle();
  assert.equal(f.windows[0]!.destroyed, true); assert.equal(f.windows.length, 2); assert.equal(f.windows[1]!.visible, true); assert.equal(f.windows[1]!.sent.length, 1);
  f.windows[1]!.die(); await settle();
  assert.equal(f.windows[1]!.destroyed, true); assert.equal(f.windows.length, 2, 'not for ever');
  view.show({ x: 1, y: 2, width: 340, height: 250 }, card, 'end'); await settle(); view.hide();
  f.windows[2]!.die(); await settle();
  assert.equal(f.windows.length, 3, 'a card that was away is not put up again'); assert.equal(f.windows[2]!.destroyed, true);
});

test('T-1970: a card taken back while its page was still loading is never sent to the page', async () => {
  for (const replaced of [false, true]) {
    const f = unbound<typeof import('../electron/unbound/card-window')>('../electron/unbound/card-window.ts');
    const view = new f.module.UnboundCardWindow({ page, choose: async () => null, drawn: () => {} });
    const rect = { x: 1, y: 2, width: 340, height: 250 }, first = { offerId: '1' } as never, next = { offerId: '2' } as never;
    view.show(rect, first, 'end'); view.push(first); view.hide();
    if (replaced) view.show(rect, next, 'end');
    await settle();
    assert.deepEqual(f.windows[0]!.sent, replaced ? [next] : []);
  }
});

test('the input box: its dead window is taken down; an open box opens again once, a closed one stays closed', async t => {
  t.mock.method(console, 'error', () => {});
  const f = unbound<typeof import('../electron/unbound/input-window')>('../electron/unbound/input-window.ts');
  const box = new f.module.InputBoxWindow({ page, call: { isOn: () => false, subscribe: () => () => {} } } as never);
  box.open({ x: 1, y: 2, width: 320, height: 78 }); await settle();
  f.windows[0]!.die(); await settle();
  assert.equal(f.windows[0]!.destroyed, true); assert.equal(f.windows.length, 2); assert.equal(box.isOpen(), true);
  f.windows[1]!.die(); await settle();
  assert.equal(f.windows[1]!.destroyed, true); assert.equal(f.windows.length, 2); assert.equal(box.isOpen(), false);
  box.open({ x: 1, y: 2, width: 320, height: 78 }); await settle(); box.close();
  f.windows[2]!.die(); await settle();
  assert.equal(f.windows.length, 3); assert.equal(f.windows[2]!.destroyed, true);
});

/** An open box with a line that did not go out in it, and the box page's own requests. */
async function boxWithLine(submit: () => { ok: boolean; hint?: string } = () => ({ ok: true })) {
  const f = unbound<typeof import('../electron/unbound/input-window')>('../electron/unbound/input-window.ts');
  const box = new f.module.InputBoxWindow({ page, submit, cancel: () => { box.close(); }, call: { isOn: () => false, subscribe: () => () => {} } } as never);
  const rect = { x: 1, y: 2, width: 320, height: 78 };
  box.open(rect, false, { text: '昨天那件事', hint: '没发出去' }); await settle();
  const press = async (channel: string, ...args: unknown[]) => { const win = f.windows.at(-1)!; await f.handlers.get(channel)!({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, ...args); await settle(); };
  /** The text each new page was opened with (undefined: an empty box). */
  const openedWith = () => (f.windows.at(-1)!.sent.find(value => typeof value === 'string' || typeof value?.language === 'string') as { text?: string } | undefined)?.text;
  return { ...f, box, rect, press, openedWith };
}

test('the input box page dies with a line that did not go out in it: the new page has the line again', async t => {
  t.mock.method(console, 'error', () => {});
  const f = await boxWithLine();
  assert.equal(f.openedWith(), '昨天那件事');
  f.windows[0]!.die(); await settle();
  assert.equal(f.windows.length, 2); assert.equal(f.openedWith(), '昨天那件事');
});

test('the input box page dies while the box is away: the line is there at the next open; sent or closed with Esc, it does not come back', async t => {
  t.mock.method(console, 'error', () => {});
  const away = await boxWithLine();
  away.box.close(); away.windows[0]!.die(); await settle();
  away.box.open(away.rect); await settle();
  assert.equal(away.openedWith(), '昨天那件事', 'another window took the focus, then the page died');
  const sent = await boxWithLine();
  await sent.press('unbound:input-submit', '昨天那件事');
  sent.windows[0]!.die(); await settle();
  assert.equal(sent.openedWith(), undefined, 'sent: an empty box, never a second send');
  const left = await boxWithLine();
  await left.press('unbound:input-cancel'); left.windows[0]!.die(); await settle();
  left.box.open(left.rect); await settle();
  assert.equal(left.openedWith(), undefined, 'Esc lets it go');
  const refused = await boxWithLine(() => ({ ok: false, hint: '现在发不出去' }));
  await refused.press('unbound:input-submit', '改过的话');
  refused.windows[0]!.die(); await settle();
  assert.equal(refused.openedWith(), '改过的话', 'it did not go: it is still the line in the box');
});

test('a second line comes back while the box is away: the page puts it in front of the first, and a new page gets both', async t => {
  t.mock.method(console, 'error', () => {});
  const f = await boxWithLine();
  f.box.close(); // another window took the focus: the first line stays in the page
  f.box.open(f.rect, false, { text: '还有一句', hint: '没发出去' }); await settle(); // not `keep`: the box was not open
  f.windows[0]!.die(); await settle();
  assert.equal(f.openedWith(), '还有一句 昨天那件事');
});
