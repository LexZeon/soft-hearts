// I-297: the full-screen window follows her across displays. Fake displays with different scale
// factors; the host's real mode and place code (electron/unbound/host.ts, display-follow.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundHost, type UnboundIpcEvent, type UnboundWindowLike } from '../electron/unbound/host';
import { unboundSource } from '../electron/unbound/source';
import { UNBOUND_REQUESTS, type UnboundScene } from '../shared/unbound/scene';
import { lookOfPlacement, type ScreenFrame } from '../shared/unbound/screen-terms';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { DisplayFacts, Rect } from '../shared/unbound/world';
import { placeOf } from '../electron/stage/companion-place'; // no-pet-ok: file name / the port's existing name

const A: DisplayFacts = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 920 }, scaleFactor: 5 / 3, internal: true };
const B: DisplayFacts = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 }, scaleFactor: 1, internal: false };

class FakeWindow implements UnboundWindowLike {
  readonly frame = {}; visible = false; destroyed = false; boundsSet: Rect[] = [];
  private gone: (() => void)[] = [];
  readonly webContents = { id: 51, mainFrame: this.frame, send: () => {}, isDestroyed: () => this.destroyed };
  isDestroyed() { return this.destroyed; } isVisible() { return this.visible && !this.destroyed; }
  showInactive() { this.visible = true; } hide() { this.visible = false; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.visible = false; for (const callback of this.gone.splice(0)) callback(); }
  setIgnoreMouseEvents() {} setBounds(bounds: Rect) { this.boundsSet.push({ ...bounds }); }
  onGone(callback: () => void) { this.gone.push(callback); }
  event(): UnboundIpcEvent { return { sender: { id: this.webContents.id, mainFrame: this.frame }, senderFrame: this.frame }; }
}
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
const settings = { ...DEFAULT_SETTINGS, model: { path: 'C:\\models\\her.pmx', url: 'mmd-asset://t/her.pmx', name: 'her.pmx' } };

function world(options: { displays?: DisplayFacts[]; small?: Rect } = {}) {
  let displays = options.displays ?? [A, B];
  const handlers = new Map<string, (event: UnboundIpcEvent, ...args: unknown[]) => unknown>();
  const windows: FakeWindow[] = [];
  const smallSets: Rect[] = [], placed: Rect[] = [];
  const small = { visible: true, bounds: options.small ?? { x: 1100, y: 300, width: 400, height: 560 }, isDestroyed: () => false, isVisible() { return this.visible; }, isMinimized: () => false,
    getBounds() { return { ...this.bounds }; }, setBounds(b: Rect) { this.bounds = { ...b }; smallSets.push({ ...b }); }, hide() { this.visible = false; }, showInactive() { this.visible = true; } };
  const displayAt = (r: Rect) => displays.find(d => r.x + r.width / 2 >= d.bounds.x && r.x + r.width / 2 < d.bounds.x + d.bounds.width) ?? displays[0]!;
  const host = new UnboundHost({
    ipcMain: { handle: (channel, listener) => { handlers.set(channel, listener); }, removeHandler: channel => { handlers.delete(channel); } },
    // no-pet-ok: UnboundHostPorts names (her small window)
    pet: () => small as never, petWanted: () => true, developerMode: () => false, source: () => unboundSource(settings, null), reviewed: async () => false, // no-pet-ok: file name / the port's existing name
    display: id => displays.find(d => d.id === id) ?? displays[0]!, displays: () => displays, companionDisplayId: () => displayAt(small.bounds).id,
    measure: async () => null, openWindow: () => { const win = new FakeWindow(); windows.push(win); return { window: win, loaded: Promise.resolve() }; },
    restored: () => {}, publish: () => {}, companionPlaced: bounds => { placed.push({ ...bounds }); },
  });
  const call = async (channel: string, win: FakeWindow, value?: unknown) => handlers.get(channel)!(win.event(), value);
  const enter = async () => {
    host.enter(); await flush();
    const win = windows.at(-1)!;
    await call(UNBOUND_REQUESTS.ready, win, { ok: true, modelHeightM: 1.6 }); await flush();
    assert.equal(host.state, 'unbound');
    return win;
  };
  const scene = (win: FakeWindow) => handlers.get(UNBOUND_REQUESTS.getScene)!(win.event()) as UnboundScene;
  return { host, windows, small, smallSets, placed, enter, call, scene, setDisplays: (next: DisplayFacts[]) => { displays = next; } };
}
const lookOf = (s: UnboundScene) => lookOfPlacement(s.world as unknown as ScreenFrame, 1.6, s.world.placement)!;

