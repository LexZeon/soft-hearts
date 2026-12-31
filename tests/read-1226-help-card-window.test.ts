/**
 * docs/claude/2026-12-26-read-1-safety.md: the help card's own window as the app wires it (electron/wiring/help-card-wiring.ts), with Electron and
 * the full-screen host stood in for. In full screen the card has a window on top; that window drawn, and only while it is on the screen, is what
 * makes the card seen; its requests are answered for its own page only. The real window has not been looked at here.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import type { SafetyCardView } from '../shared/safety';
import { until } from './helpers/until';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STANDS: Record<string, string> = {
  electron: `export const world = { made: [], handlers: new Map(), next: 10, top: [], cards: [], head: { x: 2000, y: 300, r: 80 } };
    export class BrowserWindow { constructor(options) { this.options = options; this.shown = false; this.gone = false; this.sent = []; this.on_ = {}; const frame = {};
      this.webContents = { id: world.next++, mainFrame: frame, isDestroyed: () => this.gone, setWindowOpenHandler() {}, on: (name, run) => { this.on_[name] = run; }, send: (...args) => { this.sent.push(args); } }; world.made.push(this); }
      on() {} isDestroyed() { return this.gone; } destroy() { this.gone = true; } isVisible() { return this.shown; } isMinimized() { return false; } isFocused() { return false; }
      setBounds(rect) { this.bounds = rect; } setAlwaysOnTop(on, level) { this.top = [on, level]; world.top.push(this); } showInactive() { this.shown = true; } async loadFile(file) { this.file = file; } }
    export const ipcMain = { handle: (channel, run) => { world.handlers.set(channel, run); } };
    export const screen = { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) };`,
  './unbound-wiring': `import { world } from 'electron'; export let unbound = null; export const listeners = []; export const unboundStage = () => unbound && { helpCard: card => world.cards.push(card && { ...card, x: card.x - 1920 }) }; export const onUnboundModeChanged = run => { listeners.push(run); return () => {}; };
    export const go = state => { unbound = state === 'normal' ? null : { state, windowRect: () => ({ x: 1920, y: 0, width: 2560, height: 1440 }), askHead: async () => world.head }; for (const run of listeners) run(state); };`,
  '../stage': 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({});',
};
async function app() {
  const out = await build({ stdin: { contents: "export { wireHelpCardWindow } from './electron/wiring/help-card-wiring'; export { world } from 'electron'; export { herWindowCameUp } from './electron/unbound/in-front'; export { go } from './electron/wiring/unbound-wiring'; export { createSafety } from './electron/safety/wiring';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [{ name: 'stands', setup: b => {
      b.onResolve({ filter: /^electron$|unbound-wiring$|^\.\.\/stage$/ }, args => ({ path: args.path.endsWith('unbound-wiring') ? './unbound-wiring' : args.path, namespace: 'stand' }));
      b.onLoad({ filter: /.*/, namespace: 'stand' }, args => ({ contents: STANDS[args.path]!, loader: 'js' }));
    } }] });
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', out.outputFiles[0]!.text)(module, module.exports, createRequire(import.meta.url));
  const { wireHelpCardWindow, world, go, createSafety, herWindowCameUp } = module.exports;
  const ordinary = (id: number, onTop: boolean) => ({ visible: true, focused: false, isAlwaysOnTop: () => onTop, webContents: { id }, isDestroyed: () => false, isVisible(this: any) { return this.visible; }, isMinimized: () => false, isFocused(this: any) { return this.focused; } });
  const controls = ordinary(1, false), companion = ordinary(2, true);
  const safety = createSafety({ region: () => 'US', broadcast: (view: SafetyCardView) => card.show(view), onScreen: (id: number) => card.onScreen(id), drawnWithinMs: 500 });
  const card = wireHelpCardWindow({ needs: { controls, pet: companion, page: { electronDir: 'e', distDir: 'd' } }, // no-pet-ok: the companion window's name in the wiring
    answer: (value: unknown) => safety.answer(value), drawn: (windowId: number, id: string) => safety.cardDrawn(windowId, id), view: () => safety.view() });
  const ask = (win: any, channel: string, value: unknown, frame = win.webContents.mainFrame) => world.handlers.get(channel)({ sender: win.webContents, senderFrame: frame }, value);
  return { world, go, safety, controls, companion, ask, herWindowCameUp };
}
/** Her page answers where her head is, then the window's page loads: a few turns, no time. Used only before saying that nothing more came. */
const soon = () => new Promise(resolve => setTimeout(resolve, 20));

test('with an ordinary window on the screen there is no other window', async () => {
  const { world, safety } = await app();
  safety.chat.read('a', '我不想活了'); await soon();
  assert.equal(world.made.length, 0);
  safety.cardDrawn(2, 'card-1');
  assert.ok(safety.chat.turn('b', '嗯', false));
});

test('she is in the tray and only the control window is left, behind something else: that is not seen', async () => {
  const { world, safety, controls, companion } = await app();
  companion.visible = false;
  safety.chat.read('a', '我不想活了'); await until(() => world.made[0]?.shown, 'its window comes');
  safety.cardDrawn(1, 'card-1');
  assert.equal(safety.chat.turn('b', '嗯', false), '', 'another window is in front of the control window');
  controls.focused = true;
  assert.ok(safety.chat.turn('c', '嗯', false), 'the user is in it now');
});

