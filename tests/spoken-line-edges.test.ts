// 2026-12-26: the edges of a line for someone else on stage. Her box's own page (src/unbound/input.ts) is run here over a small DOM, fed
// by the real host side (UnboundTyping) through the page's real preload API, so what the window sends is what the page is given.
import assert from 'node:assert/strict';
import test from 'node:test';
import { UNBOUND_INPUT_CHANNELS as CH, createUnboundInputApi } from '../electron/unbound/input-preload-api';
import { sayLine } from '../electron/unbound/say-line';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { UnboundTyping } from '../electron/unbound/typing';
import { spokenToStage } from '../electron/voice/spoken-to-stage';
import { leavingPictures, receiveUnboundSay } from '../src/brain/pause-talk-send';
import { unsentSentenceNotice } from '../src/voice/VoiceDraftInput';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { flush } from './helpers/stage-world';
import { until } from './helpers/until';

class El {
  value = ''; textContent = ''; title = ''; placeholder = ''; hidden = false; lang = ''; dataset: Record<string, string> = {};
  private readonly heard = new Map<string, ((event: unknown) => void)[]>();
  classList = { toggle() {} };
  setAttribute() {}
  focus() {}
  addEventListener(type: string, run: (event: unknown) => void) { this.heard.set(type, [...(this.heard.get(type) ?? []), run]); }
  fire(type: string, event: Record<string, unknown> = {}) { for (const run of this.heard.get(type) ?? []) run({ preventDefault() {}, ...event }); }
}
const els = { line: new El(), hint: new El(), call: new El() };
const toPage = new Map<string, (event: unknown, value: unknown) => void>();
const NAMES: Record<string, string> = { main: '甲', 'vrm-a': '乙' };
const home: string[] = [], said: string[] = [];
const stage = { to: 'vrm-a' as string | null, gone: false, state: 'unbound' as 'unbound' | 'normal', reply: 'sent' as 'sent' | 'unavailable' | 'dropped' };
let typing!: UnboundTyping;

async function page() {
  if (typing) return;
  const emit = (channel: string, value: unknown) => toPage.get(channel)?.(null, value);
  const api = createUnboundInputApi({
    on: (channel, run) => toPage.set(channel, run), removeListener: () => {},
    invoke: async (channel, ...args) => channel === CH.submit ? typing.submit(args[0]) : channel === CH.typed ? typing.typed(args[0] === true) : channel === CH.cancel ? typing.cancel() : null,
  });
  Object.assign(globalThis, { document: { getElementById: (id: string) => (els as Record<string, El>)[id] ?? null, documentElement: { lang: 'zh-CN' }, title: '' },
    window: { unboundInput: { ...api, senseSwitches: undefined }, addEventListener() {} } });
  const acks = new UnboundSayAcks({ now: Date.now, setTimer: (run, ms) => setTimeout(run, ms), clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>), journal: () => {} });
  typing = new UnboundTyping({ touch: () => true, state: () => stage.state, window: () => ({ x: 0, y: 0, width: 800, height: 600 }), askHead: async () => null, said: () => {}, clock: Date.now, acks, ackWaitMs: 1,
    addressee: { get: () => stage.to, set: id => { if (id !== 'vrm-a' || !stage.gone) stage.to = id; } }, shortcut: { register: () => true, unregister: () => {} },
    // As the box's window sends an open (electron/unbound/input-window.ts openNow).
    input: { open: (_rect, _panel, refill) => emit(CH.open, { language: 'zh-CN', ...(refill ? { text: refill.text, hint: refill.hint, ...(refill.keep ? { keep: true } : {}), ...(refill.moved ? { moved: true } : {}) } : {}), to: NAMES[stage.to ?? 'main'] }), close: () => {}, destroy: () => {}, isOpen: () => true },
    say: (text, tag) => { if (stage.reply === 'unavailable') return 'unavailable'; if (stage.reply === 'sent') said.push(text); else queueMicrotask(() => acks.ack({ line: tag!.line, result: 'dropped', why: 'busy' })); return 'sent'; } });
  await import('../src/unbound/input');
}
const click = () => typing.click({ kind: 'click', part: 'head', side: null, head: null } as never);
/** Enter in the box, until the page has the host's answer (or the box opened again with the line). */
const enter = async () => { els.line.fire('keydown', { key: 'Enter' }); await until(() => els.hint.textContent !== '发送中…'); await flush(); };
const esc = () => els.line.fire('keydown', { key: 'Escape' });
function reset() { Object.assign(stage, { to: 'vrm-a', gone: false, state: 'unbound', reply: 'sent' }); home.length = 0; said.length = 0; esc(); els.line.value = ''; els.hint.textContent = ''; }

