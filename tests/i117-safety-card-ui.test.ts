// I-117 the safety card as a window shows it (src/safety/SafetyCard.ts with its CSS), laid out in headless Edge or Playwright's Chromium
// with fake ports. Skips only when neither browser can start (as tests/capability-coverage.test.ts).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

const ENTRY = `
import '../src/safety/safety-card.css';
import { SafetyCard, mountCrisisRegionSelect } from '../src/safety/SafetyCard';
type Kind = ConstructorParameters<typeof SafetyCard>[2];
const w = window as any;
w.answers = []; w.saved = []; w.drawn = [];
let listener: ((view: unknown) => void) | null = null;
w.push = (view: unknown) => listener?.(view);
w.mountCard = (kind: Kind, initial: unknown) => new SafetyCard(document, {
  changed: callback => { listener = callback; return () => { listener = null; }; },
  get: async () => initial as any,
  answer: async value => { w.answers.push(value); return { open: false, id: value.id, region: 'US' }; },
  drawn: id => { w.drawn.push(id); },
}, kind);
w.mountSelect = () => mountCrisisRegionSelect(document.getElementById('crisis-region') as HTMLSelectElement, { set: value => w.saved.push(value), guess: () => 'CA' });
`;

async function page() {
  const result = await build({ stdin: { contents: ENTRY, resolveDir: tests, loader: 'ts', sourcefile: 'i117-card-entry.ts' }, bundle: true, write: false, format: 'iife',
    platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-i117-card'), logLevel: 'silent' });
  const file = (extension: string) => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  const view = await browser!.newPage({ viewport: { width: 420, height: 640 } });
  await view.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${file('.css')}</style></head><body>
    <div class="pet-chat"><textarea id="chat-input"></textarea></div>
    <select id="crisis-region"><option value="auto">自动（按系统时区猜）</option><option value="US">美国</option><option value="CA">加拿大</option></select></body></html>`);
  await view.addScriptTag({ content: file('.js') });
  return view;
}

test('in her small window it stands at her feet: her face and her hands stay in sight (I-313), its buttons and the typing line too', { skip }, async () => {
  const view = await page();
  try {
    for (const [width, height] of [[400, 560], [420, 640], [320, 480]] as const) {
      await view.setViewportSize({ width, height }); await view.evaluate(() => { document.body.innerHTML = ''; (window as any).mountCard('pet', { open: true, id: 'card-1', region: 'US' }); }); // no-pet-ok: the window's own name in the card's mount
      const box = (await view.locator('.safety-card').boundingBox())!, safe = (await view.locator('.safety-card-safe').boundingBox())!;
      assert.ok(height - (box.y + box.height) >= 90, `${height}: the typing line is free`); assert.ok(safe.y + safe.height <= box.y + box.height, `${height}: its buttons are on it`);
      if (height >= 560) assert.ok(box.y > 0.33 * height, `${height}: the card begins at ${Math.round(box.y)}`);
    }
  } finally { await view.close(); }
});
test('the card: shown on open, the region first and large, others folded, no 12356 outside the mainland; buttons answer and remove it', { skip }, async () => {
  const view = await page();
  try {
    await view.evaluate(() => (window as any).mountCard('pet', { open: false, id: '', region: 'other' }));
    assert.equal(await view.locator('[data-safety-card]').count(), 0, 'nothing before a clear sign');
    await view.evaluate(() => (window as any).push({ open: true, id: 'card-1', region: 'US' }));
    const card = view.locator('[data-safety-card]');
    assert.equal(await card.count(), 1);
    assert.equal(await card.getAttribute('data-safety-card'), 'US');
    assert.ok(await card.evaluate(node => node.classList.contains('in-pet')));
    assert.equal(await card.locator('.safety-card-line.is-primary .safety-card-number').textContent(), '988');
    assert.equal(await card.locator('.safety-card-sentence').textContent(), '如果你现在很难受，这里有能在现实里接住你的人。');
    assert.equal(await card.locator('details.safety-card-others').getAttribute('open'), null, 'the other regions start folded');
    const text = await card.textContent() ?? '';
    assert.ok(!text.includes('12356'), 'mainland line never outside the mainland');
    assert.ok(text.includes('9-8-8') && text.includes('1925') && text.includes('18111'));
    // Not modal: the chat input under it still takes focus and text.
    await view.locator('#chat-input').fill('还在');
    assert.equal(await view.locator('#chat-input').inputValue(), '还在');
    await card.locator('[data-safety-card-answer=safe]').click();
    assert.equal(await view.locator('[data-safety-card]').count(), 0);
    assert.deepEqual(await view.evaluate(() => (window as any).answers), [{ id: 'card-1', answer: 'safe' }]);
    // Another window answered: the host says closed, the card goes; an older card's close never closes a newer one.
    await view.evaluate(() => (window as any).push({ open: true, id: 'card-3', region: 'CN' }));
    assert.equal(await view.locator('.safety-card-line.is-primary .safety-card-number').textContent(), '12356');
    await view.evaluate(() => (window as any).push({ open: false, id: 'card-2', region: 'CN' }));
    assert.equal(await view.locator('[data-safety-card]').count(), 1);
    await view.evaluate(() => (window as any).push({ open: false, id: 'card-3', region: 'CN' }));
    assert.equal(await view.locator('[data-safety-card]').count(), 0);
    // Unknown region: only the local emergency number first.
    await view.evaluate(() => (window as any).push({ open: true, id: 'card-4', region: 'other' }));
    assert.equal(await view.locator('.safety-card-line.is-primary .safety-card-number').textContent(), '当地的紧急电话');
    await view.locator('[data-safety-card-answer=close]').click();
    assert.deepEqual((await view.evaluate(() => (window as any).answers)).at(-1), { id: 'card-4', answer: 'close' });
    // A malformed view is ignored.
    await view.evaluate(() => (window as any).push({ open: true, id: 'card-5', region: 'XX' }));
    assert.equal(await view.locator('[data-safety-card]').count(), 0);
  } finally { await view.close(); }
});

test('a window that opens while the card is up shows it at once (getSafetyCard); the settings select names the guess and saves', { skip }, async () => {
  const view = await page();
  try {
    await view.evaluate(() => (window as any).mountCard('controls', { open: true, id: 'card-7', region: 'HK' }));
    await view.waitForSelector('[data-safety-card]');
    assert.ok(await view.locator('[data-safety-card]').evaluate(node => node.classList.contains('in-controls')));
    assert.equal(await view.locator('.safety-card-line.is-primary .safety-card-number').textContent(), '18111');
    await view.evaluate(() => (window as any).mountSelect());
    assert.equal(await view.locator('#crisis-region option[value=auto]').textContent(), '自动（按系统时区猜：加拿大）');
    await view.selectOption('#crisis-region', 'US');
    assert.deepEqual(await view.evaluate(() => (window as any).saved), ['US']);
  } finally { await view.close(); }
});

test('2026-12-26 a screen reader is told: an empty live region stands in the page first and is filled when the card comes; no focus is taken', { skip }, async () => {
  const view = await page();
  try {
    await view.evaluate(() => { (window as any).mountCard('pet', { open: false, id: '', region: 'other' }); document.getElementById('chat-input')!.focus(); (window as any).region = document.querySelector('[role=status][aria-live=polite]'); });
    assert.equal(await view.evaluate(() => (window as any).region?.textContent), '', 'there before the card, and empty');
    await view.evaluate(() => (window as any).push({ open: true, id: 'card-1', region: 'US' }));
    const said = await view.evaluate(() => { const region = (window as any).region as HTMLElement; return region.isConnected ? region.textContent : null; });
    assert.ok(said?.includes('如果你现在很难受，这里有能在现实里接住你的人。') && said.includes('988'), `${said}`);
    assert.equal(await view.locator('.safety-card[aria-live], .safety-card [aria-live]').count(), 0, 'read once, not twice');
    assert.equal(await view.evaluate(() => document.activeElement?.id), 'chat-input');
    const box = await view.locator('.safety-card-voice').boundingBox();
    assert.ok(box && box.width <= 1 && box.height <= 1, 'not drawn');
    await view.locator('[data-safety-card-answer=close]').click();
    assert.equal(await view.evaluate(() => (window as any).region.textContent), '');
    // The window says so once the card is drawn (she is told of it only then).
    // It is said on the second frame. As text: a function with a named one inside does not run in the page.
    const frames = () => view.evaluate('new Promise(done => { let left = 4; (function next() { if (left-- > 0) requestAnimationFrame(next); else done(); })(); })');
    await frames();
    await view.evaluate(() => { (window as any).drawn.length = 0; (window as any).push({ open: true, id: 'card-2', region: 'CN' }); });
    await frames();
    assert.deepEqual(await view.evaluate(() => (window as any).drawn), ['card-2']);
  } finally { await view.close(); }
});

test('关掉以后自己也找得到：设置里「看看这张卡」收着，点开就是同一张，换地区跟着换；不问主程序，也不算卡出来过', { skip }, async () => {
  const view = await page();
  try {
    await view.evaluate(() => { (window as any).mountCard('controls', { open: false, id: '', region: 'other' }); (window as any).mountSelect(); });
    view.setDefaultTimeout(60_000);
    const look = view.locator('[data-safety-card-look]'), card = look.locator('[data-safety-card]');
    assert.equal(await look.count(), 1, '设置里有一处能打开');
    assert.equal(await look.locator('> summary').textContent(), '看看这张卡');
    assert.equal(await card.count(), 0, '收着，自己不出来');
    await view.selectOption('#crisis-region', 'US'); assert.equal(await card.count(), 0, '收着时换地区，也不出来'); await view.selectOption('#crisis-region', 'auto');
    await look.locator('> summary').click(); await card.waitFor();
    assert.equal(await card.getAttribute('data-safety-card'), 'CA', '自动：按时区猜的那个');
    assert.equal(await card.locator('.safety-card-line.is-primary .safety-card-number').textContent(), '9-8-8');
    assert.equal(await card.locator('button').count(), 0, '只是看看，没有要答的按钮');
    assert.equal(await card.evaluate(node => getComputedStyle(node).position), 'static', '在页面里，不盖住别的');
    await view.selectOption('#crisis-region', 'US'); assert.equal(await card.count(), 1); assert.equal(await card.getAttribute('data-safety-card'), 'US');
    await look.locator('> summary').click(); await view.waitForFunction(() => !document.querySelector('[data-safety-card]'));
    assert.deepEqual(await view.evaluate(() => [(window as any).answers, (window as any).drawn]), [[], []], '主程序什么都没听到');
  } finally { await view.close(); }
});
