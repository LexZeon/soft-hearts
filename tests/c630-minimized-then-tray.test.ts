// no-pet-ok-file: the reply window's and the settings' existing names
/**
 * Review c630 item 4 (docs/claude/2026-12-24-review-c630.md): minimized first, then put away in the tray (the settings switch, her window closed from
 * the taskbar, "hide" said to her). Windows calls it minimized all the while, and she was taken for only stepping away.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { chatSeen, hideEndsReply, hideMeansGone, leaveClearsVision, minimizedAway, toTray, windowPresenceFacts, herHere, awayAwareVision } from '../shared/foundation/step-away';
import { applyPetWindowSettings, type PetSettingsWindow } from '../electron/stage/pet-window-settings';
import { UnboundMode } from '../electron/unbound/mode';
import { companionHiddenStep } from '../electron/stage/companion-hidden';
import type { PetReplyUpdate } from '../shared/foundation/pet-reply';
import { PAGE_LIFE_KNOBS, type PageLifeRow } from '../electron/foundation/page-life/plan';

const settle = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };
function host<T>(file: string, electron: unknown): T {
  const filename = new URL(file, import.meta.url), localRequire = createRequire(filename), module = { exports: {} };
  const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  new Function('require', 'module', 'exports', '__dirname', code)((name: string) => name === 'electron' ? electron : localRequire(name),
    module, module.exports, path.dirname(fileURLToPath(filename)));
  return module.exports as T;
}
function fakeElectron() {
  const windows: FakeWindow[] = [], ipcMain = Object.assign(new EventEmitter(), { handle() {}, removeHandler() {} });
  class FakeWindow extends EventEmitter {
    visible = false; destroyed = false; crashed = false; top = false; url = ''; loads = 0;
    bounds = { x: 100, y: 150, width: 400, height: 560 };
    readonly parent: FakeWindow | null;
    readonly sent: any[] = [];
    readonly webContents: any;
    constructor(options?: { parent?: FakeWindow }) {
      super(); this.parent = options?.parent ?? null; windows.push(this);
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: { url: '', executeJavaScript: () => Promise.resolve(0) }, getURL: () => this.url, isDestroyed: () => this.destroyed,
        isCrashed: () => this.crashed, isDevToolsOpened: () => false, forcefullyCrashRenderer: () => this.die('killed'), focus() {},
        send: (_channel: string, value: unknown) => { if (!this.crashed) this.sent.push(value); }, setWindowOpenHandler: () => {},
      });
    }
    die(reason = 'crashed') { this.crashed = true; this.sent.length = 0; this.webContents.emit('render-process-gone', {}, { reason, exitCode: 1 }); }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } minimized = false; isMinimized() { return this.minimized; } moveTop() {}
    /* as measured on Windows (2026-12-24, Electron 45): minimized is not visible; hide() on it says 'hide' and it is still minimized; any show restores it */
    minimize() { this.visible = false; this.minimized = true; this.emit('minimize'); }
    restore() { this.minimized = false; this.visible = true; this.emit('restore'); }
    getOpacity() { return 1; } getParentWindow() { return this.parent; }
    isAlwaysOnTop() { return this.top; } setAlwaysOnTop(value: boolean) { this.top = value; }
    getBounds() { return { ...this.bounds }; } setBounds(value: typeof this.bounds) { this.bounds = { ...value }; }
    setIgnoreMouseEvents() {}
    loadURL(url: string) { this.loads++; this.url = url; this.webContents.mainFrame.url = url; this.crashed = false; return Promise.resolve().then(() => { this.webContents.emit('did-finish-load'); }); }
    loadFile(file: string) { return this.loadURL(file); }
    showInactive() { const was = this.minimized; this.minimized = false; this.visible = true; if (was) this.emit('restore'); this.emit('show'); }
    hidden = 0; hide() { this.hidden++; const changed = this.visible || this.minimized; this.visible = false; if (changed) this.emit('hide'); }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.webContents.emit('destroyed'); this.emit('closed'); }
  }
  const electron = { BrowserWindow: FakeWindow, ipcMain, screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) } };
  return { electron, windows, ipcMain, FakeWindow };
}
interface Reply {
  update(value: PetReplyUpdate): unknown; dispose(): void;
  waitForCompletedPrefix(body: string, minimumEnd: number, signal: AbortSignal, ms: number, commit: (text: string) => boolean): Promise<boolean>;
  setPagePorts(ports: { closing(): boolean; record(row: PageLifeRow): void }): void;
  bubbleLost(): boolean; followingText(): string | null;
}
function bubble(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  t.mock.method(console, 'error', () => {});
  const world = fakeElectron();
  const { PetReplyWindow } = host<{ PetReplyWindow: new (owner: unknown, linger?: () => number) => Reply }>('../electron/brain/reply-window.ts', world.electron);
  const owner = new world.FakeWindow(); owner.visible = true;
  const reply = new PetReplyWindow(owner, () => 8_000);
  reply.setPagePorts({ closing: () => false, record: () => {} });
  t.after(() => reply.dispose());
  const child = () => world.windows[1]!;
  const tick = async (ms: number) => { await settle(); t.mock.timers.tick(ms); await settle(); };
  const say = (text: string) => reply.update({ text, state: 'streaming', anchor: { x: 200, y: 210, radius: 110, visible: true } });
  const back = async () => { for (const ms of PAGE_LIFE_KNOBS.returnAfterMs) await tick(ms); };
  return { world, reply, owner, child, tick, say, back };
}


