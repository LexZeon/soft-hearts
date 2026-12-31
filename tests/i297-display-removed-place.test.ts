import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundHost, type UnboundIpcEvent, type UnboundWindowLike } from '../electron/unbound/host';
import { unboundSource } from '../electron/unbound/source';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { lookOfPlacement, type ScreenFrame } from '../shared/unbound/screen-terms';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../shared/unbound/world';

// I-297, DeepSeek review c591 item 3 (thanks: its repro found it). A display change rebuilds her world; her placement is in world metres, and
// the metres belong to the old display's physical size. Unplugging the display she is out on (or a change of its size or scale) must keep her
// where the user saw her: the same share across and of the height, on screen. Without measurements the physical size is the nominal 96 DIP per
// inch, so a smaller primary (A: 0.41 m wide) than the unplugged one (B: 0.68 m) put her at across -0.20, off the left edge.

const A: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 }, scaleFactor: 5 / 3, internal: true };
const B: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 }, scaleFactor: 1, internal: false };

class FakeWindow implements UnboundWindowLike {
  readonly frame = {}; visible = false; destroyed = false;
  private gone: (() => void)[] = [];
  readonly webContents = { id: 51, mainFrame: this.frame, send: () => {}, isDestroyed: () => this.destroyed };
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
  showInactive() { this.visible = true; } hide() { this.visible = false; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; for (const cb of this.gone.splice(0)) cb(); }
  setIgnoreMouseEvents() {} setBounds(_bounds: Rect) {}
  onGone(cb: () => void) { this.gone.push(cb); }
  event(): UnboundIpcEvent { return { sender: { id: this.webContents.id, mainFrame: this.frame }, senderFrame: this.frame }; }
}
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\models\\her.pmx', url: 'mmd-asset://t/her.pmx', name: 'her.pmx' } };

function world(start: DisplayFacts[]) {
  const state = { displays: start };
  const handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  const windows: FakeWindow[] = [];
  const small = { bounds: { x: 1100, y: 300, width: 400, height: 560 }, isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
    getBounds() { return { ...this.bounds }; }, setBounds(b: Rect) { this.bounds = { ...b }; }, hide() {}, showInactive() {} };
  const displayAt = (r: Rect) => state.displays.find(d => r.x + r.width / 2 >= d.bounds.x && r.x + r.width / 2 < d.bounds.x + d.bounds.width) ?? state.displays[0]!;
  const host = new UnboundHost({
    ipcMain: { handle: (channel, listener) => { handlers.set(channel, listener); }, removeHandler: channel => { handlers.delete(channel); } },
    pet: () => small as never, petWanted: () => true, developerMode: () => false, source: () => unboundSource(settings, null), reviewed: async () => false, // no-pet-ok: the port's existing name
    display: id => state.displays.find(d => d.id === id) ?? state.displays[0]!, displays: () => state.displays, companionDisplayId: () => displayAt(small.bounds).id,
    measure: async () => null, openWindow: () => { const win = new FakeWindow(); windows.push(win); return { window: win, loaded: Promise.resolve() }; },
    restored: () => {}, publish: () => {},
  });
  const call = async (channel: string, win: FakeWindow, value?: unknown) => handlers.get(channel)!(win.event(), value);
  const look = (win: FakeWindow) => {
    const scene = handlers.get(UNBOUND_REQUESTS.getScene)!(win.event()) as UnboundScene;
    return lookOfPlacement(scene.world as unknown as ScreenFrame, 1.6, scene.world.placement)!;
  };
  const enter = async () => {
    host.enter(); await flush();
    const win = windows.at(-1)!;
    await call(UNBOUND_REQUESTS.ready, win, { ok: true, modelHeightM: 1.6 }); await flush();
    return win;
  };
  return { state, host, call, look, enter };
}

test('the display she is out on is unplugged: she is on the primary at the share across the user saw, on screen (c591 item 3)', async () => {
  const w = world([A, B]);
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush(); // over to B: she arrives near its left edge
  const onB = w.look(win);
  w.state.displays = [A]; w.host.displayChanged(); await flush();
  const onA = w.look(win);
  assert.ok(onA.across >= 0 && onA.across <= 1, `on screen (across ${onA.across.toFixed(3)})`);
  assert.ok(Math.abs(onA.across - onB.across) < 0.04, `the same share across: ${onB.across.toFixed(3)} -> ${onA.across.toFixed(3)}`);
  assert.ok(Math.abs(onA.size - onB.size) / onB.size < 0.05, `the same share of the height: ${onB.size.toFixed(3)} -> ${onA.size.toFixed(3)}`);
  w.host.quit();
});

test('her own display changes scale (its size in DIP, so its estimated width): she stays where the user saw her (c591 item 3)', async () => {
  const w = world([A]);
  const win = await w.enter();
  const before = w.look(win);
  // 5/3 -> 2: the same panel, fewer DIP. The nominal estimate gives a narrower screen; the old metres would slide her outwards and grow her.
  w.state.displays = [{ ...A, bounds: { x: 0, y: 0, width: 1280, height: 800 }, workArea: { x: 0, y: 0, width: 1280, height: 766 }, scaleFactor: 2 }];
  w.host.displayChanged(); await flush();
  const after = w.look(win);
  assert.ok(Math.abs(after.across - before.across) < 0.04, `the same share across: ${before.across.toFixed(3)} -> ${after.across.toFixed(3)}`);
  assert.ok(Math.abs(after.size - before.size) / before.size < 0.05, `the same share of the height: ${before.size.toFixed(3)} -> ${after.size.toFixed(3)}`);
  w.host.quit();
});

test('a display change that does not touch her display leaves her exactly where she stood (no carrying for nothing)', async () => {
  const w = world([A, B]);
  const win = await w.enter();
  const before = w.look(win);
  w.state.displays = [A]; w.host.displayChanged(); await flush(); // B goes; she is on A
  const after = w.look(win);
  assert.equal(after.across, before.across); assert.equal(after.size, before.size);
  w.host.quit();
});
