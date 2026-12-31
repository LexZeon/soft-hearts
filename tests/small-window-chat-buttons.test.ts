// no-pet-ok-file: checks the small window's class names, which carry the old word
/**
 * docs/claude/2026-12-26-trial-fixes.md item 1: `.pet-chat button` (30x30, for send) must not squeeze the buttons her cards bring into the
 * small window. Real stylesheets in the real order.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { CARDS, smallChatPage } from './helpers/small-chat-page';

const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

const open = browser ? await smallChatPage(CARDS) : null;

/** Buttons her cards put in the bar: cut off (words wider or taller than the button) or sticking out of the window sideways. */
const BROKEN = () => [...document.querySelectorAll<HTMLButtonElement>('.pet-chat button')]
  .filter(button => !button.closest('form, #voice-action-slot'))
  .filter(button => { const box = button.getBoundingClientRect(); return button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1 || box.left < 0 || box.right > innerWidth + 0.5 || box.width <= 30; })
  .map(button => { const box = button.getBoundingClientRect(); return [button.textContent, button.scrollWidth, button.clientWidth, button.scrollHeight, button.clientHeight, Math.round(box.left), Math.round(box.right), Math.round(box.width)].join(' '); });
const count = () => [...document.querySelectorAll('.pet-chat button')].filter(button => !button.closest('form, #voice-action-slot')).length;

async function on(width: number, height: number, language: string, run: string, check: (page: Page) => Promise<void>) {
  const page = await open!(browser!, width, height, language);
  try { await page.evaluate(`window.language(${JSON.stringify(language)}); ${run}`); await check(page); } finally { await page.close(); }
}

for (const width of [200, 300, 500]) for (const language of ['zh-CN', 'en']) {
  test(`${width}px ${language}: take-me-there, folder cards, command choices and her offer keep their words`, { skip }, async () => {
    for (const run of ["window.takeMe('claude-assistant')", "window.takeMe('convert-character')", 'window.folderNote()', 'window.ownFolder()', 'window.commands()', 'window.offer()']) {
      await on(width, 700, language, run, async page => {
        assert.ok(await page.evaluate(count) > 0, run);
        assert.deepEqual(await page.evaluate(BROKEN), [], run);
      });
    }
  });
}

test('the take-me-there button in the small window wears what it wears in the control window', { skip }, async () => {
  await on(500, 700, 'zh-CN', "window.takeMe('claude-assistant')", async page => {
    const look = await page.evaluate(() => { const style = getComputedStyle(document.querySelector('.take-me-there__button')!); return [style.paddingLeft, style.borderTopWidth, style.backgroundColor === getComputedStyle(document.querySelector('#send-chat')!).backgroundColor]; });
    assert.deepEqual(look, ['14px', '1px', false]);
  });
});

