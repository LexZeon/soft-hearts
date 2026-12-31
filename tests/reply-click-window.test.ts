// The click that shows the whole reply (docs/claude/2026-12-21-long-reply-pace.md), on the hosts' side: the native bubble window
// stays click-through except on a bubble with something to give; what the companion window tells it; the full-screen bubble and hold.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import type { PetReplyUpdate } from '../shared/foundation/pet-reply'; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
import { validateReplyUpdate } from '../electron/brain/reply-input';
import { PetUI } from '../src/stage/PetUI'; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
import { ReplySpeechState } from '../src/voice/reply-speech';
import { registerBubbleRequests, UnboundBubbleHold, type HeldBubbleEvent } from '../electron/unbound/bubble-hold';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { ReplyBubble } from '../src/unbound/bubbles';

const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

/** The actual window host class; only the native boundaries are fakes. */
function hostFixture(t: TestContext) {
  const windows: WindowFixture[] = [], ipcMain = new EventEmitter();
  class WindowFixture extends EventEmitter {
    visible = false; destroyed = false; url = ''; bounds = { x: 100, y: 150, width: 400, height: 560 };
    readonly parent: WindowFixture | null;
    readonly sent: { channel: string; value: any }[] = [];
    readonly mouse: [boolean, unknown][] = [];
    readonly webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: '' }, getURL: () => this.url, isDestroyed: () => this.destroyed,
      send: (channel: string, value?: unknown) => { this.sent.push({ channel, value }); }, setWindowOpenHandler: () => {},
    });
    constructor(options?: { parent?: WindowFixture }) { super(); this.parent = options?.parent ?? null; windows.push(this); }
    isDestroyed() { return this.destroyed; } isVisible() { return this.visible; } isMinimized() { return false; }
    getOpacity() { return 1; } getParentWindow() { return this.parent; }
    isAlwaysOnTop() { return false; } setAlwaysOnTop() {}
    getBounds() { return { ...this.bounds }; } setBounds(value: typeof this.bounds) { this.bounds = { ...value }; }
    setIgnoreMouseEvents(ignore: boolean, options?: unknown) { this.mouse.push([ignore, options]); }
    loadURL(url: string) { this.url = url; this.webContents.mainFrame.url = url; return Promise.resolve(); }
    showInactive() { this.visible = true; this.emit('show'); }
    hide() { this.visible = false; this.emit('hide'); }
    destroy() { this.destroyed = true; this.emit('closed'); }
  }
  const filename = new URL('../electron/brain/reply-window.ts', import.meta.url), localRequire = createRequire(filename), module = { exports: {} };
  const code = transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
  const requireFixture = (name: string) => name === 'electron' ? { BrowserWindow: WindowFixture, ipcMain,
    screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) } } : localRequire(name);
  new Function('require', 'module', 'exports', '__dirname', code)(requireFixture, module, module.exports, path.dirname(fileURLToPath(filename)));
  const owner = new WindowFixture(); owner.visible = true;
  const { PetReplyWindow } = module.exports as { PetReplyWindow: new (owner: WindowFixture) => { update(v: PetReplyUpdate): void; dispose(): void; clear(): void } }; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
  const reply = new PetReplyWindow(owner); // no-pet-ok: existing names of the reply update type, the companion window UI and its element
  t.after(() => reply.dispose());
  const child = () => windows[1]!;
  const from = (channel: string, value?: unknown, sender = child().webContents) => ipcMain.emit(channel, { sender, senderFrame: sender.mainFrame }, value);
  return { reply, owner, child, from,
    through: () => child().mouse.at(-1)![0],
    reveals: () => owner.sent.filter(item => item.channel === 'desk:reply-reveal').length,
    rendered: () => child().sent.filter(item => item.channel === 'desk:reply-render').at(-1)!.value as { catch: boolean; opened: boolean },
    show(more: boolean, text = '第一句。') { reply.update({ text, state: 'streaming', anchor: { x: 200, y: 210, radius: 110, visible: true } }); reply.update({ more }); } };
}

