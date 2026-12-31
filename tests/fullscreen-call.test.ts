// 2026-12-30 (docs/claude/2026-12-30-fullscreen-call.md): she is out on the full screen. A call is seen there and can be hung up; the
// senses panel has a way home; the dots say which is which; a click-through mask over the screen is not a full-screen program.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFullscreenSample, fullscreenHelperScript } from '../electron/unbound/fullscreen-watch';
import { UnboundCallLine } from '../electron/unbound/call-line';
import { InputCallBridge } from '../electron/unbound/input-call';
import { callWindowSignal } from '../electron/voice/voice-call/window-signals';
import { callSays, callSaysOf, CALL_SAYS_TEXT, VOICE_CALL_TEXT, type CallSays } from '../shared/voice/voice-call';
import { senseLegend } from '../shared/unbound/senses';
import { UNBOUND_EVENTS, UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { SensesLight } from '../src/unbound/bubbles';
import { SensesPanel } from '../src/unbound/input-senses';
import { setUiLanguage } from '../src/foundation/ui-language';
import { senseApi } from './helpers/panel-senses';
import { installPetWindow } from './helpers/pet-window-dom'; // no-pet-ok: the existing helper's names

const settle = () => new Promise(resolve => setImmediate(resolve));

test('a full-screen program: "busy" counts only when the front window covers its screen, takes clicks and is not the desktop', () => {
  const screen = '0 0 2560 1440';
  const says = (line: string) => readFullscreenSample(line)?.value;
  assert.equal(says(`2 0 0 2560 1440 0 0 ${screen}`), 'fullscreen');
  assert.equal(says(`2 -8 -8 2568 1448 0 0 ${screen}`), 'fullscreen', 'larger than the screen covers it');
  assert.equal(says(`2 0 0 2560 1440 1 0 ${screen}`), 'clear', 'a click-through mask');
  assert.equal(says(`2 0 0 2560 1440 0 1 ${screen}`), 'clear', 'the desktop');
  for (const short of ['1 0 2560 1440', '0 1 2560 1440', '0 0 2559 1440', '0 0 2560 1392']) assert.equal(says(`2 ${short} 0 0 ${screen}`), 'clear', short);
  assert.equal(says('2'), 'clear', 'no front window to show for it');
  assert.equal(says('2 0 0 2560 1440'), 'clear', 'its screen unread');
  assert.equal(says(`2 1920 0 4480 1440 0 0 1920 0 4480 1440`), 'fullscreen', 'the second screen');
  // A game and a presentation need no proof, whatever is in front.
  for (const state of [3, 4]) { assert.equal(says(`${state}`), 'fullscreen'); assert.equal(says(`${state} 0 0 100 100 1 1 ${screen}`), 'fullscreen'); }
});

test('the helper reads one style bit and the window\'s kind, never a title, and ends nothing', () => {
  const script = fullscreenHelperScript(4);
  assert.doesNotMatch(script, /GetWindowText|MainWindowTitle|ProcessName|CloseWindow|DestroyWindow|TerminateProcess|Stop-Process|PostMessage|SendMessage/);
  assert.match(script, /-band 0x20/);
});

test('one word for where a call stands, the same as the small window\'s line', () => {
  assert.equal(callSays({ locked: true, herTurn: true, waiting: true }), 'locked');
  assert.equal(callSays({ herTurn: true, waiting: true }), 'her');
  assert.equal(callSays({ waiting: true }), 'connecting');
  assert.equal(callSays({}), 'listening');
  assert.equal(callSaysOf({ on: false }), null);
  assert.equal(callSaysOf({ on: false, connecting: 'pet' }), 'connecting'); // no-pet-ok: the call owner value
  assert.equal(callSaysOf({ on: true, micWaiting: true }), 'connecting');
  assert.equal(callSaysOf({ on: true, herTurn: true }), 'her');
  assert.equal(CALL_SAYS_TEXT.listening, VOICE_CALL_TEXT.listening);
});

test('the call\'s window says whether she is speaking, with its microphone', () => {
  const heard: unknown[][] = [];
  const call = { on: true, addOn: { onWay: () => false }, hearing: (on: unknown, her?: unknown) => { heard.push([on, her]); return true; } };
  callWindowSignal({ hearing: true, her: true }, { own: () => true, call });
  assert.deepEqual(heard, [[true, true]]);
});

test('the strip\'s feed: it follows the call, and only the shown window can hang up a call that is there', () => {
  const sent: unknown[][] = [];
  let hung = 0, shown = true;
  const line = new UnboundCallLine({ send: (channel, value) => sent.push([channel, value]), isShown: () => shown, hangUp: () => { hung++; } });
  let ask!: (win: never, ...args: unknown[]) => unknown;
  line.register((channel, operation) => { assert.equal(channel, UNBOUND_REQUESTS.call); ask = operation as never; });
  assert.equal(ask({} as never, true), null); assert.equal(hung, 0, 'no call: nothing hung up');
  const bridge = new InputCallBridge();
  bridge.changed(true, 'connecting');
  bridge.follow(says => line.set(says)); // the call that is already there
  bridge.changed(true, 'listening'); bridge.changed(true, 'listening'); line.set('nonsense' as CallSays);
  assert.deepEqual(sent, [[UNBOUND_EVENTS.callLine, 'connecting'], [UNBOUND_EVENTS.callLine, 'listening'], [UNBOUND_EVENTS.callLine, null]]);
  line.set('her');
  assert.equal(ask({} as never), 'her'); assert.equal(hung, 0, 'asking is not hanging up');
  shown = false; ask({} as never, true); assert.equal(hung, 0);
  shown = true; ask({} as never, true); assert.equal(hung, 1);
});

/** Only what her dots and the strip touch. */
class El {
  children: El[] = []; className = ''; textContent = ''; type = ''; tabIndex = 0; disabled = false; hidden = false; offsetWidth = 0; offsetHeight = 0;
  dataset: Record<string, string> = {}; style: Record<string, string> = {}; listeners: Record<string, (event: unknown) => void> = {};
  constructor(readonly ownerDocument: { createElement(tag: string): El; defaultView: unknown }) {}
  get childElementCount() { return this.children.length; }
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.children = nodes; }
  setAttribute() {}
  addEventListener(name: string, run: (event: unknown) => void) { this.listeners[name] = run; }
  find(name: string): El | undefined { return this.className.split(' ').includes(name) ? this : this.children.map(child => child.find(name)).find(Boolean); }
}
function page() {
  const calls: unknown[] = [];
  let tell!: (says: CallSays | null) => void;
  const unbound = { call: async (hangUp?: true) => { calls.push(hangUp ?? null); return null; }, onCall: (run: typeof tell) => { tell = run; return () => {}; } };
  const owner: { createElement(tag: string): El; defaultView: unknown } = { createElement: () => new El(owner), defaultView: { unbound } };
  const root = new El(owner), light = new SensesLight(root as never);
  const strip = () => root.find('unbound-call')!, tip = () => root.find('unbound-senses-tip')!, dots = () => root.find('unbound-senses')!;
  return { calls, tell: (says: CallSays | null) => tell(says), light, strip, tip, dots };
}
const HEAD = { x: 700, y: 300, r: 60 }, WIN = { width: 1400, height: 900 };
const at = (el: El) => { const [, x, y] = /translate\((-?\d+)px, (-?\d+)px\)/.exec(el.style.transform!)!; return { x: Number(x), y: Number(y) }; };

