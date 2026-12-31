// Windows high contrast shows on from off, and a panel that redraws itself keeps the keyboard on the control just pressed
// (docs/claude/2026-12-26-small-after-package.md). The app's own stylesheets and panel in headless Edge (skips when no browser starts).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';
/** Set to a folder to keep the pictures this test takes. */
const pictures = process.env.SOFT_HEARTS_PICTURES;

async function bundle() {
  const result = await build({
    stdin: { contents: "import '../src/foundation/theme.css'; import '../src/settings/style.css'; import '../src/memory/user-profile-panel.css';"
      + " import { UserProfilePanel } from '../src/memory/UserProfilePanel'; import { keepFocus } from '../src/foundation/keep-focus'; Object.assign(window, { UserProfilePanel, keepFocus });",
    resolveDir: tests, loader: 'ts', sourcefile: 'keep-focus-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-keep-focus'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}
const code = browser ? await bundle() : null;

async function open({ width = 400, height = 560, forced = false, theme = 'light', markup = '' } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.emulateMedia({ forcedColors: forced ? 'active' : 'none', colorScheme: theme });
  await page.setContent(`<!doctype html><html lang="zh-CN" data-theme="${theme}"><head><meta charset="utf-8"><style>${code.css}</style></head><body>${markup}</body></html>`);
  await page.addScriptTag({ content: code.js });
  return page;
}
const keep = async (page, name) => { if (pictures) { mkdirSync(pictures, { recursive: true }); writeFileSync(path.join(pictures, `${name}.png`), await page.screenshot()); } };

const switches = '<div style="padding:20px;width:260px"><label class="toggle-row"><span><strong>语音输入</strong></span><input id="off" type="checkbox" role="switch"></label>'
  + '<label class="toggle-row"><span><strong>屏幕共享</strong></span><input id="on" type="checkbox" role="switch" checked></label>'
  + '<div class="composer-wrap"><form><textarea id="say">想说的话</textarea></form></div></div>';

for (const theme of ['light', 'dark']) for (const forced of [false, true]) {
  test(`a switch that is on looks different from one that is off (${theme}${forced ? ', high contrast' : ''})`, { skip }, async () => {
    const page = await open({ markup: switches, forced, theme, width: 300, height: 240 });
    try {
      await keep(page, `switches-${theme}${forced ? '-forced' : ''}`);
      const [off, on] = [await page.locator('#off').screenshot(), await page.locator('#on').screenshot()];
      assert.ok(!off.equals(on), 'on and off are drawn the same');
    } finally { await page.close(); }
  });
}

test('in high contrast a field with the keyboard on it has a ring', { skip }, async () => {
  const page = await open({ markup: switches, forced: true, width: 300, height: 240 });
  try {
    await page.locator('#say').focus();
    assert.equal(await page.locator('#say').evaluate(field => getComputedStyle(field.form).outlineStyle), 'solid');
  } finally { await page.close(); }
});

/** The small window's profile page over a host that answers a moment later, as the real one does. */
async function profile(page) {
  await page.evaluate(() => {
    let view = { scopeId: 'A', generation: 1, revision: 0, enabled: false, entries: [] };
    const api = { onUserProfileChanged: () => () => {}, getUserProfile: async () => view,
      setUserProfileEnabled: async request => { await new Promise(done => setTimeout(done, 60)); view = { ...view, enabled: request.enabled, generation: view.generation + 1 }; return view; } };
    const panel = document.getElementById('user-profile-panel'), trigger = document.getElementById('trigger');
    window.keepFocus(document);
    new window.UserProfilePanel(panel, trigger, api, () => {}).open();
  });
  await page.locator('#user-profile-panel input[type="checkbox"]').waitFor();
}
const bare = '<button id="trigger">画像</button><input id="elsewhere"><section id="user-profile-panel" class="user-profile-panel" hidden></section>';
const where = () => {
  const box = document.querySelector('#user-profile-panel input[type="checkbox"]'), at = box.getBoundingClientRect();
  return { focused: document.activeElement === box, checked: box.checked, seen: document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2) === box };
};

for (const width of [400, 320]) {
  test(`the profile switch keeps the keyboard and stays in sight after it is pressed (${width} wide)`, { skip }, async () => {
    const page = await open({ markup: bare, width, height: width === 400 ? 300 : 330 });
    try {
      await profile(page);
      await page.locator('#user-profile-panel input[type="checkbox"]').focus();
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.querySelector('#user-profile-panel [role="status"]').textContent !== '');
      await keep(page, `profile-${width}`);
      assert.deepEqual(await page.evaluate(where), { focused: true, checked: true, seen: true });
      await page.keyboard.press('Space');
      await page.waitForFunction(() => !document.querySelector('#user-profile-panel input[type="checkbox"]').checked && !document.querySelector('#user-profile-panel input[type="checkbox"]').disabled);
      assert.equal((await page.evaluate(where)).focused, true, 'a second press reaches the same switch');
    } finally { await page.close(); }
  });
}

test('somebody who went elsewhere while it saved is left there', { skip }, async () => {
  const page = await open({ markup: bare });
  try {
    await profile(page);
    await page.locator('#user-profile-panel input[type="checkbox"]').focus();
    await page.keyboard.press('Space');
    await page.locator('#elsewhere').focus(); // by the keyboard: no click to go by
    await page.waitForFunction(() => document.querySelector('#user-profile-panel [role="status"]').textContent !== '');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'elsewhere');
  } finally { await page.close(); }
});
