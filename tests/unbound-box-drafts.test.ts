// The full-screen typing box keeps what was not sent (docs/claude/2026-12-27-box-and-import.md, T-2061): a half line stays until it is sent,
// or deleted (Esc only closes the box), one for each she it was written to, and it never leaves the box's page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnboundInputApi, UNBOUND_INPUT_CHANNELS } from '../electron/unbound/input-preload-api';
import { boxCast, boxWho } from '../electron/unbound/box-cast';
import { BoxLine } from '../src/unbound/input-line';

const hint = '没发出去';

test('a half line stays with the one it was written to: switching shows the other\'s own, switching back brings it, hidden and opened again it is there', () => {
  const box = new BoxLine();
  assert.equal(box.opened('', undefined, 'Gene', 'g'), '');
  assert.equal(box.opened('给 Gene 打到一半', undefined, 'Mumi', 'm'), '', 'Gene\'s words are never in Mumi\'s box');
  assert.equal(box.opened('给 Mumi 的', undefined, 'Gene', 'g'), '给 Gene 打到一半');
  assert.equal(box.opened('给 Gene 打到一半', undefined, 'Gene', 'g'), '给 Gene 打到一半', 'the box hid and opened again');
  assert.equal(box.opened('给 Gene 打到一半', undefined, 'Mumi', 'm'), '给 Mumi 的');
});

test('one on stage is the same one after another came out (the box then says her name), and nothing is added or lost', () => {
  const box = new BoxLine(), long = `  开头两格 ${'长'.repeat(2_500)} 尾巴两格  `;
  box.opened('', undefined, undefined, 'g');
  assert.equal(box.opened(long, undefined, 'Gene', 'g'), long);
  assert.equal(box.opened(long, undefined, 'Mumi', 'm'), '');
  assert.equal(box.opened('', undefined, undefined, 'g'), long);
});

test('the line that was handed on is not kept as a half line when the box turns before the answer; words typed after it are', () => {
  const box = new BoxLine();
  box.opened('', undefined, 'Gene', 'g'); box.handed('发出去的');
  assert.equal(box.opened('发出去的', undefined, 'Mumi', 'm'), '');
  assert.equal(box.opened('', undefined, 'Gene', 'g'), '');
  box.settled(); box.handed('又一句');
  box.opened('又一句接着打', undefined, 'Mumi', 'm');
  assert.equal(box.opened('', undefined, 'Gene', 'g'), '接着打');
});

test('a line that came back goes in front of the half line of the one it was for, and only that one\'s', () => {
  const box = new BoxLine();
  box.opened('', undefined, 'Gene', 'g');
  box.opened('Gene 的半句', undefined, 'Mumi', 'm');
  assert.equal(box.opened('Mumi 的半句', { text: '退回的', hint }, 'Gene', 'g'), '退回的 Gene 的半句');
  box.handed('退回的 Gene 的半句'); box.settled();
  assert.equal(box.opened('', undefined, 'Mumi', 'm'), 'Mumi 的半句');
});

test('a returned line still stands when the box turns (as before), and the other\'s half line is not lost under it', () => {
  const box = new BoxLine();
  box.opened('', undefined, 'Mumi', 'm');
  box.opened('Mumi 的半句', undefined, 'Gene', 'g');
  assert.equal(box.opened('', { text: '给 Gene 的退回话', hint }, 'Gene', 'g'), '给 Gene 的退回话');
  assert.equal(box.opened('给 Gene 的退回话', undefined, 'Mumi', 'm'), '给 Gene 的退回话');
  assert.equal(box.meantFor('Mumi'), 'Gene');
  box.handed('给 Gene 的退回话'); box.settled();
  assert.equal(box.opened('', undefined, 'Mumi', 'm'), 'Mumi 的半句');
});

test('she stepped down (moved): the line stays in the box for the new one as before, and the new one\'s own half line waits', () => {
  const box = new BoxLine();
  box.opened('', undefined, 'Mumi', 'm');
  box.opened('Mumi 的半句', undefined, 'Gene', 'g'); box.handed('给 Gene 的');
  assert.equal(box.opened('给 Gene 的', { text: '给 Gene 的', hint, moved: true }, 'Mumi', 'm'), '给 Gene 的');
  box.settled(); box.dropped();
  box.handed('给 Gene 的'); box.settled();
  assert.equal(box.opened('', undefined, 'Mumi', 'm'), 'Mumi 的半句');
});

