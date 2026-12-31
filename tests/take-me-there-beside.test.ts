// read-1226-two fullscreen-3: in full screen 「带我去」 had its button only in the control window, under what covers the screen. It now has a
// copy beside her, like the setting card: the same live offer, the same expiry, a tap the user makes. Fakes only: no Electron, no profile.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import type { ChatSettingCardView } from '../shared/brain/chat-settings';
import { TakeMeThere } from '../electron/initiative/take-me-there';
import { CARD_OPEN_MS, CARD_SIZE, CARD_SHADOW_ROOM, GO_CARD_SIZE, UnboundCardSurface, type CardWindowPort } from '../electron/unbound/card-surface';
import { placeBubbleClear } from '../shared/unbound/bubble-clear';
import { placeBubble, placeInputBox } from '../shared/unbound/typing';
import type { UnboundState } from '../shared/unbound/scene';
import { until } from './helpers/until';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const setting = (patch: Partial<ChatSettingCardView> = {}): ChatSettingCardView => ({ kind: 'chat-setting-card', version: 1, proposalId: 'p1', replyId: 'r1',
  settingId: 'sense_screen', label: '屏幕', current: '关着', proposed: '打开屏幕', reason: '', confirm: false, state: 'open',
  choices: [{ choiceId: 'c0', label: '打开屏幕', proposed: true, current: false }], ...patch });

/** The real host side of 「带我去」 and the real surface, joined the way the wiring joins them. */
function beside(initial: UnboundState = 'unbound') {
  const head: { spot: { x: number; y: number; r: number } | null } = { spot: { x: 400, y: 300, r: 60 } };
  const log: string[] = [], opened: string[] = [], sizes: { width: number; height: number }[] = [], s = { state: initial, now: 1_000, n: 0 };
  const shapes: Box[][] = [], told: (Box | null)[] = [], waits = new Map<number, { run: () => void; ms: number }>(), rects: Box[] = [], sent: string[] = [], nears: string[] = [];
  let timer = 0;
  /** The clock of the surface's own waits: everything due within `ms` runs. */
  const pass = (ms: number) => { for (const [id, wait] of [...waits]) if (wait.ms <= ms) { waits.delete(id); wait.run(); } };
  const view: CardWindowPort = {
    shape: list => shapes.push(list),
    show: (rect, card, near) => { rects.push(rect); nears.push(near); sizes.push({ width: rect.width, height: rect.height }); log.push(`show:${card.kind}`); },
    push: card => log.push(`push:${card.kind}`), hide: () => log.push('hide'), destroy: () => log.push('destroy'),
  };
  let ui!: UnboundCardSurface;
  const go = new TakeMeThere({ now: () => s.now, id: () => `o${++s.n}`, open: id => opened.push(id), send: (_owner, shown) => { sent.push(shown.state); void ui.offer(shown, Object.assign((request: unknown) => go.goMirrored(request), { lastsMs: go.timeLeft() })); } });
  ui = new UnboundCardSurface({
    state: () => s.state, window: () => ({ x: 0, y: 0, width: 1600, height: 900 }), askHead: async () => head.spot, view,
    choose: async () => ({ ok: true }), tellCard: card => told.push(card),
    timers: { set: (run, ms) => { waits.set(++timer, { run, ms }); return timer; }, clear: handle => { waits.delete(handle as number); } },
  });
  const ask = async () => { const made = go.offer(go.beginTurn('带我去换声音的地方'), 7, false); await soon(); return made; };
  return { head, ui, go, s, log, opened, sizes, ask, shapes, told, pass, rects, sent, nears, waits };
}
type Box = { x: number; y: number; width: number; height: number };
const soon = () => new Promise(resolve => setImmediate(resolve));

test('asked in full screen, the button is beside her, and nothing opens until it is tapped', async () => {
  const { ui, log, opened, sizes, ask } = beside();
  const made = await ask();
  assert.ok(made, 'the message is one that asks for a page');
  assert.deepEqual(log, ['show:take-me-there']);
  assert.deepEqual(sizes[0], GO_CARD_SIZE);
  assert.ok(GO_CARD_SIZE.height < CARD_SIZE.height, 'one button: it does not take a whole card of her screen');
  assert.equal(ui.shownProposal, made.offerId);
  assert.deepEqual(opened, [], 'never goes by itself');
});

