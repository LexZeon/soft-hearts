// 2026-12-22 (docs/claude/2026-12-22-control-window-leftovers.md): at the normal window size some boxes did not show their whole choice,
// 「移除」 was cut in the action library, 「只认你的声音」 ran into its explanation, and in developer mode the page beside the list of sections
// was about 5px wide. The app's own markup and stylesheets laid out in headless Edge (or Playwright's Chromium; skips when neither starts).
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

async function bundle() {
  const result = await build({
    stdin: { contents: ['style.css'].map(f => `import '../src/settings/${f}';`).join('') + "import '../src/mood/mood.css'; import '../src/actions/motion-library.css';"
      + " import '../src/cards/character-cards.css'; import '../src/cards/character-response.css'; import { renderControls } from '../src/settings/layout'; window.renderControls = renderControls;",
      resolveDir: tests, loader: 'ts', sourcefile: 'control-fit-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-control-fit'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}
const code = browser ? await bundle() : null;

/** The control window with the list of sections beside the page, `tab` shown, and `markup` added to it (as its panels render it). */
async function lay(run, { width = 1260, height = 850, tab = 'appearance', markup = '', developer = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code.js });
    await page.evaluate(([tab, markup, developer]) => {
      window.renderControls(document.getElementById('app'));
      document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === `tab-${tab}`));
      const workspace = document.querySelector('.workspace'); workspace.dataset.preview = 'full';
      const card = document.querySelector('.content-card'), sections = document.getElementById('panel-sections');
      card.classList.add('strip-side'); sections.hidden = false; sections.dataset.layout = 'list';
      sections.innerHTML = '<div class="panel-chips">' + ['角色', '模型与动作', '这个模型能做什么'].map(t => `<button class="panel-chip">${t}</button>`).join('') + '</div>';
      const holder = document.createElement('div'); holder.id = 'fit-probe'; holder.innerHTML = markup;
      document.getElementById(`tab-${tab}`).prepend(holder);
      if (developer) {
        const observer = document.createElement('aside'); observer.className = 'mood-companion mood-controls-observer';
        observer.innerHTML = '<div class="mood-companion-heading"><strong>心情观察</strong></div><div class="mood-companion-body"><section class="mood-panel">' + '<p>观察数据</p>'.repeat(60) + '</section></div>';
        card.classList.add('mood-observer-host'); card.prepend(observer);
      }
    }, [tab, markup, developer]);
    return await page.evaluate(run);
  } finally { await page.close(); }
}

/** Every box added by the test: how much room its longest choice lacks. */
function lacking() {
  return [...document.querySelectorAll('#fit-probe select')].map(select => {
    const copy = select.cloneNode(true); copy.removeAttribute('id'); copy.style.cssText = 'position:absolute;width:auto;min-width:0;max-width:none;flex:none';
    // The copy has no id, so rules written for the id would not reach it.
    const style = getComputedStyle(select); copy.style.font = style.font; copy.style.padding = style.padding;
    select.parentElement.append(copy); const need = copy.offsetWidth; copy.remove();
    return { name: select.id || select.dataset.name, lacks: need - select.offsetWidth };
  }).filter(item => item.lacks > 1);
}
const options = (...words) => words.map(word => `<option>${word}</option>`).join('');
const weights = '<section class="settings-section"><div class="motion-weight-controls"><fieldset><div class="motion-weight-row">'
  + `<select data-name="dimension">${options('动作内容', '质感与时间')}</select><select data-name="tag">${options('sharp-eyes-suspicion')}</select><input type="number" value="1"><button class="subtle">移除</button></div></fieldset></div></section>`;
const sizes = [[960, 680], [1260, 850], [1400, 850]];

test('the weight rows of the action library keep 「移除」 inside the card and show their whole choice', { skip }, async () => {
  for (const [width, height] of sizes) {
    const found = await lay(() => {
      const button = document.querySelector('#fit-probe button'), panel = button.closest('.tab-panel');
      const lines = new Set([...document.querySelectorAll('#fit-probe .motion-weight-row > *')].map(part => Math.round(part.getBoundingClientRect().top / 12)));
      return { past: button.getBoundingClientRect().right - (panel.getBoundingClientRect().left + panel.clientWidth), lines: lines.size };
    }, { width, height, markup: weights });
    assert.ok(found.past <= 1, `${width}: 「移除」 is ${Math.round(found.past)}px past the page`);
    assert.ok(found.lines <= 2, `${width}: one weight takes ${found.lines} lines`);
    assert.deepEqual(await lay(lacking, { width, height, markup: weights }), [], `${width}`);
  }
});