test('she steps down before Enter: the box says both names, and once she is back and clicked that line goes', async () => {
  await page(); reset();
  click(); els.line.value = '晚上吃什么';
  stage.to = null; stage.gone = true;
  await enter();
  assert.deepEqual(said, []);
  assert.equal(els.hint.textContent, '这句原本是说给乙的，现在是跟甲说。再按一次回车发出去。');
  stage.gone = false; stage.to = 'vrm-a'; click();
  assert.equal(els.line.value, '晚上吃什么');
  assert.equal(els.hint.textContent, '', 'it is for her again: nothing of the other one is said');
});

test('a spoken sentence standing in the box after an Enter that did not send it goes to the small window when the full screen is left', async () => {
  await page(); reset();
  stage.reply = 'unavailable';
  await typing.spoken('下午去看海好吗', 'vrm-a', () => home.push('下午去看海好吗')); await flush();
  assert.equal(els.line.value, '下午去看海好吗');
  await enter();
  assert.deepEqual(home, []);
  stage.state = 'normal'; typing.modeChanged('normal');
  assert.deepEqual(home, ['下午去看海好吗']);
});

test('the same when the Enter was taken and the line dropped on its way, the box still showing it', async () => {
  await page(); reset();
  stage.reply = 'unavailable';
  await typing.spoken('那就明天吧', 'vrm-a', () => home.push('那就明天吧')); await flush();
  stage.reply = 'dropped';
  await enter();
  assert.equal(els.line.value, '那就明天吧');
  stage.state = 'normal'; typing.modeChanged('normal');
  assert.deepEqual(home, ['那就明天吧']);
});

test('one the user deleted from the box does not come back anywhere', async () => {
  await page(); reset();
  stage.reply = 'unavailable';
  await typing.spoken('这句不要了', 'vrm-a', () => home.push('这句不要了')); await flush();
  await enter();
  els.line.value = ''; els.line.fire('input'); await flush();
  stage.state = 'normal'; typing.modeChanged('normal');
  assert.deepEqual(home, []);
});

test('a spoken line says so on its way to the control window; a typed one does not', async () => {
  const lines: { spoken?: true }[] = [];
  const port = { controlsAlive: () => true, interruptReply: () => null, send: (line: { spoken?: true }) => { lines.push(line); } };
  const typed = new UnboundTyping({ touch: () => true, state: () => 'unbound', window: () => null, askHead: async () => null, said: () => {}, clock: Date.now,
    acks: new UnboundSayAcks({ now: Date.now, setTimer: (run, ms) => setTimeout(run, ms), clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>), journal: () => {} }), ackWaitMs: 1,
    shortcut: { register: () => true, unregister: () => {} }, input: { open: () => {}, close: () => {}, destroy: () => {} }, say: (text, tag) => sayLine(port, text, tag) });
  await typed.submit('打字的');
  await typed.spoken('说出来的', null as never, () => {});
  assert.deepEqual(lines.map(line => line.spoken === true), [false, true]);
});

test('a spoken line leaves the pictures waiting in the control window where they are', async () => {
  let pictures = ['photo'];
  const shown: string[][] = [], sent: string[][] = [];
  const box = { value: '' };
  const hear = (line: object) => receiveUnboundSay(line, { box: () => box, answering: () => false, stop: async () => {}, ack: () => {},
    send: async (_at, spoken) => {
      const send = async () => { sent.push([...pictures]); pictures = []; return 'sent' as const; }; // as sendChat takes what waits, at once
      return leavingPictures(spoken, { get: () => pictures, set: next => { pictures = next; }, shown: () => { shown.push([...pictures]); } }, send);
    } });
  await hear({ text: '说出来的', spoken: true });
  assert.deepEqual(sent, [[]]); assert.deepEqual(pictures, ['photo']); assert.deepEqual(shown, [['photo']]);
  await hear({ text: '打字的' });
  assert.deepEqual(sent, [[], ['photo']]); assert.deepEqual(pictures, []);
});

test('a sentence back in the small window says whom it was for, in both languages', async () => {
  let meant: string | undefined = 'x';
  const toStage = spokenToStage({ forName: () => false, addressee: () => 'vrm-a', name: () => '乙', replying: () => false, quiet: () => {}, say: (_text, _to, back) => back(), wait: async () => {} });
  toStage('controls')!('你好', () => true, name => { meant = name; });
  await flush();
  assert.equal(meant, '乙');
  try {
    assert.equal(unsentSentenceNotice(meant), '这句原本是说给乙的，没有发出去，放在输入框里了。');
    assert.equal(unsentSentenceNotice(undefined), '这句话没有发出去，放在输入框里了。');
    setUiLanguage('en');
    assert.equal(unsentSentenceNotice(meant), 'This was meant for 乙. It was not sent and is in the input box.');
  } finally { setUiLanguage('zh-CN'); }
});
