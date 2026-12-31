/**
 * docs/claude/2026-12-26-help-card-layout.md: the help card with "other regions" unfolded, laid out in headless Edge (or Playwright's Chromium;
 * skips when neither starts). Its two buttons stay in sight and the middle scrolls; in the control window it never covers the chat box or the
 * send button; its own window over the full screen is told the card's whole height; the two buttons take the page's font.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

async function bundle(contents: string) {
  const result = await build({ stdin: { contents, resolveDir: tests, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser',
    outdir: path.join(os.tmpdir(), 'soft-help-card-layout'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' } });
  const file = (extension: string) => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}
const CARD = `import '../src/safety/safety-card.css'; import { SafetyCard } from '../src/safety/SafetyCard';
  const w = window as any; w.mount = (kind: any) => { new SafetyCard(document, { changed: run => { w.push = run; return () => {}; },
  get: async () => ({ open: true, id: 'card-1', region: 'US' }), answer: async () => ({ open: false, id: 'card-1', region: 'US' }) }, kind); };`;
const app = browser ? await bundle(`import '../src/settings/style.css'; import { renderControls } from '../src/settings/layout'; (window as any).controls = renderControls; ${CARD}`) : null;
const help = browser ? await bundle(`import '../src/foundation/theme.css'; import '../src/safety/safety-card.css';
  const w = window as any; w.heights = []; w.helpCard = { onCard: (run: any) => { w.push = run; }, answer: async () => ({}), drawn: async (value: any) => { w.heights.push(value.height); } };
  w.load = async () => { await import('../src/unbound/help-card'); };`) : null;

/** What of these is in front at its own middle (so: in sight, and a click reaches it). */
const INSIGHT = (selectors: string[]) => selectors.map(selector => {
  const node = document.querySelector(selector)!, box = node.getBoundingClientRect(), at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return !!at && (at === node || node.contains(at));
});
const BUTTONS = ['[data-safety-card-answer=safe]', '[data-safety-card-answer=close]'];
const scrollsInside = () => [...document.querySelectorAll('.safety-card, .safety-card *')].some(node => node.scrollHeight > node.clientHeight + 4 && getComputedStyle(node).overflowY === 'auto');