test('the boxes that were cut show their whole choice at every window size', { skip }, async () => {
  const pages = {
    wording: { tab: 'characters', markup: `<div id="character-cards" style="width:341px"><div lang="en" style="width:265px"><details class="personalize-language" open><label><select data-name="wording" style="width:100%">${options('Contentment reaction · Smiling brows &amp; eyes')}</select></label></details></div></div>` },
    reactions: { tab: 'characters', markup: '<section class="character-response"><div class="response-selectors">' + [['mood', '紧张期待'], ['phase', 'All stages of it'], ['context', 'Care and support']].map(([id, word]) =>
      `<label class="field"><span>x</span><select id="response-${id}">${options(word)}</select></label>`).join('') + '</div></section>' },
    cards: { tab: 'characters', markup: `<div id="character-cards" style="width:341px"><div class="character-editor" style="width:291px"><label class="field"><span>x</span><select>${options('中文')}</select></label><label class="field character-slips"><span>口误</span><select id="character-slips">${options('默认（和以前一样）')}</select></label></div></div>` },
    filters: { markup: `<section class="settings-section"><div class="motion-filters"><label><span>动作类型</span><select data-name="category">${options('全部类型')}</select></label><label><span>tag</span><select data-name="tag">${options('sharp-eyes-suspicion (1)')}</select></label></div></section>` },
    coverage: { markup: `<section class="settings-section"><div class="motion-track-coverage"><select data-name="exclude">${options('排除已核源部位：躯干／根（部位未知不证不含）')}</select></div></section>` },
    recognition: { tab: 'providers', markup: `<section class="settings-section"><label class="field horizontal"><span>识别引擎与模型</span><select id="asr-engine">${options('本机识别 · small 模型（更准，下载更大一些）')}</select></label></section>` },
  };
  for (const [name, config] of Object.entries(pages)) for (const [width, height] of sizes)
    assert.deepEqual(await lay(lacking, { width, height, ...config }), [], `${name} at ${width}`);
});

test('the three reaction boxes stay stacked in the smallest window and stay one line where all three fit', { skip }, async () => {
  const markup = '<section class="character-response"><div class="response-selectors">' + ['平静', '全部阶段', '全部情境'].map(word => `<label class="field"><span>x</span><select data-name="${word}">${options(word)}</select></label>`).join('') + '</div></section>';
  const tops = () => new Set([...document.querySelectorAll('#fit-probe .field')].map(field => Math.round(field.getBoundingClientRect().top))).size;
  assert.equal(await lay(tops, { width: 960, height: 680, tab: 'characters', markup }), 3);
  assert.equal(await lay(tops, { width: 1400, height: 850, tab: 'characters', markup }), 1);
});

test('「只认你的声音」 and its explanation are on separate lines', { skip }, async () => {
  const gap = await lay(() => {
    const label = document.querySelector('#fit-probe label').getBoundingClientRect(), note = document.querySelector('#fit-probe small').getBoundingClientRect();
    return note.top - label.bottom;
  }, { tab: 'providers', markup: '<div class="voiceprint-panel"><label><input type="checkbox"> 只认你的声音</label><small class="hint">打开后，她只把你的声音当成在跟她说话。</small></div>' });
  assert.ok(gap >= 2, `${gap}px between the row and its explanation`);
});

test('developer mode beside the list of sections: the page keeps its width and the input box stays whole', { skip }, async () => {
  for (const [width, height] of sizes) {
    for (const tab of ['characters', 'chat']) {
      const found = await lay(() => {
        const box = element => element.getBoundingClientRect(), card = document.querySelector('.content-card');
        const panel = card.querySelector('.tab-panel.active'), composer = panel.querySelector('.composer-wrap'), observer = card.querySelector('.mood-controls-observer');
        return { card: box(card).width, list: box(card.querySelector('.panel-sections')).width, panel: box(panel).width, height: box(panel).height,
          observer: box(observer).height, over: composer ? box(composer).bottom - box(card).bottom : 0 };
      }, { width, height, tab, developer: true });
      const where = `${tab} at ${width}×${height}`;
      assert.ok(found.panel >= found.card - found.list - 4, `${where}: the page is ${Math.round(found.panel)}px of the card's ${Math.round(found.card)}px`);
      assert.ok(found.height >= 240 && found.observer >= 80, `${where}: page ${Math.round(found.height)}px, observer ${Math.round(found.observer)}px`);
      assert.ok(found.over <= 0.5, `${where}: the input box reaches ${Math.round(found.over)}px past the card`);
    }
  }
});