test('another character in the first place: nothing half written is kept; a deleted one\'s goes, one who only stepped down keeps hers', () => {
  const box = new BoxLine();
  assert.equal(box.cast('g', ['g', 'm', 'o']), false);
  box.opened('', undefined, 'Gene', 'g'); box.opened('G 半句', undefined, 'Mumi', 'm'); box.opened('M 半句', undefined, 'One', 'o');
  assert.equal(box.cast('g', ['g', 'o']), false, 'Mumi was deleted: the field (One\'s) stays');
  assert.equal(box.opened('O 半句', undefined, 'Mumi', 'm'), '', 'her half line went with her');
  assert.equal(box.opened('', undefined, 'Gene', 'g'), 'G 半句');
  assert.equal(box.cast('g', ['g', 'm']), false);
  assert.equal(box.cast('m', ['g', 'm', 'o']), true, 'the field is emptied');
  assert.equal(box.cast('g', ['g', 'm', 'o']), false);
  assert.equal(box.opened('', undefined, 'Gene', 'g'), '', 'and switching back does not bring it');
});

test('the one whose half line stands in the field is deleted: the field is emptied', () => {
  const box = new BoxLine();
  box.cast('g', ['g', 'm']); box.opened('', undefined, 'Mumi', 'm');
  assert.equal(box.cast('g', ['g']), true);
  assert.equal(box.opened('', undefined, 'Gene', 'g'), '');
});

test('the host says whose box it is and who there is by character id', () => {
  const store = { getActive: () => ({ id: 'g' }), publicState: () => ({ cards: [{ id: 'g' }, { id: 'm' }] }) };
  assert.equal(boxWho(null, store), 'g');
  assert.equal(boxWho('m', store), 'm');
  assert.equal(boxWho(null, null), null);
  assert.deepEqual(boxCast(store), { main: 'g', ids: ['g', 'm'] });
  assert.equal(boxCast(null), null);
});

test('the preload hands on whose box it is and the cast, as short strings only', () => {
  const listeners = new Map<string, (event: unknown, value?: unknown) => void>();
  const api = createUnboundInputApi({ invoke: async () => undefined, on: (c, l) => { listeners.set(c, l); }, removeListener: () => {} });
  const opens: unknown[][] = [], casts: unknown[][] = [];
  api.onOpen((...args) => opens.push(args)); api.onCast((...args) => casts.push(args));
  listeners.get(UNBOUND_INPUT_CHANNELS.open)!({}, { language: 'en', who: 'g' });
  assert.deepEqual(opens, [['en', undefined, undefined, 'g']]);
  listeners.get(UNBOUND_INPUT_CHANNELS.cast)!({}, { main: 'g', ids: ['g', 5, 'x'.repeat(200)] });
  listeners.get(UNBOUND_INPUT_CHANNELS.cast)!({}, { ids: ['g'] });
  assert.deepEqual(casts, [['g', ['g', 'x'.repeat(80)]]]);
});

