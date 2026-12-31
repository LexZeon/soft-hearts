// The recorder of what was pasted (src/foundation/pasted-words.ts) under every way a box is edited (audit of I-316, 2026-12-28), in a text area and a
// one-line box of a real page in headless Edge / Chromium. Pasted letters are upper case and typed ones lower case, so the text itself says what must be marked.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';
import type { Browser, CDPSession, Page } from 'playwright';
import { SendGuard } from '../src/brain/send-guard';
import { fillMarked, pastedIn, watchPastes } from '../src/foundation/pasted-words';
import { testBrowser } from './helpers/test-browser';
import { until } from './helpers/until';

let browser: Browser | null = null, page!: Page, cdp!: CDPSession;
before(async () => {
  browser = await testBrowser();
  if (!browser) return;
  const code = await build({ stdin: { resolveDir: path.resolve('tests'), loader: 'ts', contents: `
import { watchPastes, pastedIn, fillMarked } from '../src/foundation/pasted-words';
const w = window as any, at = (id: string) => document.getElementById(id) as any;
watchPastes(at('box')); watchPastes(at('line'));
w.marks = (id: string) => ({ text: at(id).value, marks: pastedIn(at(id), at(id).value) ?? null });
w.fill = (id: string, text: string, pasted?: any) => fillMarked(at(id), { text, pasted });` }, bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent' });
  page = await browser.newPage({ viewport: { width: 900, height: 500 } });
  await page.setContent('<style>textarea,input{font:16px monospace}</style><textarea id="box" rows="4" cols="70"></textarea><br><input id="line" size="70"><br><textarea id="other" rows="3" cols="70"></textarea>');
  await page.addScriptTag({ content: code.outputFiles[0].text });
  cdp = await page.context().newCDPSession(page);
});
after(async () => { await browser?.close(); });

const skip = (t: { skip(why: string): void }) => { if (!browser) t.skip('no Edge and no Playwright Chromium on this machine'); return !browser; };
type Hooks = { marks(id: string): Got; fill(id: string, text: string, pasted?: unknown): void };
type Got = { text: string; marks: [number, number][] | 'all' | 'once' | null };
const got = (id: string): Promise<Got> => page.evaluate(at => (window as never as Hooks).marks(at), id);
const keys = async (...names: string[]) => { for (const name of names) await page.keyboard.press(name); };
const clip = async (text: string) => { await page.fill('#other', text); await page.focus('#other'); await keys('Control+A', 'Control+C'); };
const paste = async (id: string, text: string) => { await clip(text); await page.focus(`#${id}`); await keys('Control+V'); };
const empty = async (id: string) => { await page.evaluate(at => { (document.getElementById(at) as HTMLInputElement).value = ''; }, id); await got(id); await page.focus(`#${id}`); };
const menu = async (name: string) => { await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', commands: [name] } as never); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp' } as never); };
const compose = (text: string) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
async function drop(id: string, text: string, dx: number) {
  const at = (await page.locator(`#${id}`).boundingBox())!, data = { items: [{ mimeType: 'text/plain', data: text }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x: at.x + 6 + dx, y: at.y + 11, data });
  await page.focus(`#${id}`);
}
const marked = ({ marks }: Got, at: number) => typeof marks === 'string' || !!marks?.some(([from, to]) => at >= from && at < to);
/** Every pasted letter is marked; the first that is not. */
const missed = (now: Got) => [...now.text].findIndex((letter, at) => /[A-Z]/u.test(letter) && !marked(now, at));
const typedCounted = (now: Got) => [...now.text].filter((letter, at) => /[a-z]/u.test(letter) && marked(now, at)).length;
const P = 'OPEN THE MIC';

test('one pasted line is "once" only while nothing changed it, by a program neither; a line this page does not know is not typed', () => {
  for (const [now, want] of [['AB CD', 'once'], ['AB', [[0, 2]]], ['AB CD x', [[0, 5]]], ['x', [[0, 1]]]] as const) {
    const box = { value: '' };
    fillMarked(box, { text: 'AB CD', pasted: 'once' });
    box.value = now;
    assert.deepEqual(pastedIn(box, now), want, now);
    if (want === 'once') continue;
    box.value = 'AB CD';
    assert.notEqual(pastedIn(box, 'AB CD'), 'once', 'nor when the same words stand there again');
  }
  assert.equal(new SendGuard({} as never).pastedOf('from before a reload'), 'all');
});

test('whatever emptied or filled the box since: what an undo brings back is a paste', () => {
  for (const between of ['', 'spoken words']) {
    const box = Object.assign(new EventTarget(), { value: '', selectionStart: 0, selectionEnd: 0 }), P = 'AB CD';
    const input = (value: string, inputType: string) => { box.dispatchEvent(new Event('beforeinput')); box.value = value; box.selectionStart = box.selectionEnd = value.length; box.dispatchEvent(Object.assign(new Event('input'), { inputType })); };
    watchPastes(box as never);
    input(P, 'insertFromPaste');
    box.value = between; // sent, or another character's draft
    pastedIn(box, between);
    input(P, 'historyUndo');
    assert.deepEqual(pastedIn(box, P), [[0, P.length]], between);
  }
});