test('the native bubble lets the mouse through except with the pointer on a bubble that has more to give', async t => {
  const f = hostFixture(t); f.show(false); await tick();
  assert.equal(f.through(), true);
  f.from('desk:reply-pointer', true); assert.equal(f.through(), true, 'nothing to give: still click-through');
  f.from('desk:reply-open'); assert.equal(f.reveals(), 0);
  f.reply.update({ more: true });
  assert.equal(f.rendered().catch, true);
  assert.deepEqual(f.child().mouse.at(-1), [true, { forward: true }], 'through, but the page hears the pointer move');
  f.from('desk:reply-pointer', true, f.owner.webContents); assert.equal(f.through(), true, 'only the bubble page is heard');
  f.from('desk:reply-pointer', true); assert.equal(f.through(), false);
  f.from('desk:reply-pointer', false); assert.equal(f.through(), true);
  f.from('desk:reply-open', undefined, f.owner.webContents); assert.equal(f.reveals(), 0);
  f.from('desk:reply-pointer', true); f.from('desk:reply-open');
  assert.equal(f.reveals(), 1);
  assert.equal(f.rendered().opened, true);
  f.reply.update({ text: '第一句。第二句。', state: 'streaming' }); f.reply.update({ more: false });
  assert.equal(f.rendered().catch, true, 'opened: it can still be scrolled');
  f.from('desk:reply-open'); assert.equal(f.reveals(), 1, 'nothing more to show: no second reveal');
  // The next reply starts click-through again.
  f.reply.update({ state: 'waiting' });
  assert.equal(f.rendered().catch, false); assert.equal(f.rendered().opened, false);
  assert.deepEqual(f.child().mouse.at(-1), [true, undefined]);
  f.show(true); f.from('desk:reply-pointer', true); f.reply.clear();
  assert.equal(f.through(), true, 'a bubble that left never keeps the mouse');
});

test('the countdown of a finished reply waits while the pointer reads an opened bubble', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const f = hostFixture(t); f.show(true); await tick();
  f.reply.update({ state: 'complete' });
  f.from('desk:reply-pointer', true); f.from('desk:reply-open');
  t.mock.timers.tick(120_000);
  assert.equal(f.child().visible, true);
  f.from('desk:reply-pointer', false);
  t.mock.timers.tick(120_000);
  assert.equal(f.child().visible, false);
});

test('the companion window says when there is more than the bubble shows, and only when that changes', () => {
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  const body = { textContent: '', classList: { remove() {} } }, updates: PetReplyUpdate[] = []; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
  globalThis.document = { getElementById: (id: string) => id === 'pet-answer-body' ? body : null } as unknown as Document; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
  globalThis.window = { desktop: { updatePetReply: async (patch: PetReplyUpdate) => { updates.push(validateReplyUpdate(structuredClone(patch))); } } } as unknown as Window & typeof globalThis; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
  try {
    const ui = Object.create(PetUI.prototype) as PetUI; // no-pet-ok: existing names of the reply update type, the companion window UI and its element
    Object.assign(ui, { replySpeech: new ReplySpeechState(), replyReader: { clear() {}, update() {} }, anchor: { x: 1, y: 1, visible: true },
      interactionProgress: 0, actions: { error(message: string) { assert.fail(message); } },
      voiceCapState: new (class { cap: number | null = null; set(_id: string, cap: number | null) { this.cap = cap; return true; } limit() { return this.cap; } })() });
    const flags = () => updates.filter(u => u.more !== undefined).map(u => u.more);
    ui.showAnswer('第一句。', true, 'r', false, [4], true);
    ui.showAnswer('第一句。第二句。', true, 'r', false, [4, 8], true);
    assert.deepEqual(flags(), [true]);
    ui.showAnswer('第一句。第二句。第三句。', true, 'r', false, [4, 8, 12], false);
    assert.deepEqual(flags(), [true, false]);
    // Her voice holds the words back: there is more, even when the paced reveal is done; released, there is none.
    ui.setVoiceCap('v', 0);
    ui.showAnswer('念到哪。显示到哪。', true, 'v', false, [4, 9]);
    assert.equal(updates.filter(u => u.more !== undefined).at(-1)!.more, true);
    ui.setVoiceCap('v', null);
    assert.equal(updates.filter(u => u.more !== undefined).at(-1)!.more, false);
    assert.equal(updates.filter(u => u.text !== undefined).at(-1)!.text, '念到哪。显示到哪。');
  } finally { globalThis.document = previousDocument; globalThis.window = previousWindow; }
});