test('a tap goes through TakeMeThere.go, to the destination the host offered; then the copy goes', async () => {
  const { ui, log, opened, ask } = beside();
  const made = (await ask())!;
  assert.equal(await ui.choose({ proposalId: 'other', choiceId: 'go' }), null);
  assert.deepEqual(opened, []);
  assert.equal(await ui.choose({ proposalId: made.offerId, choiceId: 'go', destination: 'bailian-key' }), true);
  assert.deepEqual(opened, [made.destination], 'the page cannot name another destination');
  assert.equal(log.at(-1), 'hide');
  assert.equal(await ui.choose({ proposalId: made.offerId, choiceId: 'go' }), null);
  assert.equal(opened.length, 1);
});

test('the same expiry as in the small window: a late tap opens nothing and the copy goes; a moved clock changes nothing', async () => {
  const late = beside();
  const made = (await late.ask())!;
  late.s.now += 5 * 60_000 + 1;
  assert.equal(await late.ui.choose({ proposalId: made.offerId, choiceId: 'go' }), false);
  await soon();
  assert.deepEqual(late.opened, []);
  assert.equal(late.log.at(-1), 'hide');
  assert.equal(late.ui.shownProposal, null);
  const moved = beside();
  const kept = (await moved.ask())!;
  moved.s.now += 24 * 3_600_000; moved.go.clockMoved(24 * 3_600_000);
  assert.equal(await moved.ui.choose({ proposalId: kept.offerId, choiceId: 'go' }), true);
});

test('a new message takes the old button away; going back to the small window does too; at home there is none', async () => {
  const next = beside();
  await next.ask();
  next.go.beginTurn('今天好累'); await soon();
  assert.equal(next.log.at(-1), 'hide');
  assert.equal(next.ui.shownProposal, null);
  const back = beside();
  await back.ask();
  back.s.state = 'normal'; back.ui.modeChanged('normal');
  assert.equal(back.log.at(-1), 'destroy');
  const home = beside('normal');
  await home.ask();
  assert.deepEqual(home.log, []);
});

test('a button taken away while her head was still being asked for never appears', async () => {
  const { go, log } = beside();
  go.offer(go.beginTurn('带我去换声音的地方'), 7, false);
  go.invalidate(); await soon();
  assert.ok(!log.includes('show:take-me-there'), log.join(','));
});

test('one card beside her: a live setting card is not pushed off by a button; a setting card does take a button\'s place', async () => {
  const held = beside();
  await held.ui.offer(setting());
  await held.ask();
  assert.deepEqual(held.log, ['show:chat-setting-card']);
  assert.equal(held.ui.shownProposal, 'p1');
  await held.ui.offer(setting({ state: 'applied', message: 'ok' }));
  await held.ask();
  assert.equal(held.log.at(-1), 'show:take-me-there', 'a card that is over gives up the place');
  const over = beside();
  const made = (await over.ask())!;
  await over.ui.offer(setting());
  assert.equal(over.ui.shownProposal, 'p1');
  assert.equal(await over.ui.choose({ proposalId: made.offerId, choiceId: 'go' }), null);
  over.go.invalidate(); await soon();
  assert.equal(over.ui.shownProposal, 'p1', 'the old button going away does not take the setting card with it');
});

test('a button nobody taps leaves her side after five minutes; the one in the chat is left as it is', async () => {
  const { ui, log, pass, sent, opened, ask, told } = beside();
  const made = (await ask())!;
  ui.drawn({ rects: [{ x: 8, y: 8, width: 200, height: 36 }] });
  pass(5 * 60_000 - 1);
  assert.equal(ui.shownProposal, made.offerId);
  pass(5 * 60_000);
  assert.equal(ui.shownProposal, null);
  assert.equal(log.at(-1), 'hide');
  assert.equal(told.at(-1), null, 'and her bubble has its place back');
  assert.deepEqual(sent, ['open'], 'nothing is said to the chat');
  assert.equal(await ui.choose({ proposalId: made.offerId, choiceId: 'go' }), null);
  assert.deepEqual(opened, []);
});

