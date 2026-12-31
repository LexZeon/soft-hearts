// A new computer on the first day (docs/claude/2026-12-25-night-firstday.md): a small screen, no microphone, no working graphics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { conciseFailure } from '../src/settings/notice-policy';
import { controlWindowSize } from '../electron/stage/companion-place';
import { micDescriptor } from './helpers/busy-mic';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });

test('the control window never asks for more than the screen has', () => {
  // [work area in DIP, expected width, height, minWidth, minHeight]
  const screens = [
    ['1920x1080 at 100%', 1920, 1032, 1260, 850, 960, 680],
    ['1920x1080 at 150%', 1280, 672, 1260, 672, 960, 672],
    ['1366x768 at 125%', 1093, 566, 1093, 566, 960, 566],
    ['1366x768 at 150%', 911, 464, 911, 464, 911, 464],
  ] as const;
  for (const [name, w, h, width, height, minWidth, minHeight] of screens)
    assert.deepEqual(controlWindowSize({ x: 0, y: 0, width: w, height: h }), { width, height, minWidth, minHeight }, name);
});

/** Turns voice input on where the browser refuses the microphone with this error: what the user is told. */
async function micRefused(name: string, message: string): Promise<string[]> {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: {
    getUserMedia: async () => { throw new DOMException(message, name); }, enumerateDevices: async () => [] } } });
  const told: string[] = [];
  const input = new MicrophoneInput({ owner: 'controls', acknowledge: async () => true, onPcm: () => {}, onError: line => told.push(line) });
  try { await input.apply(micDescriptor()); } finally {
    await input.dispose();
    if (before) Object.defineProperty(globalThis, 'navigator', before);
  }
  return told;
}

test('a computer without a microphone says so, not only that something failed', async () => {
  const told = await micRefused('NotFoundError', 'Requested device not found');
  assert.equal(told.length, 1);
  assert.equal(conciseFailure(told[0]), '没有找到麦克风。接上麦克风后再打开一次。');
});

test('a microphone that will not open is named too', async () => {
  const told = await micRefused('NotReadableError', 'Could not start audio source');
  assert.equal(conciseFailure(told[0]!), '麦克风打不开，可能正被别的程序占用。关掉那个程序后再打开一次。');
});

test('a refused permission reads as before', async () => {
  const told = await micRefused('NotAllowedError', 'Permission denied');
  assert.equal(conciseFailure(told[0]!), '未能完成授权，请检查权限后重试。');
});

test('no working graphics: the start says it is the 3D picture that failed', () => {
  for (const words of ['Error creating WebGL context.', 'Error creating WebGL context with your selected attributes.'])
    assert.equal(conciseFailure(new Error(words), 'startup'), '这台电脑现在画不出 3D（显卡加速用不了）。更新显卡驱动后重启电脑试试。');
});

/** The real shell wiring over a stand-in page: what is on the companion window after `work`. */
async function onCompanion(work: (shell: typeof import('../src/wiring/shell-wiring')) => void): Promise<Record<string, { textContent: string }>> {
  const nodes: Record<string, any> = {};
  const node = (id: string) => nodes[id] ??= { textContent: '', className: '', hidden: false, classList: { add() {}, remove() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, removeAttribute() {}, setAttribute() {}, insertAdjacentHTML() {} };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { getElementById: node, querySelector: () => node('app') } });
  try {
    const shell = await import('../src/wiring/shell-wiring');
    shell.pickWindow(true); shell.mountImmersiveNotice(); work(shell); shell.immersiveNotice!.dispose = () => {};
    return nodes;
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else delete (globalThis as any).document; }
}

// Whether the companion window may say these two is the user's choice (docs/claude/2026-12-25-night-firstday.md); until then it stays quiet.
test('the companion window stays quiet about the microphone, as about any other failure', async () => {
  for (const line of ['没有找到麦克风。接上麦克风后再打开一次。', '麦克风打不开，可能正被别的程序占用。关掉那个程序后再打开一次。']) {
    const nodes = await onCompanion(shell => shell.notify(line, true));
    assert.equal(nodes.toast.textContent, '');
  }
  const nodes = await onCompanion(shell => shell.notify('TypeError: fetch failed', true));
  assert.equal(nodes.toast.textContent, '', 'any other failure is still quiet there');
});

test('a start that failed says why on the page, not only in a toast the companion window keeps quiet', async () => {
  const nodes = await onCompanion(shell => shell.showStartupFailure(new Error('THREE.WebGLRenderer: Error creating WebGL context.')));
  assert.equal(nodes['startup-why']!.textContent, '这台电脑现在画不出 3D（显卡加速用不了）。更新显卡驱动后重启电脑试试。');
  const other = await onCompanion(shell => shell.showStartupFailure(new Error('something else')));
  assert.equal(other['startup-why']?.textContent ?? '', '', 'an unknown failure keeps the usual sentence');
});

test('WebGL startup failure: a forwarded move over retry reaches the companion even with click-through on', async () => {
  const { PetPointerInput } = await import('../electron/stage/pet-pointer-input'); // no-pet-ok: existing names
  const win = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 400, height: 560 }), setIgnoreMouseEvents() {} };
  const input = new PetPointerInput({ window: () => win, cursor: () => ({ x: 100, y: 100 }) }); // no-pet-ok: existing names
  input.sync(true);
  assert.equal(input.ignoring, true);
  await onCompanion(shell => {
    const events = new EventTarget();
    const view = Object.assign(events, { document, innerWidth: 400, innerHeight: 560, performance, setTimeout: () => 1, clearTimeout() {},
      desktop: { setPetPointerInput: async (receive: boolean) => input.request(receive) } }); // no-pet-ok: existing names
    Object.assign(document, { defaultView: view, documentElement: document.getElementById('root'), addEventListener() {}, removeEventListener() {},
      elementFromPoint: () => Object.assign(document.getElementById('startup-retry')!, { tagName: 'BUTTON' }) });
    Object.assign(document.getElementById('stage')!, { contains: () => false });
    shell.showStartupFailure(new Error('THREE.WebGLRenderer: Error creating WebGL context.'));
    events.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 100, clientY: 100, buttons: 0 }));
    assert.equal(input.ignoring, false, 'Retry must take the click');
    events.dispatchEvent(new Event('pagehide'));
    input.reset(); // the host's reload handler
    events.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 100, clientY: 100, buttons: 0 }));
    assert.equal(input.ignoring, true, 'the old page no longer takes the mouse');
  });
});