test('full screen: the click sends what was held for her voice, from the shown window only', () => {
  const emitted: HeldBubbleEvent[] = [];
  const hold = new UnboundBubbleHold({ emit: event => emitted.push(event), now: () => 0, setTimer: () => 0, clearTimer: () => {} });
  hold.connect({ follows: () => true, segmentEnd: (_id, index) => index === 0 ? 4 : null });
  const handlers = new Map<string, (win: string, value: unknown) => void>(), proofs: unknown[] = [];
  registerBubbleRequests<string>((channel, operation) => handlers.set(channel, operation), win => win === 'shown', { report: value => proofs.push(value) }, hold);
  hold.take({ id: 'r1', type: 'delta', text: '第一句。第二句。' });
  assert.deepEqual(emitted.map(e => e.type), ['hold']);
  handlers.get(UNBOUND_REQUESTS.showAll)!('other', undefined);
  assert.equal(emitted.length, 1);
  handlers.get(UNBOUND_REQUESTS.showAll)!('shown', undefined);
  assert.deepEqual(emitted.at(-1), { id: 'r1', type: 'delta', text: '第一句。第二句。' });
  hold.take({ id: 'r1', type: 'delta', text: '第三句。' });
  assert.equal(emitted.at(-1)!.text, '第三句。', 'and the rest as it comes');
  handlers.get(UNBOUND_REQUESTS.shown)!('shown', 'painted'); handlers.get(UNBOUND_REQUESTS.shown)!('other', 'no');
  assert.deepEqual(proofs, ['painted']);
});

test('full screen: the bubble takes the pointer only while words are held or after you opened it', () => {
  class El {
    hidden = false; className = ''; textContent = ''; scrollTop = 0; scrollHeight = 500; offsetWidth = 200; offsetHeight = 60;
    readonly style: Record<string, string> = {}; readonly children: El[] = []; readonly classes = new Set<string>(); readonly on = new Map<string, (event: unknown) => void>();
    readonly classList = { add: (name: string) => { this.classes.add(name); }, remove: (name: string) => { this.classes.delete(name); } };
    constructor(readonly ownerDocument: { createElement(): El }) {}
    append(...nodes: El[]) { this.children.push(...nodes); }
    addEventListener(type: string, fn: (event: unknown) => void) { this.on.set(type, fn); }
    getBoundingClientRect() { return { x: 100, y: 100, width: 200, height: 60 }; }
  }
  const doc = { createElement: () => new El(doc) }, root = new El(doc);
  let asked = 0, stopped = 0;
  const bubble = new ReplyBubble(root as unknown as HTMLElement, () => { asked++; }), node = root.children[0];
  const click = () => node.on.get('click')!({ stopPropagation: () => { stopped++; } });
  bubble.receive({ id: 'r1', type: 'delta', text: '你好。', rev: 1 });
  assert.equal(bubble.distance(150, 120), Infinity, 'an ordinary bubble takes no mouse');
  bubble.receive({ id: 'r2', type: 'delta', text: '', hold: true });
  assert.ok(bubble.distance(150, 120) <= 0); assert.ok(bubble.distance(400, 120) > 0);
  assert.ok(node.classes.has('held'));
  click(); click();
  assert.equal(asked, 1); assert.equal(stopped, 2, 'a press on the bubble never reaches her');
  node.scrollTop = 40;
  bubble.receive({ id: 'r2', type: 'delta', text: '一大段话。', rev: 2 });
  assert.equal(node.scrollTop, 40, 'you read at your own place');
  bubble.receive({ id: 'r2', type: 'done', text: '', lingerMs: 1000 });
  assert.ok(bubble.distance(150, 120) <= 0, 'still scrollable while it stays');
  bubble.receive({ id: 'r3', type: 'delta', text: '新的。', rev: 1 });
  assert.equal(bubble.distance(150, 120), Infinity);
  assert.equal(node.scrollTop, 500);
  bubble.receive({ id: 'r3', type: 'error', text: '' });
});