const off = { visible: false, alwaysOnTop: false, clickThrough: false }, on = { ...off, visible: true }, mouse = { sync: () => {} };
const everyRule = (win: { isDestroyed(): boolean; isVisible(): boolean; isMinimized(): boolean }) => ({ away: minimizedAway(win), ends: hideEndsReply(win), seen: chatSeen(win), here: herHere(windowPresenceFacts(win)),
  looks: awayAwareVision({ visible: false, window: win, displayId: null, lastDisplayId: 2 }).visible, clears: leaveClearsVision(win, 'pet', false) });
const stepped = { away: true, ends: false, seen: true, here: true, looks: true, clears: false }, gone = { away: false, ends: true, seen: false, here: false, looks: false, clears: true };

test('the saved switch puts a minimized window in the tray, and every rule then takes her for gone; shown again, a minimize is a step away as before', () => {
  const { FakeWindow } = fakeElectron(), win = new FakeWindow(); win.visible = true;
  const apply = (settings: typeof on, wanted?: boolean) => applyPetWindowSettings(win as unknown as PetSettingsWindow, settings, mouse, wanted);
  win.minimize(); apply(on); assert.deepEqual(everyRule(win), stepped, 'a settings change leaves a minimized window where it is'); assert.equal(win.minimized, true);
  let heard: unknown; win.on('hide', () => { heard = everyRule(win); });
  apply(off); assert.equal(win.hidden, 1, 'out of the taskbar'); assert.deepEqual(heard, gone, 'known to whoever hears of the hide'); assert.deepEqual(everyRule(win), gone);
  apply(off); assert.equal(win.hidden, 1, 'once');
  apply(on); assert.equal(win.isVisible(), true, 'the switch brings her back'); win.minimize(); assert.deepEqual(everyRule(win), stepped);
  apply(off); win.restore(); win.minimize(); assert.deepEqual(everyRule(win), stepped, 'brought back another way');
  apply(off, true); assert.equal(win.hidden, 2, 'out in Unbound the switch is still on: minimized before, minimized when she is home'); assert.deepEqual(everyRule(win), stepped);
});

test('her companion window: a minimize pauses the watching together, a hide after it ends the reply', () => {
  const { FakeWindow } = fakeElectron(), win = new FakeWindow(), log: string[] = []; win.visible = true;
  const step = () => companionHiddenStep(win, { onScreen: () => false, stopSystemAudio() {}, cancelCompletedReply: () => { log.push('ends'); }, resetPointer() {}, minimized: () => { log.push('minimized'); } });
  win.minimize(); step(); assert.deepEqual(log.splice(0), ['minimized']);
  toTray(win); step(); assert.deepEqual(log, ['ends']);
});

/** The reply window above is loaded on its own, with its own copy of the rules (the app's host is one bundle, with one). */
const sameCopy = createRequire(new URL('../electron/brain/reply-window.ts', import.meta.url))('../../shared/foundation/step-away') as { toTray: typeof toTray };

test('a stopped bubble: minimized, a sentence is still read; put in the tray after that, none is, and it is not coming back to be read from', async t => {
  for (const tray of [false, true]) {
    const f = bubble(t);
    f.say('一。'); await f.tick(0);
    for (let death = 0; death <= PAGE_LIFE_KNOBS.returns; death++) { f.child().die(); await f.back(); }
    f.owner.minimize(); if (tray) sameCopy.toTray(f.owner);
    f.say('一。');
    let read: boolean | undefined; const stop = new AbortController(); t.after(() => stop.abort());
    void f.reply.waitForCompletedPrefix('一。', 1, stop.signal, 30_000, () => true).then(value => { read = value; });
    await f.tick(100);
    assert.equal(read, !tray); assert.equal(f.reply.bubbleLost(), !tray);
    f.reply.dispose(); t.mock.timers.reset(); t.mock.restoreAll();
  }
});

// ---- a Mac's 'hide' (2026-12-24, DeepSeek c633; docs/claude/2026-12-24-read-on-minimized.md) ------------------------------------------------
// No Mac here: windows that behave as Electron's source says a Mac's do. 'hide' and 'show' there only say whether anything of her can be seen:
// they come with a minimize too (before or after it), and when another window covers all of her.