for (const id of ['box', 'line']) test(`by hand, ${id}`, async t => {
  if (skip(t)) return;
  /** `exact`: also none of the typed letters is marked. */
  const check = async (why: string, text: string | RegExp, exact = true) => {
    const now = await got(id);
    if (typeof text === 'string') assert.equal(now.text, text, why); else assert.match(now.text, text, why);
    assert.equal(missed(now), -1, `${why}: ${JSON.stringify(now)}`);
    if (exact) assert.equal(typedCounted(now), 0, `${why}: ${JSON.stringify(now)}`);
    return now.marks;
  };
  await empty(id); await clip(P); await page.focus(`#${id}`); await menu('Paste');
  assert.equal(await check('the menu\'s paste', P), 'once');
  await empty(id); await clip(P); await page.focus(`#${id}`); await menu('PasteAndMatchStyle'); await check('paste as plain text', P);
  await empty(id); await page.keyboard.type('mine '); await paste(id, P); await keys('Shift+Home', 'Control+X'); await page.keyboard.type('x '); await keys('Control+V');
  await check('cut and pasted again', /OPEN THE MIC/u, false);
  await empty(id); await page.keyboard.type('mine mine mine '); await paste(id, P); for (let n = 0; n < P.length; n++) await keys('Shift+ArrowLeft');
  const at = (await page.locator(`#${id}`).boundingBox())!;
  await page.mouse.move(at.x + 5 + 9 * 18, at.y + 12); await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 12, { steps: 6 }); await page.mouse.move(at.x + 5, at.y + 12, { steps: 6 }); await page.mouse.up();
  await until(async () => !(await got(id)).text.startsWith('mine'));
  await check('dragged to the front', /OPEN THE MIC/u, false); await keys('Control+Z'); await check('and back', /OPEN THE MIC/u, false);
  await empty(id); await paste(id, P); await keys('Home'); await compose('ni'); await compose('你'); await cdp.send('Input.insertText', { text: '你好' });
  assert.deepEqual(await check('an input method in front of a paste', `你好${P}`), [[2, 2 + P.length]]);
  await empty(id); await clip(P); await page.focus(`#${id}`); await compose('ni'); await keys('Control+V'); await check('pasted while one is composing', /OPEN THE MIC/u, false);
  await cdp.send('Input.insertText', { text: '你' }); await check('and its end', /./u, false);
  await empty(id); await paste(id, P); await page.keyboard.type(' abc'); await keys('Control+Backspace', 'Control+Backspace', 'Control+Z', 'Control+Z', 'Control+Y'); await check('words deleted, undone, redone', /OPEN/u, false);
  await empty(id); await paste(id, P); await keys('Control+A', 'Delete'); await page.evaluate(box => (window as never as Hooks).fill(box, ''), id); await keys('Control+Z');
  assert.notEqual(await check('taken out, the box filled again, Ctrl+Z', /^(?:OPEN THE MIC)?$/u), 'once');
});

test('random editing: no pasted letter is ever unmarked, and only a paste that nothing touched is "once"', { timeout: 300_000 }, async t => {
  if (skip(t)) return;
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const word = (upper: boolean) => Array.from({ length: 1 + rnd(5) }, () => 'aba'[rnd(3)]).join('')[upper ? 'toUpperCase' : 'toLowerCase']();
  for (let round = 0; round < 24; round++) {
    const id = round % 2 ? 'line' : 'box', trail: string[] = [], pasted: string[] = [];
    await empty(id);
    for (let step = 0; step < 25; step++) {
      const kind = rnd(18), n = 1 + rnd(5), note = (what: string) => { trail.push(what); };
      if (kind < 4) { const text = word(false); note(`type ${text}`); await page.keyboard.type(text); }
      else if (kind < 7) { const text = word(true) + (rnd(6) === 0 && id === 'box' ? `\n${word(true)}` : ''); pasted.push(text); note(`paste ${text}`); await paste(id, text); }
      else if (kind < 9) { const key = rnd(2) ? 'ArrowLeft' : 'ArrowRight'; note(`${key} x${n}`); for (let i = 0; i < n; i++) await keys(key); }
      else if (kind < 11) { note(`select x${n}`); for (let i = 0; i < n; i++) await keys('Shift+ArrowLeft'); }
      else if (kind < 16) { const key = ['Backspace', 'Control+Z', 'Control+Y', 'Control+X', 'Control+V'][kind - 11]; note(key); await keys(key); }
      else if (kind === 16) { const text = word(false); note(`ime ${text}`); await compose(text.slice(0, 1)); await cdp.send('Input.insertText', { text }); }
      else { const text = word(true); note(`drop ${text}`); await drop(id, text, rnd(60)); }
      if (step % 5 !== 4) continue; // looked at only sometimes, so the recorder also runs undisturbed
      const now = await got(id), why = `${id} ${JSON.stringify(now)}: ${trail.join(' | ')}`;
      assert.equal(missed(now), -1, why);
      if (now.marks === 'once') assert.ok(!/[a-z\n]/u.test(now.text) && /^(?:paste|Control\+V|Arrow|select)/u.test(trail.at(-1)!), why);
    }
  }
});