async function open(width: number, height: number, markup: string, code: { js: string; css: string }, style = '') {
  const page = await browser!.newPage({ viewport: { width, height } });
  await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}${style}</style></head><body>${markup}</body></html>`);
  await page.addScriptTag({ content: code.js });
  return page;
}

test('her small window, other regions unfolded: both buttons stay in sight and the middle scrolls', { skip }, async () => {
  const page = await open(400, 560, '', app!);
  try {
    await page.evaluate(() => (window as any).mount('pet')); // no-pet-ok: the card's existing window kind
    await page.locator('.safety-card-others summary').click();
    assert.deepEqual(await page.evaluate(INSIGHT, BUTTONS), [true, true]);
    assert.ok(await page.evaluate(scrollsInside));
    assert.ok(await page.locator('.safety-card').evaluate(node => node.getBoundingClientRect().bottom <= innerHeight - 90), 'the input line under it stays free');
    // The other regions' last number can be scrolled to, and the buttons are still there.
    await page.locator('.safety-card-line').last().scrollIntoViewIfNeeded();
    assert.deepEqual(await page.evaluate(INSIGHT, [...BUTTONS, '.safety-card-others .safety-card-line:last-child .safety-card-number']), [true, true, true]);
  } finally { await page.close(); }
});

test('the control window: the unfolded card never covers the chat box or the send button, at the smallest size and after a resize', { skip }, async () => {
  const page = await open(1260, 850, '<div id="app"></div>', app!);
  try {
    await page.evaluate(() => { (window as any).controls(document.getElementById('app')); (window as any).mount('controls'); });
    await page.locator('.safety-card-others summary').waitFor();
    await page.evaluate(() => { document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === 'tab-chat')); });
    await page.locator('.safety-card-others summary').click();
    const clear = async (when: string) => {
      await page.waitForTimeout(100); // pause-ok: the resize observer answers after a frame
      assert.deepEqual(await page.evaluate(INSIGHT, ['#chat-input', '#send-chat', ...BUTTONS]), [true, true, true, true], when);
    };
    await clear('1260×850');
    await page.setViewportSize({ width: 960, height: 680 });
    await clear('960×680, the smallest');
    assert.ok(await page.locator('.safety-card').evaluate(node => node.getBoundingClientRect().height >= 300), 'and the first number is still readable');
    assert.deepEqual(await page.evaluate(INSIGHT, ['.safety-card-line.is-primary .safety-card-number']), [true]);
    // Another page of the control window has no composer: the card is as tall as the window allows again.
    await page.evaluate(() => { document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === 'tab-home')); });
    await page.waitForFunction(() => {
      const composer = document.getElementById('chat-input')?.closest('.composer-wrap');
      const card = document.querySelector<HTMLElement>('.safety-card');
      return composer?.getBoundingClientRect().height === 0 && card?.style.maxHeight === '';
    });
    const tall = await page.locator('.safety-card').evaluate(node => [node.getBoundingClientRect().height, node.style.maxHeight, document.querySelector('.composer-wrap')!.getBoundingClientRect().height]);
    assert.ok((tall[0] as number) > 560, JSON.stringify(tall));
  } finally { await page.close(); }
});

test('its window over the full screen: told the whole height, the buttons in sight when the window is shorter, in the page\'s font', { skip }, async () => {
  const style = /<style>([\s\S]*?)<\/style>/u.exec(readFileSync(path.join(tests, '../src/unbound/help-card.html'), 'utf8'))![1]!;
  const page = await open(324, 420, '', help!, style);
  try {
    await page.evaluate(async () => { await (window as any).load(); (window as any).push({ open: true, id: 'card-1', region: 'US' }, 'en'); });
    await page.waitForFunction(() => (window as any).heights.length);
    const folded = await page.evaluate(() => (window as any).heights.at(-1) as number);
    await page.locator('.safety-card-others summary').click();
    /** The height last told, once it fits (or after a while, for the assertion to say what it was). */
    const told = async (fits: string) => { await page.waitForFunction(fits, undefined, { timeout: 15_000 }).catch(() => {}); return page.evaluate(() => (window as any).heights.at(-1) as number); };
    const whole = await told('window.heights.at(-1) > ' + (folded + 150));
    assert.ok(whole > folded + 150, `the whole card though the window is only 420: ${folded} then ${whole}`);
    assert.deepEqual(await page.evaluate(INSIGHT, BUTTONS), [true, true]);
    const fonts = await page.evaluate(() => [getComputedStyle(document.body).fontFamily, ...[...document.querySelectorAll('.safety-card-actions button')].map(node => getComputedStyle(node).fontFamily)]);
    assert.deepEqual(fonts.slice(1), [fonts[0], fonts[0]]);
    // Narrow: no number and no button is cut.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.safety-card-number, .safety-card-actions button')].filter(node => {
      const box = node.getBoundingClientRect(); return box.width > 0 && (box.left < 0 || box.right > innerWidth || node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline');
    }).map(node => node.textContent)), []);
    await page.locator('.safety-card-others summary').click();
    assert.ok(await told('window.heights.at(-1) <= ' + folded) <= folded, 'folded again, the window is told so');
  } finally { await page.close(); }
});

test('the control window has a second composer (Claude tasks): the card ends above that one too', { skip }, async () => {
  const page = await open(960, 680, '<div id="app"></div>', app!);
  try {
    await page.evaluate(() => {
      (window as any).controls(document.getElementById('app'));
      document.body.insertAdjacentHTML('beforeend', '<div class="composer-wrap" style="position:fixed;right:24px;bottom:30px;width:300px;height:110px"><textarea id="task-input" style="width:100%;height:100%"></textarea></div>');
      (window as any).mount('controls');
    });
    await page.locator('.safety-card-others summary').click();
    await page.waitForTimeout(100); // pause-ok: the resize observer answers after a frame
    assert.deepEqual(await page.evaluate(INSIGHT, ['#task-input', ...BUTTONS]), [true, true, true]);
  } finally { await page.close(); }
});

test('its window as tall as it asked: nothing of the folded card is cut by a part of a pixel (a scrollbar with nothing to scroll)', { skip }, async () => {
  const style = /<style>([\s\S]*?)<\/style>/u.exec(readFileSync(path.join(tests, '../src/unbound/help-card.html'), 'utf8'))![1]!;
  for (const language of ['en', 'zh-CN']) {
    const page = await open(372, 420, '', help!, style);
    try {
      await page.evaluate(async lang => { await (window as any).load(); (window as any).push({ open: true, id: 'card-1', region: 'US' }, lang); }, language);
      await page.waitForFunction(() => (window as any).heights.length);
      await page.setViewportSize({ width: 372, height: await page.evaluate(() => (window as any).heights.at(-1) as number) });
      const [natural, room] = await page.locator('.safety-card').evaluate(node => {
        const room = innerHeight - 20; (node as HTMLElement).style.maxHeight = 'none';
        return [node.getBoundingClientRect().height, room];
      });
      assert.ok(natural! <= room!, `${language}: the card is ${natural} tall in ${room}`);
    } finally { await page.close(); }
  }
});

test('its own window over the full screen: answered, the card says nothing more of its height (its window is gone by then)', { skip }, async () => {
  const page = await open(372, 420, '', help!);
  try {
    await page.evaluate(async () => { await (window as any).load(); (window as any).push({ open: true, id: 'card-1', region: 'US' }, 'zh-CN'); });
    await page.waitForFunction(() => (window as any).heights.length);
    await page.evaluate(() => { (window as any).heights.length = 0; });
    await page.locator('[data-safety-card-answer=safe]').click();
    await page.evaluate("new Promise(done => { let left = 6; const next = () => { if (left-- > 0) requestAnimationFrame(next); else done(); }; next(); })");
    assert.equal(await page.locator('.safety-card').count(), 0);
    assert.deepEqual(await page.evaluate(() => (window as any).heights), []);
  } finally { await page.close(); }
});