test('the five minutes belong to the button: a setting card that took its place is not taken away by them', async () => {
  const { ui, pass, ask, waits } = beside();
  await ask();
  await ui.offer(setting());
  assert.deepEqual([...waits.values()].map(wait => wait.ms), [CARD_OPEN_MS], 'the button’s own wait went with it');
  pass(CARD_OPEN_MS - 1);
  assert.equal(ui.shownProposal, 'p1');
  pass(CARD_OPEN_MS); // T-1991: an open setting card has five minutes of its own beside her
  assert.equal(ui.shownProposal, null);
});

test('the window is cut to what the page drew, so the rest passes clicks through, and her page is told where the button is', async () => {
  const { ui, shapes, told, rects, ask, go } = beside();
  ui.drawn({ rects: [{ x: 8, y: 8, width: 100, height: 30 }] });
  assert.equal(shapes.length, 0, 'nothing is up yet');
  await ask();
  ui.drawn({ rects: [{ x: 8, y: 8, width: 200, height: 36 }, { x: 'no', y: 0, width: 1, height: 1 }, { x: 900, y: 900, width: 50, height: 50 }] });
  const room = CARD_SHADOW_ROOM;
  assert.deepEqual(shapes.at(-1), [{ x: 8 - room, y: 8 - room, width: 200 + 2 * room, height: 36 + 2 * room }]);
  assert.ok(shapes.at(-1)![0]!.height < GO_CARD_SIZE.height - 20, 'the empty part under the button is not the window any more');
  assert.deepEqual(told.at(-1), { x: rects[0]!.x + 8, y: rects[0]!.y + 8, width: 200, height: 36 });
  ui.drawn({ rects: [] });
  assert.deepEqual(shapes.at(-1), [{ x: 0, y: 0, width: 1, height: 1 }], 'an empty list would give the whole window back');
  assert.equal(told.at(-1), null);
  ui.drawn({ rects: [{ x: -50, y: 8, width: 9000, height: 36 }] });
  assert.ok(shapes.at(-1)![0]!.x === 0 && shapes.at(-1)![0]!.width === GO_CARD_SIZE.width, 'never outside the window');
  go.invalidate(); await soon();
  assert.equal(told.at(-1), null);
});

test('the box you type to her in opens clear of the button: they are placed by the same head', async () => {
  const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const area = { x: 0, y: 0, width: 1536, height: 912 };
  // Beside her to the right, to the left, below her chin, at the top and the bottom of the screen, and with no head said.
  for (const head of [{ x: 400, y: 300, r: 60 }, { x: 1200, y: 380, r: 94 }, { x: 700, y: 40, r: 60 }, { x: 1200, y: 890, r: 90 }, null]) {
    const h = beside(); h.head.spot = head;
    await h.ask();
    const win = h.rects[0]!, button = { x: win.x + CARD_SHADOW_ROOM, y: win.y + CARD_SHADOW_ROOM, width: win.width - 2 * CARD_SHADOW_ROOM, height: 36 };
    assert.ok(!meets(button, placeInputBox(head, area)), JSON.stringify({ head, win }));
    assert.ok(win.y >= 0 && win.y + win.height <= area.height, JSON.stringify({ head, win }));
  }
});