test('she comes out on the display the small window is on, and goes back to it', async () => {
  const onB = world({ small: { x: 2200, y: 300, width: 400, height: 560 } });
  const win = await onB.enter();
  assert.deepEqual(onB.scene(win).world.window, B.workArea, 'the full-screen window covers display B');
  onB.host.exit(); await flush();
  assert.deepEqual(onB.small.bounds, { x: 2200, y: 300, width: 400, height: 560 });
  onB.host.quit();
  const onA = world({ small: { x: 1100, y: 300, width: 400, height: 560 } });
  assert.deepEqual(onA.scene(await onA.enter()).world.window, A.workArea);
  onA.host.quit();
});

test('the stick held against the right edge hands her and the window to the display beyond it; the same share of height, in from the left', async () => {
  const w = world();
  const win = await w.enter();
  const before = lookOf(w.scene(win));
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  const after = w.scene(win);
  assert.deepEqual(after.world.window, B.workArea);
  assert.equal(win.boundsSet.at(-1)?.x, B.workArea.x, 'the window was moved over display B');
  const look = lookOf(after);
  assert.ok(look.across < 0.2, `in from the left edge: ${look.across}`);
  assert.ok(Math.abs(look.size - before.size) < 0.02, `her size as a share of the usable height stays: ${before.size} -> ${look.size}`);
  w.host.quit();
});

test('while out the hidden small window goes with her, so leaving puts it on her display and her senses read that display', async () => {
  const w = world();
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  const carried = w.smallSets.at(-1)!;
  assert.ok(carried.x >= B.workArea.x && carried.x + carried.width <= B.workArea.x + B.workArea.width, JSON.stringify(carried));
  assert.deepEqual({ w: carried.width, h: carried.height }, { w: 400, h: 560 });
  w.host.exit(); await flush();
  assert.deepEqual(w.small.bounds, carried, 'back to the small window on display B');
  w.host.quit();
});

// DeepSeek review c591 item 6 (thanks): the carried small window was never written to companion-place.json, so the next start opened her on the old display. // no-pet-ok: file name / the port's existing name
test('the small window carried to another display is kept as her place for the next start; staying on one display keeps nothing new', async () => {
  const stay = world();
  await stay.enter(); stay.host.exit(); await flush();
  assert.deepEqual(stay.placed, [], 'in and out on the same display: nothing to keep');
  stay.host.quit();
  const w = world();
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  assert.deepEqual(w.placed.at(-1), w.smallSets.at(-1), 'kept where the small window now is');
  assert.equal(placeOf(w.placed.at(-1)!, [A, B].map(d => ({ id: d.id!, bounds: d.bounds, workArea: d.workArea })))?.displayId, B.id, 'on display B');
  w.setDisplays([A]); w.host.displayChanged(); await flush(); // B unplugged: back on A, and that is kept too
  assert.equal(placeOf(w.placed.at(-1)!, [{ id: A.id!, bounds: A.bounds, workArea: A.workArea }])?.displayId, A.id);
  w.host.exit(); await flush();
  assert.deepEqual(w.small.bounds, w.placed.at(-1), 'the next start opens where she came back');
  w.host.quit();
});

test('there is no display beyond the edge: nothing moves; and going back works', async () => {
  const w = world();
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, -1); await flush();
  assert.deepEqual(w.scene(win).world.window, A.workArea, 'nothing to the left of A');
  assert.equal(w.smallSets.length, 0);
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  assert.deepEqual(w.scene(win).world.window, B.workArea);
  const later = Date.now() + 2_000;
  const real = Date.now; Date.now = () => later;
  try { await w.call(UNBOUND_REQUESTS.edge, win, -1); await flush(); } finally { Date.now = real; }
  assert.deepEqual(w.scene(win).world.window, A.workArea, 'back to A');
  w.host.quit();
});

test('a push right after a hand-over is ignored (no bouncing between the displays)', async () => {
  const w = world();
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  await w.call(UNBOUND_REQUESTS.edge, win, -1); await flush();
  assert.deepEqual(w.scene(win).world.window, B.workArea);
  w.host.quit();
});

test('her display unplugged: the window and the small window come back to the primary display', async () => {
  const w = world();
  const win = await w.enter();
  await w.call(UNBOUND_REQUESTS.edge, win, 1); await flush();
  w.setDisplays([A]); w.host.displayChanged();
  assert.deepEqual(w.scene(win).world.window, A.workArea);
  assert.ok(w.small.bounds.x + w.small.bounds.width <= A.workArea.width);
  w.host.quit();
});

test('pushes from a window that is not the shown one, or with a bad value, do nothing', async () => {
  const w = world();
  const win = await w.enter();
  for (const bad of [0, 2, '1', null, undefined]) await w.call(UNBOUND_REQUESTS.edge, win, bad);
  assert.deepEqual(w.scene(win).world.window, A.workArea);
  w.host.quit();
});