test('the strip beside her: nothing without a call, its words while there is one, one press hangs up', async () => {
  const p = page();
  await settle();
  p.light.place(HEAD, WIN, true);
  assert.equal(p.strip().hidden, true); assert.equal(p.light.where(), null); assert.equal(p.light.distance(400, 300), Infinity);
  p.tell('connecting'); p.light.place(HEAD, WIN, true);
  assert.equal(p.strip().hidden, false);
  assert.deepEqual(p.strip().children.map(c => c.textContent), [VOICE_CALL_TEXT.connecting, VOICE_CALL_TEXT.stop]);
  const where = at(p.strip());
  assert.ok(where.x + 160 <= HEAD.x - HEAD.r, 'left of her face, never over it');
  assert.ok(p.light.distance(where.x + 5, where.y + 5) <= 0, 'the pointer is caught there');
  p.strip().children[1]!.listeners.click!({});
  assert.deepEqual(p.calls, [null, true], 'asked once on load, then hung up');
  assert.equal(p.strip().children[1]!.disabled, true);
  p.tell(null); p.light.place(HEAD, WIN, true);
  assert.equal(p.strip().hidden, true); assert.equal(p.light.distance(where.x + 5, where.y + 5), Infinity);
});

test('the dots and the strip keep their places, and go to her other side when the left has no room', () => {
  const p = page();
  p.light.set({ camera: false, microphone: true, screen: false, audio: false }); p.light.place(HEAD, WIN, true);
  const alone = at(p.dots());
  p.tell('listening'); p.light.place(HEAD, WIN, true);
  assert.deepEqual(at(p.dots()), alone, 'a call does not move the dots');
  assert.ok(at(p.strip()).y >= alone.y + 21, 'the strip stands under them');
  p.light.place({ x: 90, y: 300, r: 60 }, WIN, true);
  assert.ok(at(p.strip()).x >= 90 + 60 && at(p.dots()).x >= 90 + 60, 'right of her face');
  p.light.place(HEAD, WIN, false);
  assert.equal(p.strip().style.visibility, 'hidden'); assert.equal(p.light.distance(alone.x + 2, alone.y + 2), Infinity);
});

