// Her windows go on being drawn under a see-through window (electron/stage/keep-drawing.ts, docs/claude/2026-12-23-late-showing.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeepDrawing, drawnRegardless, type DrawnWindow } from '../electron/stage/keep-drawing';

function fakeWindow(shown = false) {
  const on = new Map<string, Array<() => void>>(), page = new Map<string, Array<() => void>>();
  const add = (map: typeof on) => (name: string, listener: () => void) => { map.set(name, [...(map.get(name) ?? []), listener]); };
  const state = { shown, minimized: false, gone: false, set: [] as boolean[] };
  const win: DrawnWindow = { isDestroyed: () => state.gone, isVisible: () => state.shown, isMinimized: () => state.minimized, on: add(on),
    webContents: { setBackgroundThrottling: allowed => { if (state.gone) throw new Error('Object has been destroyed'); state.set.push(allowed); }, on: add(page) } };
  const fire = (name: string) => { for (const listener of on.get(name) ?? []) listener(); };
  return { win, state, throttled: () => state.set.at(-1) ?? true,
    show() { state.shown = true; fire('show'); }, hide() { state.shown = false; fire('hide'); },
    minimize() { state.minimized = true; fire('minimize'); }, restore() { state.minimized = false; fire('restore'); },
    topped() { fire('always-on-top-changed'); },
    close() { state.gone = true; fire('closed'); }, loaded() { for (const listener of page.get('did-finish-load') ?? []) listener(); } };
}
function fakePower() {
  const on = new Map<string, () => void>();
  return { port: { on: (name: string, listener: () => void) => { on.set(name, listener); } }, fire: (name: string) => on.get(name)?.() };
}

test('shown and meant to stay on top: drawn whatever lies above her; every other state is Chromium\'s to decide', () => {
  const seen = { onTop: true, visible: true, minimized: false, locked: false, asleep: false };
  assert.equal(drawnRegardless(seen), true);
  for (const change of [{ onTop: false }, { visible: false }, { minimized: true }, { locked: true }, { asleep: true }]) assert.equal(drawnRegardless({ ...seen, ...change }), false, JSON.stringify(change));
});

test('her window and her bubble follow being shown, hidden, minimized and restored', () => {
  const keep = createKeepDrawing({ platform: 'win32' }), her = fakeWindow(true), bubble = fakeWindow();
  keep.add(her.win, () => true); keep.add(bubble.win, () => true);
  assert.equal(her.throttled(), false, 'already shown when it is added');
  assert.equal(bubble.throttled(), true, 'not shown yet');
  bubble.show(); assert.equal(bubble.throttled(), false);
  bubble.hide(); assert.equal(bubble.throttled(), true, 'a bubble put away draws nothing');
  her.minimize(); assert.equal(her.throttled(), true);
  her.restore(); assert.equal(her.throttled(), false);
  her.hide(); assert.equal(her.throttled(), true);
});

test('"保持置顶" off: Chromium decides again at once, so a page under ordinary windows can say it is covered', () => {
  let onTop = true;
  const keep = createKeepDrawing({ platform: 'win32' }), her = fakeWindow(true);
  keep.add(her.win, () => onTop); assert.equal(her.throttled(), false);
  onTop = false; keep.refresh(); assert.equal(her.throttled(), true);
  onTop = true; keep.refresh(); assert.equal(her.throttled(), false);
});

test('"保持置顶" said to her: only her window hears it, and both follow without a settings sync', () => {
  let onTop = true;
  const keep = createKeepDrawing({ platform: 'win32' }), her = fakeWindow(true), bubble = fakeWindow(true);
  keep.add(her.win, () => onTop); keep.add(bubble.win, () => onTop);
  onTop = false; her.topped(); assert.deepEqual([her.throttled(), bubble.throttled()], [true, true]);
  onTop = true; her.topped(); assert.deepEqual([her.throttled(), bubble.throttled()], [false, false]);
});

test('the screen locked or the computer asleep: nothing is drawn for nobody; back, it is', () => {
  const power = fakePower(), keep = createKeepDrawing({ platform: 'win32', power: power.port }), her = fakeWindow(true);
  keep.add(her.win, () => true);
  power.fire('lock-screen'); assert.equal(her.throttled(), true);
  power.fire('suspend'); power.fire('resume'); assert.equal(her.throttled(), true, 'awake, still locked');
  power.fire('unlock-screen'); assert.equal(her.throttled(), false);
});

test('a page that comes back is told again; a sync that changes nothing says nothing; a closed window is left alone', () => {
  const keep = createKeepDrawing({ platform: 'win32' }), her = fakeWindow(true);
  keep.add(her.win, () => true); keep.refresh(); keep.refresh();
  assert.deepEqual(her.state.set, [false]);
  her.loaded(); assert.deepEqual(her.state.set, [false, false]);
  her.close(); keep.refresh();
  assert.deepEqual(her.state.set, [false, false]);
});

test('Windows only: elsewhere nothing is touched', () => {
  const her = fakeWindow(true);
  createKeepDrawing({ platform: 'darwin' }).add(her.win, () => true);
  assert.deepEqual(her.state.set, []);
});
