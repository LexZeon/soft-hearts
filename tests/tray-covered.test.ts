// Other windows over all of her (docs/claude/2026-12-22-tray-when-covered.md): with 始终置顶 off, the first press of 显示/隐藏桌宠 hid her
// instead of bringing her to the front. What the press then does is in tests/stage-gates.test.ts, over the wiring's own lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as preloadActivity from '../electron/safety/preload-activity';
import * as preloadSubscribe from '../electron/safety/preload-subscribe';
import { canBeSeen, type SmallWindowFacts } from '../electron/stage/see-her';
import { bringForward } from '../electron/stage/bring-forward';
import { tellPageHidden } from '../src/stage/page-hidden';

test('wholly under other windows she cannot be seen', () => {
  const facts: SmallWindowFacts = { visible: true, minimized: false, pageUp: true, opacity: 1, bounds: { x: 10, y: 10, width: 100, height: 100 } };
  const areas = [{ x: 0, y: 0, width: 800, height: 600 }];
  assert.equal(canBeSeen(facts, areas), true);
  assert.equal(canBeSeen({ ...facts, covered: true }, areas), false);
});

test('her page says at the start whether it is hidden, and at every change', () => {
  const said: boolean[] = [];
  let changed = () => {};
  const doc = { visibilityState: 'hidden', addEventListener: (_: 'visibilitychange', listener: () => void) => { changed = listener; } };
  tellPageHidden(doc, async hidden => { said.push(hidden); throw new Error('the host is not there'); });
  doc.visibilityState = 'visible'; changed();
  doc.visibilityState = 'hidden'; changed();
  assert.deepEqual(said, [true, false, true]);
});

/** Windows' order of windows, front first, as measured in the real app: in the background moveTop stops below the window the user is in. */
function desktop(order: string[], active: string) {
  const calls: string[] = [], put = (behind?: string) => { order.splice(order.indexOf('her'), 1); order.splice(order.indexOf(behind ?? '') + 1, 0, 'her'); };
  let onTop = false;
  return { order, calls, win: { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, isAlwaysOnTop: () => onTop,
    moveTop: () => { calls.push('moveTop'); put(active); },
    setAlwaysOnTop: (flag: boolean) => { onTop = flag; put(); }, setEnabled: (enabled: boolean) => { calls.push(enabled ? 'enabled' : 'disabled'); } } };
}

test('brought in front of the window the user is in, top-most no longer than that; a page that took itself for covered is woken', () => {
  const asleep = { onTop: false, asleep: true };
  const covered = desktop(['browser', 'editor', 'her'], 'browser');
  bringForward(covered.win, asleep, 'win32');
  assert.deepEqual(covered.order, ['her', 'browser', 'editor']);
  assert.equal(covered.win.isAlwaysOnTop(), false, '始终置顶 stays off');
  assert.deepEqual(covered.calls, ['disabled', 'enabled'], 'and she can be clicked');
  const awake = desktop(['her'], 'her');
  bringForward(awake.win, { onTop: false, asleep: false }, 'win32');
  assert.deepEqual(awake.calls, [], 'a page that is awake is left alone');
  for (const [state, platform] of [[{ onTop: true, asleep: false }, 'win32'], [asleep, 'darwin']] as const) {
    const as = desktop(['her'], 'her');
    bringForward(as.win, state, platform);
    assert.deepEqual(as.calls, ['moveTop'], platform + ': as before');
  }
});

test('actual preload: her page\'s word reaches the host as it is, and only as a yes or no', async () => {
  const source = await readFile(new URL('../electron/safety/preload.ts', import.meta.url), 'utf8');
  const sent: unknown[][] = [], box: { api?: { notePageHidden(hidden: unknown): unknown } } = {};
  const electron = { contextBridge: { exposeInMainWorld: (_: string, value: never) => { box.api = value; } }, ipcRenderer: { invoke: async (...args: unknown[]) => { sent.push(args); }, on() {}, removeListener() {} } };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { process: { platform: 'win32' }, exports: {}, require: (name: string) => (name === './preload-activity' ? preloadActivity : name === './preload-subscribe' ? preloadSubscribe : electron) });
  for (const word of [true, false, 'yes']) box.api!.notePageHidden(word);
  assert.deepEqual(sent, [['desk:notePageHidden', true], ['desk:notePageHidden', false], ['desk:notePageHidden', false]]);
});