test('pointed at, they stay put while her head moves, so the button is not pulled from under the pointer', () => {
  const p = page();
  p.light.set({ camera: false, microphone: true, screen: false, audio: false }); p.tell('listening'); p.light.place(HEAD, WIN, true);
  const dots = at(p.dots()), strip = at(p.strip()), moved = { x: HEAD.x + 40, y: HEAD.y + 120, r: HEAD.r };
  p.light.hover(p.light.distance(strip.x + 5, strip.y + 5) <= 0); // on the strip
  p.light.place(moved, WIN, true);
  assert.deepEqual([at(p.dots()), at(p.strip())], [dots, strip]);
  p.light.hover(false); // the pointer left
  p.light.place(moved, WIN, true);
  assert.equal(at(p.strip()).y - strip.y, 120); assert.equal(at(p.dots()).x - dots.x, 40);
});

test('the hover says which colour is which and what is on; only the dots have it', () => {
  assert.deepEqual(senseLegend({ camera: true, microphone: false, screen: true, audio: false }).map(row => [row.key, row.on]),
    [['camera', true], ['microphone', false], ['screen', true], ['audio', false]]);
  const p = page();
  p.tell('listening'); p.light.set({ camera: false, microphone: true, screen: false, audio: false }); p.light.place(HEAD, WIN, true);
  const rows = p.tip().children.filter(c => c.className.includes('unbound-legend-row'));
  assert.deepEqual(rows.map(r => [r.dataset.sense, r.children[0]!.dataset.sense, r.children[1]!.textContent, r.children[2]!.textContent]),
    [['camera', 'camera', '摄像头', '关着'], ['microphone', 'microphone', '麦克风', '开着'], ['screen', 'screen', '屏幕', '关着'], ['audio', 'audio', '电脑的声音', '关着']]);
  assert.equal(p.tip().children.at(-1)!.textContent, '想关哪一样，右键点她。');
  const s = at(p.strip()); p.light.hover(p.light.distance(s.x + 3, s.y + 3) <= 0);
  assert.equal(p.tip().hidden, true, 'on the strip: no hover');
  const d = at(p.dots()); p.light.hover(p.light.distance(d.x + 3, d.y + 3) <= 0);
  assert.equal(p.tip().hidden, false);
});

test('in English the strip and the hover are English', () => {
  setUiLanguage('en');
  try {
    const p = page();
    for (const [says, words] of [['connecting', 'In a call · Connecting…'], ['listening', 'In a call · Listening'], ['her', 'In a call · She is talking'], ['locked', 'Screen locked · not listening']] as const) {
      p.tell(says);
      assert.deepEqual(p.strip().children.map(c => c.textContent), [words, 'Hang up']);
    }
    p.light.set({ camera: true, microphone: false, screen: false, audio: false });
    assert.doesNotMatch(JSON.stringify(p.tip().children.flatMap(c => [c.textContent, ...c.children.map(x => x.textContent)])), /[一-鿿]/);
  } finally { setUiLanguage('zh-CN'); }
});

test('the senses panel has 「回到小窗」, one press sends her home; a host without the way shows no button', async (t: TestContext) => {
  const w = installPetWindow(t); // no-pet-ok: the existing helper's name
  const make = (api: object) => {
    const root = w.document.createElement('section'), button = w.document.createElement('button');
    root.id = 'panel'; w.app.append(root, button);
    const panel = new SensesPanel(w.document as never, root as never, button as never, { panel: async () => {}, ...senseApi(), ...api } as never, { onChange: () => () => {}, dispose: () => {}, menu: async () => ({ entries: [] }), choose: async () => {} } as never);
    w.beforeClose(() => panel.dispose());
    return { panel, root };
  };
  let went = 0;
  const one = make({ back: async () => { went++; } });
  await one.panel.show(); await settle();
  const home = one.root.querySelector('.senses-back') as unknown as { textContent: string; click(): void };
  assert.equal(home.textContent, '回到小窗');
  home.click(); home.click();
  assert.equal(went, 1);
  const two = make({});
  await two.panel.show(); await settle();
  assert.equal(two.root.querySelector('.senses-back'), null);
});
