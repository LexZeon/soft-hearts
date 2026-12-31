// Browser layout test for the control window's chat column (src/settings/layout.ts renderControls, src/settings/style.css, src/mood/mood.css).
// With developer mode on, the tall mood observer (MoodCompanion's .mood-controls-observer in .content-card) used to
// squeeze the chat list (#messages) to about 20 px (found by the test-commands work, docs/claude/2026-11-03-test-commands.md).
// The real markup and CSS are bundled with esbuild and laid out in headless Edge (Playwright channel "msedge"), or
// Playwright's own Chromium; skips when neither can start (as tests/scorer-page.test.mjs).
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

/** The control window's own markup and the stylesheets that lay it out, as the app bundles them. */
async function bundle() {
  const result = await build({
    stdin: { contents: "import '../src/settings/style.css'; import '../src/mood/mood.css'; import { renderControls } from '../src/settings/layout'; window.renderControls = renderControls;",
      resolveDir: tests, loader: 'ts', sourcefile: 'control-layout-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-control-layout'), logLevel: 'silent',
    loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}

/** Lays out the control window at `width`×`height`; `developer` shows the mood observer the way MoodCompanion mounts it. */
async function measure(code, { width, height, developer, history = false }) {
  const page = await browser.newPage({ viewport: { width, height } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code.js });
    return await page.evaluate(([developer, history]) => {
      window.renderControls(document.getElementById('app'));
      // I-264: the window opens on the home page now; this test is about the chat column, so open the chat panel first.
      document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === 'tab-chat'));
      // A long conversation (bubbles as src/main.ts renders them) in place of the welcome block.
      if (history) document.getElementById('messages').innerHTML = Array.from({ length: 80 }, (_, i) =>
        `<div class="message ${i % 2 ? 'assistant' : 'user'}"><div class="bubble">第 ${i + 1} 条消息，说得稍微长一点，好让它换行。</div></div>`).join('');
      const host = document.querySelector('.content-card');
      // MoodCompanion (src/mood/MoodCompanion.ts): an <aside class="mood-companion"> with a heading and a body holding the
      // developer panel, given .mood-controls-observer and prepended to .content-card (which becomes .mood-observer-host).
      const observer = document.createElement('aside');
      observer.className = 'mood-companion mood-controls-observer'; observer.hidden = !developer;
      observer.innerHTML = '<div class="mood-companion-heading"><strong>心情观察</strong><button type="button">收起</button></div>'
        + '<div class="mood-companion-body"><section class="mood-panel">' + Array.from({ length: 60 }, (_, i) => `<p class="mood-reason">第 ${i + 1} 行观察数据</p>`).join('') + '</section></div>';
      host.classList.add('mood-observer-host'); host.prepend(observer);
      const box = element => element.getBoundingClientRect();
      const card = box(host), messages = document.getElementById('messages'), composer = document.querySelector('.composer-wrap');
      const body = observer.querySelector('.mood-companion-body');
      return { card: card.height, cardBottom: card.bottom, messages: box(messages).height, composerBottom: box(composer).bottom,
        observer: developer ? box(observer).height : 0, observerScrolls: developer ? body.scrollHeight > body.clientHeight + 1 : false,
        messagesScroll: messages.scrollHeight > messages.clientHeight + 1 };
    }, [developer, history]);
  } finally { await page.close(); }
}