test('opened from elsewhere (the chat page): the bubble can be scrolled like one you clicked', async t => {
  const f = hostFixture(t); f.show(true); await tick();
  f.reply.update({ opened: true });
  assert.equal(f.rendered().opened, true);
  f.reply.update({ text: '第一句。第二句。', state: 'streaming' }); f.reply.update({ more: false });
  assert.equal(f.rendered().opened, true); assert.equal(f.rendered().catch, true);
  assert.equal(f.reveals(), 0, 'the other window already told the companion');
  f.reply.update({ state: 'waiting' });
  assert.equal(f.rendered().opened, false);
});

test('the companion window opens its bubble only when it holds something back', () => {
  const previous = globalThis.window, updates: PetReplyUpdate[] = []; // no-pet-ok: existing names of the reply update type
  globalThis.window = { desktop: { updatePetReply: async (patch: PetReplyUpdate) => { updates.push(validateReplyUpdate(structuredClone(patch))); } } } as unknown as Window & typeof globalThis; // no-pet-ok: existing names of the reply update type
  try {
    const ui = Object.create(PetUI.prototype) as PetUI, speech = new ReplySpeechState(); // no-pet-ok: the companion window UI
    speech.begin('r');
    Object.assign(ui, { replySpeech: speech, anchor: { x: 1, y: 1, visible: true }, interactionProgress: 0, replyState: 'streaming', actions: { error(message: string) { assert.fail(message); } } });
    ui.openAnswer('r'); assert.equal(updates.length, 0, 'all shown: nothing to open');
    Object.assign(ui, { moreSent: true });
    ui.openAnswer('other'); assert.equal(updates.length, 0);
    ui.openAnswer('r'); assert.equal(updates.at(-1)!.opened, true);
  } finally { globalThis.window = previous; }
});

test('full screen: an opened bubble waits while the pointer rests on it, then leaves as usual', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const on = new Map<string, (event: unknown) => void>();
  const node = { hidden: true, className: '', textContent: '', style: {}, scrollTop: 0, scrollHeight: 500, classList: { add() {}, remove() {} }, addEventListener: (type: string, fn: (event: unknown) => void) => on.set(type, fn) };
  const bubble = new ReplyBubble({ ownerDocument: { createElement: () => node }, append() {} } as unknown as HTMLElement);
  const reply = (id: string) => { bubble.receive({ id, type: 'delta', text: '', hold: true } as never); };
  const finish = (id: string) => { bubble.receive({ id, type: 'delta', text: '很长的故事。' } as never); bubble.receive({ id, type: 'done', text: '', lingerMs: 3000 } as never); };
  const gone = () => { t.mock.timers.tick(10_000); t.mock.timers.tick(1_000); return node.hidden; };
  reply('a'); on.get('mouseenter')!({}); on.get('click')!({ stopPropagation() {} }); finish('a');
  assert.equal(gone(), false, 'you are reading it');
  on.get('mouseleave')!({});
  assert.equal(gone(), true);
  // Entered after her last word: the countdown that is running stops too.
  reply('b'); on.get('click')!({ stopPropagation() {} }); finish('b'); t.mock.timers.tick(1_000); on.get('mouseenter')!({});
  assert.equal(gone(), false);
  on.get('mouseleave')!({}); assert.equal(gone(), true);
  // A bubble you did not open leaves as before, pointer or not.
  reply('c'); on.get('mouseenter')!({}); finish('c');
  assert.equal(gone(), true);
});
