// T-1991 (docs/claude/2026-12-27-card-room.md): what already stands moves once when something ahead of it opens on it, and stays there.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { placeBubbleClear } from '../shared/unbound/bubble-clear';
import { CardRoom, drawnPart, rectsMeet } from '../shared/unbound/card-room';
import { UnboundCardSurface, type CardWindowPort } from '../electron/unbound/card-surface';
import type { ChatSettingCardView } from '../shared/brain';
import type { Rect } from '../shared/unbound/world';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AREA = { x: 0, y: 0, width: 1280, height: 672 };
const card: ChatSettingCardView = { kind: 'chat-setting-card', version: 1, proposalId: 'p', replyId: 'r', settingId: 'sense_screen', label: '屏幕', current: '关', proposed: '开',
  reason: '', confirm: false, state: 'open', choices: [{ choiceId: 'c', label: '开', proposed: true, current: false }] };
const soon = () => new Promise(resolve => setImmediate(resolve));

async function setUp() {
  const room = new CardRoom(), moved: Rect[] = [], shown: Rect[] = [];
  const view: CardWindowPort = { shape() {}, show: rect => shown.push(rect), move: rect => moved.push(rect), push() {}, hide() {}, destroy() {} };
  const surface = new UnboundCardSurface({ state: () => 'unbound', window: () => AREA, askHead: async () => ({ x: 384, y: 235, r: 35 }), view, room,
    choose: async () => null, timers: { set: () => 0, clear() {} } });
  await surface.offer({ ...card });
  await soon();
  surface.drawn({ rects: [{ x: 8, y: 8, width: 324, height: 144 }] });
  return { room, moved, shown, surface };
}

test('the card beside her moves out from under the box that opens on it: once, and does not go back', async () => {
  const { room, moved, shown } = await setUp();
  const box = drawnPart({ x: shown[0]!.x, y: shown[0]!.y, width: 320, height: 78 }, 8);
  room.stands('box', box);
  assert.equal(moved.length, 1);
  assert.ok(!rectsMeet(drawnPart({ ...moved[0]!, height: 160 }, 8), box), 'clear of the box');
  assert.equal(moved[0]!.y + 8, box.y + box.height + 6, 'under the box');
  room.stands('box', null);
  assert.equal(moved.length, 1);
});

test('a box or a help card that does not reach the card leaves it where it is', async () => {
  const { room, moved } = await setUp();
  room.stands('box', { x: 900, y: 500, width: 304, height: 62 });
  room.stands('help', { x: 894, y: 34, width: 352, height: 304 });
  assert.equal(moved.length, 0);
});

test('on a very small screen the box is made narrower to get out from under the help card, never under 260', () => {
  const room = new CardRoom(), help = { x: 297, y: 34, width: 352, height: 268 }, area = { x: 0, y: 0, width: 683, height: 336 };
  room.stands('help', help);
  const box = room.place('box', { x: 357, y: 8, width: 320, height: 320 }, area);
  assert.ok(box.width >= 260 && box.width < 320, String(box.width));
  assert.ok(!rectsMeet(drawnPart(box, 8), help));
});

test('the box window already open steps aside when the help card comes up, and says where it went', async () => {
  const text = (await build({ stdin: { contents: "export { InputBoxWindow } from './electron/unbound/input-window'; export { bounds } from 'electron';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [{ name: 'stands', setup: b => {
      b.onResolve({ filter: /^(electron|\.\.\/stage)$/ }, args => (args.path === 'electron' || args.importer.includes('unbound') && args.importer.includes('electron') ? { path: args.path, namespace: 'stand' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'stand' }, args => ({ loader: 'js', contents: args.path === 'electron' ? `export const bounds = { x: 0, y: 0, width: 320, height: 78 };
        export class BrowserWindow { constructor() { this.webContents = { id: 3, setWindowOpenHandler() {}, on() {}, send() {}, focus() {}, isDestroyed: () => false }; }
          on() {} isDestroyed() { return false; } isVisible() { return true; } setBounds(r) { Object.assign(bounds, r); } getBounds() { return { ...bounds }; }
          setAlwaysOnTop() {} show() {} focus() {} hide() {} destroy() {} async loadFile() {} }
        export const ipcMain = { handle() {}, removeHandler() {} };
        export const screen = { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1280, height: 672 } }) };`
        : 'export const joinEverySpace = () => {}; export const floatingWindowOptions = () => ({});' }));
    } }] })).outputFiles[0]!.text;
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', 'process', text)(module, module.exports, createRequire(import.meta.url), { platform: 'win32' });
  const { InputBoxWindow, bounds } = module.exports, room = new CardRoom(), stood: (Rect | null)[] = [];
  const window = new InputBoxWindow({ page: { electronDir: 'e', distDir: 'd' }, submit: async () => ({ ok: true }), cancel() {}, state: () => 'unbound', room,
    stands: (rect: Rect | null) => stood.push(rect), call: { request: async () => ({ ok: false }), subscribe: () => () => {}, isOn: () => false } });
  window.open({ x: 700, y: 100, width: 320, height: 78 });
  await soon();
  const help = { x: 894, y: 34, width: 352, height: 304 };
  room.stands('help', help);
  assert.ok(!rectsMeet(drawnPart(bounds, 8), help), JSON.stringify(bounds));
  assert.deepEqual(stood.at(-1), bounds);
  window.close();
  assert.equal(stood.at(-1), null);
});

test('her bubble moves off the box alone, and with no room for everything gives up the card beside her before the box', () => {
  const head = { x: 640, y: 300, r: 40 }, size = { width: 236, height: 111 }, win = { width: 1280, height: 672 };
  const plain = placeBubbleClear(head, size, win, null);
  const box = { x: plain.x, y: plain.y, width: 304, height: 62 };
  const spot = placeBubbleClear(head, size, win, null, null, box);
  assert.ok(!rectsMeet({ ...spot, ...size }, box), JSON.stringify(spot));
});
