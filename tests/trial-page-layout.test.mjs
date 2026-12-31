// 2026-12-25 trial findings P1, P3, P5 (docs/claude/2026-12-25-trial-repairs-pages.md): the delete confirmation's tick was squeezed to a
// sliver, a row of buttons ran out of its panel in English, and the empty chat asked for a model to be chosen although none has to be.
// The app's own markup and stylesheets laid out in headless Edge (or Playwright's Chromium; skips when neither starts).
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

const sheets = ['settings/style.css', 'settings/home.css', 'cards/character-cards.css', 'cards/character-page.css', 'initiative/give.css',
  'safety/assistant.css', 'senses/ambient-audio.css'];
async function bundle() {
  const result = await build({
    stdin: { contents: sheets.map(file => `import '../src/${file}';`).join('') + "import { renderControls } from '../src/settings/layout'; window.renderControls = renderControls;",
      resolveDir: tests, loader: 'ts', sourcefile: 'trial-page-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-trial-page'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}
const code = browser ? await bundle() : null;

async function lay(body, run) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code.js });
    await page.evaluate(body => { document.getElementById('app').innerHTML = body; }, body);
    return await run(page);
  } finally { await page.close(); }
}

const long = '同时删除她的记忆（聊天记录、日记和画像、熟悉度和昵称、她记得的计划和笔记、一起听一起看、我们的小东西、特别的日子等，一起放进回收站）';

test('a tick beside a long sentence keeps its size, in the delete confirmation and in other rows', { skip }, async () => {
  const rows = ['character-tile-forget', 'understanding-check', 'some-later-row'];
  const markup = `<div class="character-page" style="width:240px"><article class="character-tile"><div class="character-tile-confirm">${
    rows.map(name => `<label class="${name}" style="display:flex"><input type="checkbox"><span>${long}</span></label>`).join('')
  }<label style="display:flex"><input type="radio"><span>${long}</span></label></div></article></div>`;
  const widths = await lay(markup, page => page.$$eval('input', inputs => inputs.map(input => input.getBoundingClientRect().width)));
  assert.equal(widths.length, rows.length + 1);
  for (const width of widths) assert.ok(width >= 12, `the tick is ${width}px wide`);
});

test('a row of buttons that does not fit goes onto another line', { skip }, async () => {
  const rows = ['action-line', 'give-card-actions', 'our-thing-actions', 'people-things-actions', 'assistant-confirm-buttons',
    'ambient-audio-actions', 'ambient-audio-choices', 'suggestions'];
  const buttons = ['Import offline component pack…', 'Delete sensing components', 'Re-detect hardware'].map(text => `<button>${text}</button>`).join('');
  const markup = rows.map(name => `<div style="width:300px; overflow:hidden"><div class="${name}">${buttons}</div></div>`).join('');
  const spill = await lay(`<div>${markup}</div>`, page => page.$$eval('#app > div > div', boxes => boxes.map(box => {
    const right = box.getBoundingClientRect().right;
    return { name: box.firstElementChild.className, over: Math.max(...[...box.querySelectorAll('button')].map(button => button.getBoundingClientRect().right)) - right };
  })));
  for (const { name, over } of spill) assert.ok(over <= 1, `${name} runs ${Math.round(over)}px out of its panel`);
});

test('the empty chat asks for nothing that is already chosen', { skip }, async () => {
  const text = await lay('', page => page.evaluate(() => {
    window.renderControls(document.getElementById('app'));
    return document.querySelector('#messages .welcome').textContent;
  }));
  assert.doesNotMatch(text, /选择聊天模型/);
  assert.match(text, /我在这里/);
});
