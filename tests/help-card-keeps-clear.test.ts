/**
 * docs/claude/2026-12-26-help-card-layout.md: over the full screen her reply bubble keeps out from under the help card (the card is a window above
 * everything). The host says where the card stands, the full-screen page moves only the bubble. The bubble is laid out in a real page with the
 * styles of src/unbound/index.html (headless Edge or Playwright's Chromium; skips when neither starts).
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';
import { HelpCardSurface } from '../electron/unbound/help-card-surface';
import { placeBubbleClear } from '../shared/unbound/bubble-clear';
import { placeBubble } from '../shared/unbound/typing';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';
type Box = { x: number; y: number; width: number; height: number };
const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('a bubble the card does not reach stands where it always did', () => {
  const head = { x: 700, y: 500, r: 60 }, size = { width: 340, height: 120 }, win = { width: 1920, height: 1080 };
  const { side: _side, ...was } = placeBubble(head, size, win);
  assert.deepEqual(placeBubbleClear(head, size, win, { x: 1524, y: 24, width: 372, height: 500 }), was);
  assert.deepEqual(placeBubbleClear(head, size, win, null), was);
});

test('a tall screen (540×912): out from under the card, inside the window, never over her face while there is room', () => {
  const win = { width: 540, height: 912 }, head = { x: 280, y: 420, r: 105 }, size = { width: 340, height: 140 };
  const card = { x: 24, y: 24, width: 324, height: 440 };
  assert.ok(meets({ ...placeBubble(head, size, win), ...size }, card), 'the case: it was under the card');
  const spot = placeBubbleClear(head, size, win, card);
  assert.equal(spot.room, undefined);
  assert.ok(!meets({ ...spot, ...size }, card));
  assert.ok(spot.x >= 0 && spot.y >= 0 && spot.x + size.width <= win.width && spot.y + size.height <= win.height);
  assert.ok(spot.y >= head.y + head.r, 'under her chin');
});

test('the card nearly fills a narrow screen: the bubble takes what is left beside or under it', () => {
  const win = { width: 540, height: 912 }, head = { x: 280, y: 420, r: 105 }, size = { width: 340, height: 140 };
  const card = { x: 24, y: 24, width: 324, height: 864 };
  const spot = placeBubbleClear(head, size, win, card);
  assert.ok(spot.room && spot.room.width >= 96 && spot.room.height >= 40);
  assert.ok(!meets({ x: spot.x, y: spot.y, ...spot.room }, card));
  assert.ok(spot.x >= 0 && spot.x + spot.room.width <= win.width && spot.y >= 0 && spot.y + spot.room.height <= win.height);
});

test('the host tells her page where the card stands, in her window\'s own pixels, and that it is gone', async () => {
  const told: (Box | null)[] = [], shown: Box[] = [];
  const area = { x: 1920, y: 0, width: 540, height: 912 };
  const surface = new HelpCardSurface({ view: { show: rect => shown.push(rect), resize: rect => shown.push(rect), destroy: () => {} }, area: () => area,
    askHead: async () => ({ x: 280, y: 420, r: 105 }), tellCard: card => told.push(card) });
  await surface.set({ open: true, id: 'card-1', region: 'US' }, true);
  assert.deepEqual(told.at(-1), { ...shown.at(-1)!, x: shown.at(-1)!.x - 1920 });
  surface.drawn('card-1', 700);
  assert.equal(told.at(-1)!.height, 700);
  await surface.set({ open: false, id: 'card-1', region: 'US' }, false);
  assert.equal(told.at(-1), null);
});

test('the bubble on the page: her words are in sight, not under the card', { skip }, async () => {
  const styles = /<style>([\s\S]*?)<\/style>/u.exec(readFileSync(path.join(tests, '../src/unbound/index.html'), 'utf8'))![1]!;
  const out = await build({ stdin: { contents: `import '../src/foundation/theme.css'; import { ReplyBubble } from '../src/unbound/bubbles';
    (window as any).unbound = { onTyping: (run: unknown) => { (window as any).hear = run; return () => {}; } };
    (window as any).bubble = new ReplyBubble(document.body);`, resolveDir: tests, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-bubble-clear'), logLevel: 'silent',
    // The page's brain part as the bubble uses it (the whole part would pull the stage and its physics in).
    plugins: [{ name: 'dots-only', setup: b => { b.onResolve({ filter: /^\.\.\/brain$/ }, () => ({ path: path.join(tests, '../shared/brain/reply-waiting-presentation.ts') })); } }] });
  const file = (extension: string) => out.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  const page = await browser!.newPage({ viewport: { width: 540, height: 912 } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${file('.css')}${styles}</style></head><body></body></html>`);
    await page.addScriptTag({ content: file('.js') });
    const at = (card: Box | null, text = '') => page.evaluate(([card, text]) => {
      const bubble = (window as any).bubble;
      if (text) bubble.receive({ id: 'r1', type: 'delta', text });
      (window as any).hear({ type: 'card', rect: card }); // as the host sends it
      bubble.place({ x: 280, y: 420, r: 105 }, { width: 540, height: 912 }, true);
      const box = document.querySelector('.unbound-bubble')!.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    }, [card, text] as const);
    const free = await at(null, '我在呢，今天想和你多待一会儿，你慢慢说，我听着。'.repeat(2));
    const card = { x: 24, y: 24, width: 324, height: 440 };
    assert.ok(meets(free, card), 'the case: it was under the card');
    const moved = await at(card);
    assert.ok(!meets(moved, card) && moved.y + moved.height <= 912 && moved.x >= 0 && moved.x + moved.width <= 540);
    const full = { x: 24, y: 24, width: 324, height: 864 }, narrow = await at(full);
    assert.ok(!meets(narrow, full) && narrow.width >= 96 && narrow.height >= 40 && narrow.x + narrow.width <= 540);
    const more = await at(full, '再说一句给你听。');
    assert.ok(!meets(more, full), 'it stays out as her words stream in');
    const back = await at(null);
    assert.ok(back.width > narrow.width + 100, 'and it is itself again once the card is gone');
  } finally { await page.close(); }
});