test('her bubble keeps out from under the button beside her, and from under the help card at the same time', () => {
  const head = { x: 700, y: 120, r: 60 }, size = { width: 340, height: 140 }, win = { width: 1920, height: 1080 };
  const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const { side: _side, ...was } = placeBubble(head, size, win);
  const button = { x: was.x, y: was.y + 20, width: 340, height: 36 }, help = { x: 1524, y: 24, width: 372, height: 700 };
  for (const [first, second] of [[null, button], [help, button]] as const) {
    const spot = placeBubbleClear(head, size, win, first, second);
    assert.ok(!meets({ ...spot, ...size }, button) && !(first && meets({ ...spot, ...size }, first)), JSON.stringify(spot));
  }
  // A long reply goes under the button on the same side of her head, not over her.
  const long = { width: 340, height: 420 }, at = { x: 1190, y: 378, r: 94 }, left = { x: 755, y: 344, width: 324, height: 34 };
  const under = placeBubbleClear(at, long, { width: 1536, height: 912 }, null, left);
  assert.deepEqual([under.x, under.y], [at.x - at.r - 10 - long.width, left.y + left.height + 10]);
  // No spot clear of both: the help card is the one kept clear of.
  const narrow = { width: 540, height: 912 }, wide = { x: 24, y: 24, width: 324, height: 864 }, low = { x: 360, y: 300, width: 172, height: 500 };
  const spot = placeBubbleClear({ x: 280, y: 420, r: 105 }, size, narrow, wide, low);
  assert.ok(!meets({ x: spot.x, y: spot.y, ...(spot.room ?? size) }, wide));
  assert.match(readFileSync(path.join(ROOT, 'src/unbound/bubbles.ts'), 'utf8'), /this\.keepClear\(command\.rect \?\? null, command\.beside, command\.box, command\.leaving\)/u);
  assert.match(readFileSync(path.join(ROOT, 'electron/unbound/card-wiring.ts'), 'utf8'), /tellCard: \(card, leaving\) => wiring\.host\(\)\?\.cardAt\(card, true, undefined, leaving\)/u);
});