test('in full screen: a window on top on her screen, away from her; drawn there it is seen, behind the film it is not', async () => {
  const { world, go, safety, controls, companion, ask } = await app();
  companion.visible = false; go('unbound');
  safety.chat.read('a', '我不想活了'); await until(() => world.made[0]?.sent.length);
  const [win] = world.made;
  assert.equal(world.made.length, 1);
  assert.deepEqual([win.shown, win.top, win.options.focusable, win.sent[0][0], win.sent[0][1].id], [true, [true, 'screen-saver'], false, 'help-card:show', 'card-1']);
  assert.ok(win.bounds.x >= 1920 && win.bounds.x < 2100, 'her screen, the corner she is not in');
  assert.deepEqual(world.cards.at(-1), { ...win.bounds, x: win.bounds.x - 1920 }, 'her page is told where it stands, in its own pixels');
  safety.cardDrawn(1, 'card-1');
  assert.equal(controls.visible, true);
  assert.equal(safety.chat.turn('b', '嗯', false), '', 'the control window is behind what the user watches');
  assert.throws(() => ask(win, 'help-card:drawn', { id: 'card-1', height: 400 }, {}), /未授权/u);
  assert.throws(() => ask({ webContents: { id: 1, mainFrame: controls } }, 'help-card:answer', { id: 'card-1', answer: 'safe' }), /未授权/u);
  ask(win, 'help-card:drawn', { id: 'card-1', height: 500 });
  assert.equal(win.bounds.height, 500);
  assert.ok(safety.chat.turn('c', '嗯', false).includes('求助信息卡'));
  ask(win, 'help-card:answer', { id: 'card-1', answer: 'close' }); await until(() => win.gone, 'answered: its window goes');
  assert.equal(world.cards.at(-1), null);
});

test('she goes out while the card is up: it gets its window then; a dead page is put up again once', async () => {
  const { world, go, safety, companion } = await app();
  safety.chat.read('a', '我不想活了'); await soon();
  assert.equal(world.made.length, 0);
  companion.visible = false; go('unbound'); await until(() => world.made[0]?.shown, 'its window comes');
  world.made[0].on_['render-process-gone']({}, { reason: 'crashed' }); await until(() => world.made[1]?.shown, 'the second one comes');
  assert.equal(world.made[0].gone, true);
  world.made[1].on_['render-process-gone']({}, { reason: 'crashed' }); assert.equal(world.made[1].gone, true); await soon(); // pause-ok: no third one
  assert.equal(world.made.length, 2);
});

test('one of her windows comes up over the card: the card comes up after it, and stands away from where her head is now', async () => {
  const { world, go, safety, companion, ask, herWindowCameUp } = await app();
  safety.chat.read('a', '我不想活了'); await soon();
  // As in the app: going out, the card is put up before her own window is.
  companion.visible = false; world.head = null; go('entering'); await until(() => world.made[0]?.sent.length, 'its window comes');
  const [win] = world.made;
  assert.ok(win.bounds.x > 1920 + 1280, 'nobody can say yet where her head is: the right corner');
  ask(win, 'help-card:drawn', { id: 'card-1', height: 500 });
  world.top.push('her window'); herWindowCameUp();
  assert.equal(world.top.at(-1), win, 'the card is in front of her');
  world.head = { x: 2000, y: 300, r: 80 }; go('unbound'); await until(() => win.bounds.x < 1920 + 1280, 'the corner she is not in');
  assert.deepEqual([world.made.length, win.bounds.height, win.sent.length], [1, 500, 1], 'the same window, as tall as it was, not drawn again');
  ask(win, 'help-card:answer', { id: 'card-1', answer: 'close' }); await until(() => win.gone, 'answered: its window goes');
  const before = world.top.length; herWindowCameUp();
  assert.equal(world.top.length, before, 'no card, nothing to bring up');
});

test('her full-screen windows say so each time they come up', async () => {
  const [host, window] = await Promise.all(['electron-host.ts', 'window.ts'].map(name => readFile(path.join(ROOT, 'electron', 'unbound', name), 'utf8')));
  assert.match(host!, /showInactive: \(\) => \{[^\n]*win\.showInactive\(\); herWindowCameUp\(\); \}/u);
  assert.match(window!, /raisePet\(win\);[^\n]*\n\s*herWindowCameUp\(\);/u); // no-pet-ok: the stage part's existing function name
});

test('just out, her page too busy to say where her head is: asked again, and the card moves off her', async () => {
  const { world, go, safety, companion } = await app();
  companion.visible = false; world.head = null; go('unbound'); // in the app: her first frames take longer than the card waits
  safety.chat.read('a', '我不想活了'); await until(() => world.made[0]?.sent.length, 'its window comes');
  const [win] = world.made;
  assert.ok(win.bounds.x > 1920 + 1280, 'the case: nothing is known, the right corner');
  world.head = { x: 2000, y: 300, r: 80 }; // she stands on the right, and nothing else happens
  await until(() => win.bounds.x < 1920 + 1280, 'the corner she is not in');
  assert.deepEqual(world.cards.at(-1), { ...win.bounds, x: win.bounds.x - 1920 }, 'and her page is told the new place');
});