test('control window: with developer mode on, the chat list keeps a usable height, the input box stays whole and the mood observer scrolls inside itself', { skip }, async () => {
  const code = await bundle();
  assert.ok(code.js && code.css, 'bundled the control window');
  // The window's default size (1260×850) and its minimum (960×680, electron/main.ts); the list's floor is lower there.
  for (const [width, height, floor] of [[1260, 850, 160], [960, 680, 120]]) {
    for (const history of [false, true]) {
      const normal = await measure(code, { width, height, developer: false, history });
      const developer = await measure(code, { width, height, developer: true, history });
      const where = `${width}×${height}${history ? ', long history' : ''}`;
      if (process.env.CONTROL_LAYOUT_REPORT) console.log(where, JSON.stringify({ normal, developer }));
      assert.ok(developer.messages >= floor, `${where}: chat list ${developer.messages.toFixed(0)} px with the observer open (was about 20)`);
      assert.ok(developer.observer >= 96, `${where}: the observer still shows ${developer.observer.toFixed(0)} px`);
      assert.equal(developer.observerScrolls, true, `${where}: the observer scrolls its own content`);
      if (history) assert.equal(developer.messagesScroll, true, `${where}: a long history scrolls inside the list, it does not push the observer away`);
      for (const [name, layout] of [['normal', normal], ['developer', developer]])
        assert.ok(layout.composerBottom <= layout.cardBottom + 0.5, `${where} ${name}: the input box stays inside the card (${layout.composerBottom.toFixed(0)} > ${layout.cardBottom.toFixed(0)})`);
      // Normal mode: the chat column has the whole card, as before (the developer rules apply only while the observer is open).
      assert.ok(normal.messages > developer.messages && normal.messages >= 250, `${where}: normal chat list ${normal.messages.toFixed(0)} px`);
    }
  }
});

// 2026-12-22 review: the two developer-mode pages of the smallest window the rules above did not cover. 948×620 is that window's page
// size in the app (the 960×680 of electron/main.ts minus its frame); 700 and 748 are windows between it and the default one.
async function measurePages() {
  const result = await build({
    stdin: { contents: "import '../src/foundation/theme.css'; import '../src/settings/style.css'; import '../src/settings/home.css'; import '../src/mood/mood.css'; import { renderControls } from '../src/settings/layout';"
      + " import { AssistantPanel } from '../src/safety/AssistantPanel'; import { setPageLanguage } from '../src/foundation/ui-language'; window.renderControls = renderControls; window.AssistantPanel = AssistantPanel; window.setPageLanguage = setPageLanguage;",
      resolveDir: tests, loader: 'ts', sourcefile: 'control-pages-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-control-pages'), logLevel: 'silent',
    loader: { '.svg': 'text', '.png': 'dataurl' },
  });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  const code = { js: file('.js'), css: file('.css') };
  return async (tab, { width, height }, language) => {
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
      await page.addScriptTag({ content: code.js });
      return await page.evaluate(async ([tab, language]) => {
        window.setPageLanguage(language);
        window.renderControls(document.getElementById('app'));
        document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === `tab-${tab}`));
        new window.AssistantPanel(document.getElementById('assistant-panel'), { get: async () => ({ messages: [], busy: false, prefs: { model: 'sonnet', effort: 'medium' } }),
          events: () => () => {}, error: () => {} }, document.body);
        const card = document.querySelector('.content-card'), sections = document.getElementById('panel-sections');
        // The strip as panel-view.ts shows it: a row of two over the assistant page, a list beside the chat pages.
        const list = tab === 'chat';
        document.querySelector('.workspace').dataset.preview = list ? 'narrow' : 'full';
        // The call button the app adds under the chat box (src/voice/VoiceTalkControls.ts); it makes that box 218px high.
        document.getElementById('voice-action-slot').innerHTML = '<div class="voice-talk-actions"><button>打电话</button></div>';
        card.classList.toggle('strip-side', list); sections.hidden = false; sections.dataset.layout = list ? 'list' : 'row';
        sections.innerHTML = '<div class="panel-chips"><button class="panel-chip">首页</button><button class="panel-chip active">Claude 助手</button></div>';
        const observer = document.createElement('aside'); observer.className = 'mood-companion mood-controls-observer';
        observer.innerHTML = '<div class="mood-companion-heading"><strong>心情观察</strong><button type="button">收起</button></div>'
          + '<div class="mood-companion-body"><section class="mood-panel">' + '<p>观察数据</p>'.repeat(60) + '</section></div>';
        card.classList.add('mood-observer-host'); card.prepend(observer);
        await new Promise(resolve => setTimeout(resolve, 100));
        const panel = document.getElementById(`tab-${tab}`), box = element => element.getBoundingClientRect();
        return { over: card.scrollHeight - card.clientHeight, inputPast: box(panel.querySelector('.composer-wrap')).bottom - box(card).bottom,
          list: box(panel.querySelector('.messages')).height, observer: box(observer).height, observerTop: box(observer).top - box(card).top };
      }, [tab, language]);
    } finally { await page.close(); }
  };
}

