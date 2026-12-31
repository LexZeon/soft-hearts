// A page that opens by itself shows no focus edge at the chat; one opened with the keyboard does (src/foundation/focus-opened.ts).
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

const result = await build({
  stdin: { contents: "import '../src/settings/style.css'; import '../src/settings/chat-buttons.css'; import { renderControls } from '../src/settings/layout'; import { focusOpened } from '../src/foundation/focus-opened'; Object.assign(window, { renderControls, focusOpened });",
    resolveDir: tests, loader: 'ts', sourcefile: 'focus-opened-entry.ts' },
  bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-focus-opened'), logLevel: 'silent',
  loader: { '.svg': 'text', '.png': 'dataurl' },
});
const text = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';

/** The page runs its own script: what Playwright evaluates in a page counts for the browser as the user having touched it. */
const SCRIPT = `renderControls(document.getElementById('app'));
document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === 'tab-chat'));
const messages = document.getElementById('messages');
messages.tabIndex = -1;
const open = () => {
  const untouched = !navigator.userActivation.hasBeenActive;
  focusOpened(messages);
  const style = getComputedStyle(messages);
  window.seen = { untouched, focused: document.activeElement === messages, frame: style.outlineStyle !== 'none', edge: style.boxShadow !== 'none' };
};
if (location.hash === '#by-itself') open();
else for (const kind of ['keyup', 'click']) addEventListener(kind, open);`;
const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>:root { --sh-accent: #b93a45; } ${text('.css')}</style></head><body><div id="app"></div><script>${text('.js').replaceAll('</script', '<\\/script')}</script><script>${SCRIPT}</script></body></html>`;

/** The chat page as it opens: what is seen around its messages. `touch`: the user's key or click that opens it; none: it opens by itself. */
async function opened(touch) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  try {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML }));
    await page.goto(`http://control.test/${touch ? '' : '#by-itself'}`);
    await touch?.(page);
    return await page.evaluate(() => window.seen);
  } finally { await page.close(); }
}

test('the chat opens by itself: it has the focus, and nothing is drawn around it', { skip }, async () => {
  assert.deepEqual(await opened(), { untouched: true, focused: true, frame: false, edge: false });
});

test('opened with the keyboard: an edge at the messages, no frame', { skip }, async () => {
  assert.deepEqual(await opened(page => page.keyboard.press('Tab')), { untouched: false, focused: true, frame: false, edge: true });
});

test('opened with a click in the menu: nothing is drawn', { skip }, async () => {
  assert.deepEqual(await opened(page => page.click('.panel-nav-item >> visible=true >> nth=0')), { untouched: false, focused: true, frame: false, edge: false });
});