test('the button is as wide as its words and stands at the end of its window next to her, on either side', async () => {
  for (const [head, near] of [[{ x: 400, y: 300, r: 60 }, 'start'], [{ x: 1400, y: 380, r: 94 }, 'end'], [null, 'end']] as const) {
    const h = beside(); h.head.spot = head;
    await h.ask();
    assert.deepEqual(h.nears, [near], JSON.stringify(head));
  }
  const html = readFileSync(path.join(ROOT, 'src/unbound/card.html'), 'utf8');
  assert.match(html, /#cards \.take-me-there \{ margin: 0; display: flex; \}/u, 'a row: its button is not stretched');
  assert.match(html, /#cards\[data-near="end"\] \.take-me-there \{ justify-content: flex-end; \}/u);
  assert.match(html, /#cards button \{ font-family: inherit; \}/u, 'its letters are the page\'s, as in the typing box');
});

test('the card window is cut only as told, is whole again for the next card, and takes what was drawn from its own page alone', async () => {
  const text = await bundle("export { UnboundCardWindow } from './electron/unbound/card-window'; export { shapes, handlers } from 'electron';", {
    electron: `export const shapes = [], handlers = {};
      export class BrowserWindow { constructor() { this.webContents = { id: 3, mainFrame: 'top', isDestroyed: () => false, setWindowOpenHandler() {}, on() {}, send() {} }; }
        on() {} isDestroyed() { return false; } isVisible() { return true; } setBounds() {} setAlwaysOnTop() {} showInactive() {} hide() {} destroy() {} setShape(r) { shapes.push(r); } async loadFile() {} }
      export const ipcMain = { handle: (name, run) => { handlers[name] = run; }, removeHandler: name => { delete handlers[name]; } };`,
    '../stage': 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({});',
  });
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', 'process', text)(module, module.exports, createRequire(import.meta.url), { platform: 'win32' });
  const { UnboundCardWindow, shapes, handlers } = module.exports, got: unknown[] = [];
  const window = new UnboundCardWindow({ page: { electronDir: 'e', distDir: 'd' }, choose: async () => null, drawn: (report: unknown) => got.push(report) });
  window.show({ x: 0, y: 0, width: 340, height: 84 }, setting(), 'end');
  window.shape([{ x: 1, y: 2, width: 3, height: 4 }]);
  window.show({ x: 0, y: 0, width: 340, height: 250 }, setting());
  assert.deepEqual(shapes, [[], [{ x: 1, y: 2, width: 3, height: 4 }], []]);
  const drawn = handlers['unbound:card-drawn'];
  assert.throws(() => drawn({ sender: { id: 9, mainFrame: 'top' }, senderFrame: 'top' }, { rects: [] }));
  assert.throws(() => drawn({ sender: { id: 3, mainFrame: 'top' }, senderFrame: 'inner' }, { rects: [] }));
  assert.deepEqual(got, []);
  drawn({ sender: { id: 3, mainFrame: 'top' }, senderFrame: 'top' }, { rects: [] });
  assert.equal(got.length, 1);
  window.dispose();
  assert.deepEqual(Object.keys(handlers), []);
});

async function bundle(contents: string, stands: Record<string, string>) {
  const out = await build({ stdin: { contents, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    loader: { '.css': 'empty' }, plugins: [{ name: 'stands', setup: b => {
      b.onResolve({ filter: /.*/ }, args => (args.path in stands || args.path.endsWith('?url') ? { path: args.path, namespace: 'stand' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'stand' }, args => ({ contents: stands[args.path] ?? 'export default "";', loader: 'js' }));
    } }] });
  return out.outputFiles[0]!.text;
}

test('the help card stays in front: the card beside her coming up is followed by the help card coming up again', async () => {
  const text = await bundle("export { UnboundCardWindow } from './electron/unbound/card-window'; export { keepInFrontOfHer } from './electron/unbound/in-front'; export { order } from 'electron';", {
    electron: `export const order = [];
      export class BrowserWindow { constructor() { this.webContents = { id: 3, isDestroyed: () => false, setWindowOpenHandler() {}, on() {}, send: () => order.push('sent') }; }
        on() {} isDestroyed() { return false; } isVisible() { return true; } setBounds() {} setAlwaysOnTop() {} showInactive() { order.push('card up'); } hide() {} destroy() {} async loadFile() {} }
      export const ipcMain = { handle() {}, removeHandler() {} };`,
    '../stage': 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({});',
  });
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', text)(module, module.exports, createRequire(import.meta.url));
  const { UnboundCardWindow, keepInFrontOfHer, order } = module.exports;
  keepInFrontOfHer(() => order.push('help card up'));
  new UnboundCardWindow({ page: { electronDir: 'e', distDir: 'd' }, choose: async () => null }).show({ x: 0, y: 0, width: 340, height: 84 }, setting());
  await until(() => order.includes('sent'), 'the card is up');
  assert.deepEqual(order.slice(0, 2), ['card up', 'help card up']);
});

test('the help card stays in front of the box you type to her in as well: it comes up again after the box does', async () => {
  const text = await bundle("export { InputBoxWindow } from './electron/unbound/input-window'; export { keepInFrontOfHer } from './electron/unbound/in-front'; export { order } from 'electron';", {
    electron: `export const order = [];
      export class BrowserWindow { constructor() { this.webContents = { id: 4, isDestroyed: () => false, setWindowOpenHandler() {}, on() {}, focus() {}, send: () => order.push('sent') }; }
        on() {} isDestroyed() { return false; } isVisible() { return true; } setBounds() {} setAlwaysOnTop() {} show() { order.push('box up'); } focus() {} hide() {} destroy() {} async loadFile() {} }
      export const ipcMain = { handle() {}, removeHandler() {} }; export const screen = {};`,
    '../stage': 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({}); export const CAPABILITY_LABELS = {};',
  });
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', text)(module, module.exports, createRequire(import.meta.url));
  const { InputBoxWindow, keepInFrontOfHer, order } = module.exports;
  keepInFrontOfHer(() => order.push('help card up'));
  new InputBoxWindow({ page: { electronDir: 'e', distDir: 'd' }, submit: () => ({ ok: true }), cancel() {}, state: () => 'unbound',
    call: { subscribe: () => () => {}, isOn: () => false, request: async () => ({ ok: false }) } }).open({ x: 0, y: 0, width: 320, height: 78 });
  await until(() => order.includes('sent'), 'the box is up');
  assert.deepEqual(order.slice(0, 2), ['box up', 'help card up']);
});

/** A page's elements, as much as the two card renderers use. */
class El {
  children: El[] = []; parent: El | null = null; textContent = ''; className = ''; type = ''; disabled = false; onclick: (() => unknown) | null = null; dataset: Record<string, string> = {};
  setAttribute() {}
  /** A box of its own for each drawn thing. */
  getBoundingClientRect() { return { x: 8, y: 8, width: 200, height: 36 }; }
  querySelectorAll(): El[] { const all = (node: El): El[] => [node, ...node.children.flatMap(all)]; return this.children.flatMap(all).filter(node => /(^| )(chat-setting-card|take-me-there__button)( |$)/u.test(node.className)); }
  append(...nodes: El[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  prepend(node: El) { node.parent = this; this.children.unshift(node); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(item => item !== this); this.parent = null; }
  replaceWith(node: El) { const at = this.parent!.children.indexOf(this); node.parent = this.parent; this.parent!.children[at] = node; this.parent = null; }
  buttons(): El[] { return [...(this.type === 'button' ? [this] : []), ...this.children.flatMap(child => child.buttons())]; }
}

test('the page beside her draws the button in the interface language, and the tap is only the offer it was shown', async () => {
  const text = await bundle("import './src/unbound/card';", {});
  const container = new El(), taps: unknown[] = [], drawn: { rects: unknown[] }[] = [];
  let present!: (card: unknown, language: string, near?: string) => void;
  const fakeWindow = { unboundCard: { choose: async (request: unknown) => { taps.push(request); return true; }, onCard: (run: typeof present) => { present = run; }, drawn: async (report: { rects: unknown[] }) => { drawn.push(report); } } };
  class Watcher { observe() {} }
  const fakeDocument = { documentElement: { lang: '', dataset: {}, style: { setProperty() {} } }, getElementById: () => container, createElement: () => new El(), querySelector: () => null, addEventListener() {} };
  new Function('window', 'document', 'module', 'exports', 'require', 'ResizeObserver', 'MutationObserver', text)(fakeWindow, fakeDocument, { exports: {} }, {}, createRequire(import.meta.url), Watcher, Watcher);
  const offer = { kind: 'take-me-there', version: 1, offerId: 'o1', destination: 'voice-scheme', state: 'open' };
  present(offer, 'zh-CN', 'end');
  assert.equal(container.buttons().length, 1); assert.equal(container.dataset.near, 'end');
  assert.match(container.buttons()[0]!.textContent, /^带我去：/u);
  assert.deepEqual(drawn.at(-1), { rects: [{ x: 8, y: 8, width: 200, height: 36 }] }, 'the host is told what is on the window');
  container.buttons()[0]!.onclick!();
  await soon();
  assert.deepEqual(taps, [{ proposalId: 'o1', choiceId: 'go' }]);
  present(setting(), 'en');
  assert.ok(!container.buttons().some(button => /带我去|Take me/u.test(button.textContent)), 'the setting card takes its place');
  present({ ...offer, offerId: 'o2' }, 'en');
  assert.equal(container.buttons().length, 1, 'and the other way round');
  assert.match(container.buttons()[0]!.textContent, /^[\x20-\x7e]+$/u);
  present({ ...offer, offerId: 'o2', state: 'gone' }, 'en');
  assert.equal(container.buttons().length, 0);
  assert.match(readFileSync(path.join(ROOT, 'src/unbound/card.html'), 'utf8'), /take-me-there\.css/u);
});

test('the wiring gives every 「带我去」 view to the card beside her and connects its tap to the same TakeMeThere', () => {
  const wiring = readFileSync(path.join(ROOT, 'electron/wiring/initiative-together-wiring.ts'), 'utf8');
  assert.match(wiring, /'desk:take-me-there', view\); offerUnboundCard\(view, Object\.assign\(\(request: unknown\) => takeMeThere\.goMirrored\(request\), \{ lastsMs: takeMeThere\.timeLeft\(\) \}\)\); \}/u);
});
