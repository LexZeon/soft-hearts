/**
 * The settings pages' small faults (docs/claude/2026-12-25-more-a11y.md): a slider a screen reader can name, the two English boxes at
 * 12px in the smallest window, nothing wider than a narrow column, and a model path that shows its file name but not who the user is.
 * The browser checks skip only when neither Edge nor Playwright's Chromium can start.
 */
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';
import { maskHome, shortPath, showPath } from '../src/foundation/path-words';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

async function bundle(contents: string) {
  const result = await build({
    stdin: { contents, resolveDir: tests, loader: 'ts', sourcefile: 'settings-small-faults-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-settings-small'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = (extension: string) => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}

async function lay<T>(code: { js: string; css: string }, width: number, run: () => T, before?: () => void): Promise<Awaited<T>> {
  const page = await browser!.newPage({ viewport: { width, height: 850 } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code.js });
    if (before) await page.evaluate(before);
    return await page.evaluate(run) as Awaited<T>;
  } finally { await page.close(); }
}

/** Sliders with nothing to call them: no name of their own, and no <label> that reaches them (an <output> ahead of them takes the label). */
const unnamed = () => [...document.querySelectorAll<HTMLInputElement>('input[type="range"]')]
  .filter(input => !input.getAttribute('aria-label')?.trim() && !input.labels?.length).map(input => input.id);

test('every slider of the settings form has a name a screen reader can read', { skip }, async () => {
  const code = await bundle("import { renderControls } from '../src/settings/layout'; window.renderControls = renderControls;");
  const found = await lay(code, 1260, () => ({ all: document.querySelectorAll('input[type="range"]').length,
    bare: [...document.querySelectorAll<HTMLInputElement>('input[type="range"]')].filter(input => !input.getAttribute('aria-label')?.trim() && !input.labels?.length).map(input => input.id) }),
  () => (window as any).renderControls(document.getElementById('app')));
  assert.ok(found.all >= 7, `${found.all} sliders`);
  assert.deepEqual(found.bare, []);
});

test('every slider of 「软软的」 has a name of its own, one that says which tool it is', { skip }, async () => {
  const code = await bundle("import './fixtures/soft-layer-page-harness';");
  const mount = () => (window as any).softHarness.mount({});
  assert.deepEqual(await lay(code, 700, unnamed, mount), []);
  const names = await lay(code, 700, () => [...document.querySelectorAll('input[type="range"][id^="soft-tool-"]')].map(input => input.getAttribute('aria-label') ?? ''), mount);
  assert.equal(new Set(names).size, names.length, names.join(' / '));
});

test('the two device boxes of a call each have a name a screen reader can read', { skip }, async () => {
  const code = await bundle("import { mountCallDevicesPanel } from '../src/settings/call-devices-panel';"
    + "mountCallDevicesPanel(document.getElementById('app'), { prefs: { inputOrder: [], outputOrder: [], hintOff: false }, deviceNames: async () => ({ inputs: ['One'], outputs: ['Two'] }) }, () => {});");
  const names = await lay(code, 700, () => [...document.querySelectorAll('select')].map(select => select.getAttribute('aria-label') ?? ''));
  assert.deepEqual(names, ['麦克风用哪个', '她的声音从哪里出来（暂未生效）']);
});

const SHEETS = ["../src/settings/style.css", "../src/cards/character-cards.css", "../src/cards/character-page.css", "../src/settings/home.css", "../src/settings/control-fit.css", "../src/settings/readable.css"]
  .map(file => `import '${file}';`).join('');

test('the English wording boxes are 12px in the smallest window and beside the preview', { skip }, async () => {
  const code = await bundle(SHEETS);
  for (const width of [960, 1260]) {
    const size = await lay(code, width, () => getComputedStyle(document.querySelector('select')!).fontSize, () => {
      document.getElementById('app')!.innerHTML = '<section class="content-card"><div id="tab-characters"><div id="character-cards" style="width:341px"><div lang="en" style="width:265px"><details class="personalize-language" open><label><select><option>Contentment reaction · Smiling brows &amp; eyes</option></select></label></details></div></div></div></section>';
    });
    assert.equal(size, '12px', `at ${width}`);
  }
});

test('the character wall, the card heading and the blush row stay inside a narrow column', { skip }, async () => {
  const code = await bundle(SHEETS);
  const over = await lay(code, 960, () => { const tab = document.getElementById('tab-characters')!; return tab.scrollWidth - tab.clientWidth; }, () => {
    document.getElementById('app')!.innerHTML = '<div id="tab-characters" style="width:208px;overflow:auto">'
      + '<div class="character-wall"><article class="character-tile"><p>Gene</p></article></div>'
      + '<div class="character-cards"><div class="character-heading"><h3>Character and persona</h3><span class="character-active">Active: Gene</span></div>'
      + '<div class="character-blush-controls"><label class="character-blush-intensity">Blush strength<input type="range"><output>100%</output></label></div></div></div>';
  });
  assert.ok(over <= 1, `${over}px wider than the column`);
});

test('the long English buttons of the 「角色」 page wrap instead of pushing a very narrow column sideways', { skip }, async () => {
  const code = await bundle(SHEETS);
  const over = await lay(code, 960, () => { const tab = document.getElementById('tab-characters')!; return tab.scrollWidth - tab.clientWidth; }, () => {
    document.getElementById('app')!.innerHTML = '<section class="content-card"><div id="tab-characters" style="width:208px;overflow:auto"><div id="character-cards">'
      + '<div><button type="button">Back to the voice this character came with originally</button></div></div></div></section>';
  });
  assert.ok(over <= 1, `${over}px wider than the column`);
});

test('a long model path shows the folder and the whole file name, never the home folder', () => {
  const full = 'C:\\Users\\Someone\\Documents\\models\\very long folder\\final_v3.pmx';
  assert.equal(shortPath(full), '…\\very long folder\\final_v3.pmx');
  assert.equal(maskHome(full), '~\\Documents\\models\\very long folder\\final_v3.pmx');
  assert.equal(shortPath('C:\\Users\\Someone\\final.pmx'), '~\\final.pmx');
  assert.equal(shortPath('/Users/someone/models/a.vrm'), '~/models/a.vrm');
  assert.equal(shortPath('/home/someone/x/y/z/a.vrm'), '…/z/a.vrm');
  assert.equal(shortPath('D:\\models\\a.pmx'), 'D:\\models\\a.pmx');
  for (const out of [shortPath(full), maskHome(full), shortPath('C:\\Users\\Someone\\a\\b.pmx')]) assert.doesNotMatch(out, /Someone/);
});

test('what goes into the page is the short path, and hovering still does not say whose home it is', () => {
  const node = { textContent: '' as string | null, title: '' };
  showPath(node, 'C:\\Users\\Someone\\app\\assets\\bundled', path => `Asset folder: ${path}`);
  assert.deepEqual(node, { textContent: 'Asset folder: …\\assets\\bundled', title: '~\\app\\assets\\bundled' });
});