test('control window: developer mode keeps the whole input box and a readable list on the assistant page and beside the list of sections', { skip }, async () => {
  const lay = await measurePages();
  for (const [width, height] of [[948, 620], [948, 700], [948, 748], [1248, 789], [1388, 789]]) {
    for (const [tab, language] of [['assistant', 'zh-CN'], ['assistant', 'en'], ['chat', 'zh-CN'], ['chat', 'en']]) {
      const found = await lay(tab, { width, height }, language), where = `${width}×${height} ${tab} ${language}`;
      if (process.env.CONTROL_LAYOUT_REPORT) console.log(where, JSON.stringify(found));
      assert.ok(found.over <= 1 && found.inputPast <= 0.5, `${where}: the card holds ${found.over}px more than it shows, the input box ends ${found.inputPast.toFixed(0)}px below it`);
      assert.ok(found.observerTop >= -0.5 && found.observer >= 64, `${where}: the observer keeps ${found.observer.toFixed(0)}px, inside the card`);
      assert.ok(found.list >= 120, `${where}: the list of messages is ${found.list.toFixed(0)}px`);
    }
  }
});

/**
 * Every control of every page, brought into view with the scrollbars a user has, must be under its own middle. (An `overflow: hidden` box also
 * scrolls when a script asks, which a user cannot do: those are left alone.) `loaded`: a model is on the preview, its empty state gone.
 */
async function outOfReach(code, { width, height, loaded }) {
  const page = await browser.newPage({ viewport: { width, height } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code.js });
    return await page.evaluate(loaded => {
      window.renderControls(document.getElementById('app'));
      if (loaded) document.querySelectorAll('.preview-empty').forEach(empty => empty.classList.add('hidden'));
      const bad = []; let seen = 0;
      const panels = [...document.querySelectorAll('.tab-panel')];
      for (const panel of panels) {
        for (const other of panels) other.classList.toggle('active', other === panel);
        for (const control of document.querySelectorAll('#app :is(button, input, select, textarea)')) {
          if (control.disabled || !control.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !control.getBoundingClientRect().width) continue;
          for (let box = control.parentElement; box; box = box.parentElement) {
            if (!/auto|scroll/.test(getComputedStyle(box).overflowY) || box.scrollHeight <= box.clientHeight) continue;
            const own = control.getBoundingClientRect(), around = box.getBoundingClientRect();
            box.scrollTop += own.top + own.height / 2 - (around.top + around.height / 2);
          }
          const own = control.getBoundingClientRect(), hit = document.elementFromPoint(own.left + own.width / 2, own.top + own.height / 2);
          seen++;
          const label = control.closest('label');
          if (!hit || !(control.contains(hit) || hit.contains(control) && hit === label || label?.contains(hit))) bad.push(`${panel.id}: ${control.id || control.textContent.trim().slice(0, 24) || control.className}`);
        }
      }
      return { bad: [...new Set(bad)], seen };
    }, loaded);
  } finally { await page.close(); }
}

test('on a small screen every control of the window can be reached (1280×800 and 1366×768 at 150%)', { skip }, async () => {
  const code = await bundle();
  // The last but one is the page of the first inside its window frame.
  for (const [width, height] of [[853, 533], [910, 512], [841, 493], [960, 680]]) {
    for (const loaded of [false, true]) {
      const { bad, seen } = await outOfReach(code, { width, height, loaded });
      assert.ok(seen > 100, `${width}×${height}: only ${seen} controls were looked at`);
      assert.deepEqual(bad, [], `${width}×${height}, ${loaded ? 'a model loaded' : 'no model'}: out of reach`);
    }
  }
});
