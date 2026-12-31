/**
 * The headless browser the page tests draw in: Edge, else Playwright's own Chromium, else null (the test then skips).
 *
 * Playwright gives up on a page after 30 s by default. Nothing in those tests measures speed, and on a starved machine a page that was fine went over it
 * (tests/home-panel.test.mjs first, tests/control-fit-layout.test.mjs on 2026-12-25). Every page made here waits as long as no starved machine needs; a
 * page that is really broken still fails on what the test asserts. tests/test-hygiene.test.ts keeps the tests from starting a browser of their own.
 */
import { chromium, type Browser } from 'playwright';

export const PAGE_BUDGET_MS = 300_000;

/** `scrollbars`: draw them as the app does. Playwright hides them, and one takes about 15 px of a small window's width from the words. */
export async function testBrowser({ scrollbars = false } = {}): Promise<Browser | null> {
  for (const options of [{ channel: 'msedge' }, {}]) {
    try { return patient(await chromium.launch({ ...options, headless: true, ...(scrollbars ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}), timeout: PAGE_BUDGET_MS })); } catch { /* try the next one */ }
  }
  return null;
}

function patient(browser: Browser): Browser {
  const newPage = browser.newPage.bind(browser), newContext = browser.newContext.bind(browser);
  browser.newPage = async options => { const page = await newPage(options); page.setDefaultTimeout(PAGE_BUDGET_MS); return page; };
  browser.newContext = async options => { const context = await newContext(options); context.setDefaultTimeout(PAGE_BUDGET_MS); return context; };
  return browser;
}