function onPlatform(t: TestContext, platform: 'darwin' | 'win32') {
  const own = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...own, value: platform }); t.after(() => Object.defineProperty(process, 'platform', own));
}
const minimizeAs = { 'minimize, then hide': ['minimize', 'hide'], 'hide, then minimize': ['hide', 'minimize'], 'minimize alone': ['minimize'] } as const;

test('a Mac: minimized or only covered, her words stay in the bubble whichever event comes first, and are up again when she shows', async t => {
  onPlatform(t, 'darwin');
  for (const [name, events] of Object.entries(minimizeAs)) {
    const f = bubble(t); f.say('一。'); await f.tick(100);
    assert.equal(f.child().visible, true, 'up');
    f.owner.visible = false;
    for (const event of events) { if (event === 'minimize') f.owner.minimized = true; f.owner.emit(event); await f.tick(0); }
    assert.equal(f.reply.followingText(), '一。', name);
    f.child().hide(); // it goes with her window
    f.owner.restore(); f.owner.emit('show'); await f.tick(100);
    assert.equal(f.child().visible, true, name); assert.equal(f.child().sent.at(-1).waiting, false);
    f.reply.dispose(); t.mock.timers.reset(); t.mock.restoreAll();
  }
  const f = bubble(t); f.say('一。'); await f.tick(100);
  f.owner.visible = false; f.owner.emit('hide'); f.child().hide(); await f.tick(100); // covered by another window: not minimized
  f.owner.visible = true; f.owner.emit('show'); await f.tick(100);
  assert.equal(f.child().visible, true, 'uncovered: the same words'); assert.equal(f.reply.followingText(), '一。');
  f.reply.dispose(); t.mock.timers.reset(); t.mock.restoreAll();
});

test('put away by us, her words go, on a Mac and on Windows; on Windows any hide of her window is one', async t => {
  for (const platform of ['darwin', 'win32'] as const) {
    onPlatform(t, platform);
    const f = bubble(t); f.say('一。'); await f.tick(100);
    sameCopy.toTray(f.owner); f.owner.showInactive(); await f.tick(100);
    assert.equal(f.reply.followingText(), null, platform); assert.equal(f.child().visible, false, platform);
    f.reply.dispose(); t.mock.timers.reset(); t.mock.restoreAll();
  }
  const f = bubble(t); f.say('一。'); await f.tick(100);
  f.owner.hide(); f.owner.showInactive(); await f.tick(100);
  assert.equal(f.reply.followingText(), null, 'Windows: as before');
  f.reply.dispose(); t.mock.timers.reset(); t.mock.restoreAll();
});

test('going out to the full screen puts her small window away by us: her words there go, on a Mac too', async () => {
  const { FakeWindow } = fakeElectron(), win = new FakeWindow(); win.visible = true;
  const mode = new UnboundMode({ pet: () => win, petWanted: () => true, restored() {}, changed() {}, open: async () => ({ isDestroyed: () => false, showInactive() {}, destroy() {} }) } as never);
  let gone: boolean | undefined; win.on('hide', () => { gone = hideMeansGone(win, true); });
  await mode.enter(); assert.equal(gone, true);
  mode.exit(); assert.equal(win.visible, true); assert.equal(hideMeansGone(win, true), false, 'home again: a later hide on a Mac is a cover or a minimize');
});

test('minimized, put away, then shown by the switch: she is back also on a Mac, where showing a window leaves it in the Dock', () => {
  for (const mac of [true, false]) {
    const { FakeWindow } = fakeElectron(), win = new FakeWindow(); win.visible = true; let restores = 0;
    const restore = win.restore.bind(win); win.restore = () => { restores++; restore(); };
    if (mac) win.showInactive = () => { if (!win.minimized) win.visible = true; win.emit('show'); };
    const apply = (settings: typeof on) => applyPetWindowSettings(win as unknown as PetSettingsWindow, settings, mouse);
    win.minimize(); apply(off); apply(on);
    assert.equal(win.visible, true); assert.equal(win.minimized, false);
    assert.equal(restores, mac ? 1 : 0, 'Windows: showing brings her back, and nothing takes the focus');
  }
});

test('minimized, her bubble keeps up with what she reads, unseen, so a restore starts at the sentence she is at', async t => {
  const w = bubble(t); w.say('一。'); await w.tick(100);
  const child = w.child(); assert.equal(child.visible, true);
  w.owner.minimize(); const before = child.sent.length;
  w.say('一。二。'); w.say('一。二。三。'); await w.tick(100);
  assert.equal(child.sent.length > before, true); assert.equal(child.sent.at(-1).text, '一。二。三。', 'its page has the words already');
  assert.equal(child.sent.at(-1).presentationToken, null, 'nothing is taken for shown'); assert.equal(child.visible, false);
  w.owner.restore(); await w.tick(100);
  assert.equal(child.visible, true); assert.equal(typeof child.sent.at(-1).presentationToken, 'string');
});