/** The box's real page (src/unbound/input.ts) over a stand-in document; it can only be loaded once in a test run. */
test('in the real page: Esc keeps the half line, another window keeps, the input method\'s word is committed before she changes, the caret is at the end, and the words go nowhere', async () => {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>(), told: unknown[] = [], written: unknown[] = [];
  let composing = '', caret = -1;
  let finish!: () => void;
  const sent = new Promise<{ ok: true }>(resolve => { finish = () => resolve({ ok: true }); });
  const field = {
    value: '', placeholder: '', focus() {}, addEventListener: (name: string, run: (event: Record<string, unknown>) => void) => { listeners.set(name, run); },
    blur() { this.value += composing; composing = ''; }, // a browser commits the composition when the field loses the keyboard
    setSelectionRange: (from: number) => { caret = from; },
  };
  const hintLine = { textContent: '', dataset: {} as Record<string, string> };
  const callButton = { textContent: '', classList: { toggle() {} }, setAttribute() {}, addEventListener() {} };
  let open!: (language: string, refill?: unknown, to?: string, who?: string) => void, cast!: (main: string, ids: string[]) => void;
  const api = new Proxy({
    onOpen: (run: typeof open) => { open = run; return () => {}; }, onCast: (run: typeof cast) => { cast = run; return () => {}; }, onCallState: () => () => {},
    submit: (text: string) => { told.push(['submit', text]); return sent; },
    cancel: async () => { told.push(['cancel']); }, typed: async (...args: unknown[]) => { told.push(['typed', ...args]); },
  }, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] });
  const storage = { setItem: (...args: unknown[]) => written.push(args), getItem: () => null, removeItem() {} };
  Object.assign(globalThis, {
    document: { title: '', documentElement: { lang: 'zh-CN' }, getElementById: (id: string) => id === 'line' ? field : id === 'call' ? callButton : id === 'hint' ? hintLine : null },
    window: { addEventListener() {}, unboundInput: api },
  });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  await import('../src/unbound/input');
  const type = (text: string) => { field.value = text; listeners.get('input')!({}); };
  const key = (name: string, more: Record<string, unknown> = {}) => listeners.get('keydown')!({ key: name, preventDefault() {}, ...more });
  cast('g', ['g', 'm']);
  open('zh-CN', undefined, 'Gene', 'g');
  type('半句'); composing = '还在拼';
  open('zh-CN', undefined, 'Mumi', 'm');
  assert.equal(field.value, '', 'the composed word went with Gene\'s line');
  open('zh-CN', undefined, 'Gene', 'g');
  assert.equal(field.value, '半句还在拼');
  assert.equal(caret, '半句还在拼'.length, 'the caret is at the end');
  key('Escape', { isComposing: true });
  assert.equal(field.value, '半句还在拼', 'Esc that only closes the input method\'s list drops nothing');
  caret = -1; key('Escape');
  assert.deepEqual(told.at(-1), ['cancel'], 'the box closes');
  open('zh-CN', undefined, 'Gene', 'g');
  assert.equal(field.value, '半句还在拼', 'Esc closes the box and keeps the half line');
  assert.equal(caret, '半句还在拼'.length, 'the caret is at the end');
  open('zh-CN', undefined, 'Mumi', 'm'); assert.equal(field.value, '', 'kept for Gene only'); open('zh-CN', undefined, 'Gene', 'g');
  type(''); key('Escape'); open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '', 'one the user emptied stays empty');
  open('zh-CN', { text: '退回的', hint: '没发出去' }, 'Gene', 'g'); key('Escape'); open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '', 'a line that came back still leaves with Esc');
  open('zh-CN', { text: '退回的', hint: '没发出去' }, 'Gene', 'g'); type('退回的 接着打的'); key('Escape'); open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '接着打的'); type('');
  open('zh-CN', { text: '给甲的退回话', hint: '没发出去' }, 'Gene', 'g'); open('zh-CN', undefined, 'Mumi', 'm'); type('改过的甲的话'); key('Escape'); open('zh-CN', undefined, 'Mumi', 'm'); assert.equal(field.value, '', 'one written to Gene does not stay for Mumi'); open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '');
  type('删角色前'); cast('g', ['g']); open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '删角色前');
  cast('m', ['g', 'm']);
  assert.equal(field.value, '', 'another character: emptied at once');
  open('zh-CN', undefined, 'Mumi', 'm');
  type('第一句'); key('Enter'); type('第一句后半句');
  finish(); await sent;
  open('zh-CN', undefined, 'Mumi', 'm');
  assert.equal(field.value, '后半句');
  assert.deepEqual(told.filter(row => Array.isArray(row) && row[0] === 'submit'), [['submit', '第一句']]);
  for (const replace of [() => type(''), () => key('Escape'), () => type('别的内容')]) {
    type('前缀'); key('Enter'); replace(); type('前缀新稿'); await sent;
    open('zh-CN', undefined, 'Mumi', 'm'); assert.equal(field.value, '前缀新稿');
  }
  type('前缀'); key('Enter'); open('zh-CN', undefined, 'Gene', 'g'); type('前缀给甲');
  open('zh-CN', undefined, 'Mumi', 'm'); await sent;
  open('zh-CN', undefined, 'Gene', 'g'); assert.equal(field.value, '前缀给甲');
  assert.deepEqual(written, [], 'never written to storage');
  assert.doesNotMatch(JSON.stringify(told), /半句|还在拼|删角色前/, 'the host is never told the words of a line that was not sent');
});
