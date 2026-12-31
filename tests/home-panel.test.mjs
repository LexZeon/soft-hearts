// no-pet-ok-file: it drives the existing element ids (#show-pet and the old tab ids)
// I-264 part B: the control window's home page and four pages in a real browser (the real markup, the real stylesheets, the real navigation classes;
// the panels' own contents are empty here, so what is checked is the structure). Bundled with esbuild and laid out in headless Edge or Playwright's
// Chromium; skips when neither can start (as tests/control-chat-layout.test.mjs).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { PAGE_BUDGET_MS, testBrowser } from './helpers/test-browser';
import { editionHas } from '../shared/foundation/edition.mjs';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
// Nothing here measures speed: a page is only waited for. Playwright's 30 s default for loading and waiting was a limit on how fast the
// browser's renderer runs, and a starved machine (another full test run beside this one) went over it with a page that was fine.
// So every wait on a page gets a budget no starved machine reaches (tests/helpers/test-browser.ts); a page that is really broken still fails on its assertions.
// HOME_PANEL_SLOWDOWN=n (proof only) makes the renderer n times slower, to see this the way a starved machine does.
const SLOWDOWN = Number(process.env.HOME_PANEL_SLOWDOWN || 1);
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';
// The assistant box is only on the home page of an edition that has the assistant (open, gem and deep do not: 0.2.2 editions sync).
const skipAssistant = skip || (editionHas('assistant') ? false : 'this edition has no assistant');

const ENTRY = `
import '../src/foundation/theme.css'; import '../src/settings/style.css'; import '../src/mood/mood.css';
import { renderControls } from '../src/settings/layout';
import { ControlNavigation } from '../src/settings/ControlNavigation';
import { PanelView } from '../src/settings/panel-view';
import { HomeView } from '../src/settings/home';
import { HeaderMenu } from '../src/settings/header-menu';
import { legacyMap, PANEL_SECTIONS, PANEL_PAGES } from '../src/settings/panel-registry';
import { soundLost, whatIsOn } from '../shared/senses/what-is-on';
import { senseCardLine } from '../src/senses/what-is-on-words';
window.kit = { soundLost, whatIsOn, senseCardLine, HeaderMenu, renderControls, ControlNavigation, PanelView, HomeView, legacyMap, PANEL_SECTIONS, PANEL_PAGES };
`;
async function bundle() {
  const result = await build({ stdin: { contents: ENTRY, resolveDir: tests, loader: 'ts', sourcefile: 'home-panel-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-home-panel'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' } });
  const file = extension => result.outputFiles.find(output => output.path.endsWith(extension))?.text ?? '';
  return { js: file('.js'), css: file('.css') };
}

/** Opens the control window's markup and wires it the way src/wiring/settings-wiring.ts does (old navigation -> panel view), with the assistant call recorded. */
async function open(code, { scheme = 'light', width = 1260, height = 850 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: scheme });
  if (SLOWDOWN > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code.css}</style></head><body><div id="app"></div></body></html>`);
  await page.addScriptTag({ content: code.js });
  await page.evaluate(() => {
    const { renderControls, ControlNavigation, PanelView, HomeView, HeaderMenu } = window.kit;
    renderControls(document.getElementById('app'));
    window.asked = [];
    const show = (location, previous) => {
      const panel = document.getElementById(`tab-${location.page}`);
      if (!previous || previous.page !== location.page || !panel.classList.contains('active')) document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item === panel));
      window.view.onLocation(location);
    };
    const navigation = new ControlNavigation(document.getElementById('control-navigation'), { onNavigate: show });
    window.navigation = navigation;
    window.view = new PanelView(document, {
      navigate: (tab, target) => { navigation.navigate(tab, target); return navigation.current; },
      show: location => show(location, window.view.currentLocation),
      enterHome: () => document.querySelectorAll('.tab-panel').forEach(item => item.classList.toggle('active', item.id === 'tab-home')),
      reveal: target => window.menu.reveal(target),
    });
    window.menu = new HeaderMenu(document);
    window.facts = () => { const on = id => document.getElementById(id).checked, cell = { intent: false }, sound = window.computerSound;
      return { runtime: { voiceInput: on('runtime-voice'), screenSharing: on('runtime-screen'), cameraImages: on('runtime-camera-images'), cameraLocal: on('runtime-camera') },
        capture: { slots: { microphone: null, 'system-audio': sound === true ? { dance: true } : null } },
        view: { sources: { microphone: { capture: { phase: 'off' }, music: cell, movie: cell }, 'system-audio': { capture: { phase: sound === 'lost' ? 'error' : 'off' }, music: { intent: sound === 'lost' }, movie: cell } } } }; };
    window.home = new HomeView(document.getElementById('home-page'), { doc: document, open: (id, target) => window.view.openSection(id, target), openPage: id => window.view.openPage(id),
      ask: text => { window.view.openSection('assistant'); window.asked.push(text); }, herName: () => '芙',
      // As the host would say it: the switches of this window, and the computer's sound, which has none here.
      senses: { on: () => window.kit.whatIsOn(window.facts()), line: () => window.kit.senseCardLine(window.kit.whatIsOn(window.facts()), window.kit.soundLost(window.facts())),
        soundOff: () => { window.soundOffs = (window.soundOffs ?? 0) + 1; window.computerSound = false; } } });
    window.view.onChange((pageId, section) => window.home.setActive(pageId === 'home' && !section));
    window.home.setActive(true);
  });
  return page;
}
/** Elements the panels make themselves when the app starts (they are not in the static markup). */
const MADE_BY_THEIR_PANELS = ['agent-key', 'character-response-controls', 'blush-calibration', 'character-voice-controls', 'model-capabilities'];
const shown = (page, id) => page.evaluate(id => { const el = document.getElementById(id); return !!el && !el.closest('.panel-off') && !el.closest('[hidden]') && el.getClientRects().length > 0; }, id);

test('home: the Claude assistant box comes first, is bordered with the accent and is the biggest thing on the page; the cards and the search follow', { skip: skipAssistant }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    const order = await page.evaluate(() => [...document.getElementById('home-page').children].map(node => node.className));
    assert.deepEqual(order, ['home-assistant', 'home-common', 'home-all']);
    const box = await page.evaluate(() => {
      const hero = document.querySelector('.home-assistant'), style = getComputedStyle(hero), input = document.getElementById('home-assistant-input');
      const area = element => { const r = element.getBoundingClientRect(); return r.width * r.height; };
      return { border: style.borderTopColor, width: style.borderTopWidth, label: input.getAttribute('aria-label'), placeholder: input.placeholder,
        biggest: area(hero) > Math.max(...[...document.querySelectorAll('.home-card')].map(area)) * 2, firstTab: document.activeElement?.tagName, title: document.getElementById('page-title').textContent };
    });
    assert.equal(box.border, 'rgb(185, 58, 71)');
    assert.equal(box.width, '2px');
    assert.ok(box.label && box.placeholder.includes('给她换个声音'));
    assert.equal(box.biggest, true);
    assert.equal(box.title, '首页');
    // The cards: 她, 感知, 主动找你说话 (the appearance slot stays out while part A's control is absent).
    const cards = await page.evaluate(() => [...document.querySelectorAll('.home-card')].map(card => card.dataset.homeCard));
    assert.deepEqual(cards.filter(id => id !== 'proactive' && id !== 'appearance'), ['her', 'senses']);
  } finally { await page.close(); }
});

test('「画像与称呼」 opened from the window unfolds the profile itself (not only the header menu that holds its button), leaving folds it, and a take-me-there place only points at the button', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    // UserProfilePanel is not mounted here: the button answers a click the way it does (its state flips and the click is counted).
    await page.evaluate(() => { window.presses = 0; const b = document.getElementById('user-profile-toggle'); b.setAttribute('aria-expanded', 'false'); b.addEventListener('click', () => { window.presses++; b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')); }); });
    const state = () => page.evaluate(() => ({ open: document.getElementById('user-profile-toggle').getAttribute('aria-expanded'), presses: window.presses, menu: !document.getElementById('top-more-menu').hidden }));
    await page.click('[data-panel-page="chat-memory"]');
    await page.click('[data-panel-section="chat-profile"]');
    assert.deepEqual(await state(), { open: 'true', presses: 1, menu: false }, 'the profile is open and the menu that holds its button is not in the way');
    await page.click('[data-panel-section="chat-profile"]');
    assert.equal((await state()).presses, 1, 'already open: nothing to press');
    await page.click('[data-panel-section="memory"]');
    assert.equal((await state()).open, 'false', 'another section folds it');
    await page.evaluate(() => window.navigation.navigate('chat', 'user-profile-toggle'));
    assert.deepEqual(await state(), { open: 'false', presses: 2, menu: true }, 'a take-me-there place shows the button and leaves the pressing to the person (I-163)');
    await page.click('[data-panel-section="chat-profile"]');
    await page.click('[data-panel-page="home"]');
    assert.equal((await state()).open, 'false', 'the home page folds it too');
  } finally { await page.close(); }
});

test('home: search results are in view when they appear, and read from the left', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    await page.click('#home-search'); await page.keyboard.type('声音');
    const seen = await page.evaluate(() => { const box = document.getElementById('tab-home').getBoundingClientRect(); const items = [...document.querySelectorAll('.home-result')]; const first = items[0].getBoundingClientRect();
      return { count: items.length, inView: items.filter(item => { const r = item.getBoundingClientRect(); return r.top >= box.top && r.bottom <= box.bottom; }).length, left: items[0].querySelector('strong').getBoundingClientRect().left - first.left, sideways: document.getElementById('tab-home').scrollWidth > document.getElementById('tab-home').clientWidth + 1 }; });
    assert.ok(seen.count >= 4, JSON.stringify(seen));
    assert.ok(seen.inView >= 4, `at least four results are in view: ${JSON.stringify(seen)}`);
    assert.ok(seen.left < 40, `left aligned: ${JSON.stringify(seen)}`);
    assert.equal(seen.sideways, false);
  } finally { await page.close(); }
});

test('home: the box hands its text to the assistant (Enter sends, Shift+Enter does not), and the example chips only fill it', { skip: skipAssistant }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    await page.click('.home-chip');
    assert.equal(await page.inputValue('#home-assistant-input'), '给她换个声音');
    assert.deepEqual(await page.evaluate(() => window.asked), [], 'a chip is not a send');
    await page.fill('#home-assistant-input', '把朗读关掉');
    await page.keyboard.press('Shift+Enter');
    assert.deepEqual(await page.evaluate(() => window.asked), []);
    await page.fill('#home-assistant-input', '把朗读关掉');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.asked), ['把朗读关掉']);
    assert.equal(await page.inputValue('#home-assistant-input'), '');
    assert.equal(await page.evaluate(() => document.getElementById('tab-assistant').classList.contains('active')), true, 'the assistant page opens');
    assert.equal(await page.evaluate(() => window.view.page), 'home', 'the assistant lives under the home page');
    // Empty text is not sent.
    await page.evaluate(() => window.view.showHome());
    await page.click('.home-assistant-send');
    assert.equal(await page.evaluate(() => window.asked.length), 1);
  } finally { await page.close(); }
});

test('search: a word opens its section, the page name and the strip follow, and the rest of that old panel is put away', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    await page.fill('#home-search', '摄像头');
    await page.waitForSelector('.home-result');
    assert.equal(await page.evaluate(() => document.querySelector('.home-pages').hidden), true);
    await page.click('.home-result');
    assert.equal(await page.evaluate(() => document.getElementById('page-title').textContent), '声音与感知');
    assert.equal(await shown(page, 'privacy-sharing'), true);
    assert.equal(await shown(page, 'interface-language'), false, 'the language section of the same old panel is put away');
    const chip = await page.evaluate(() => document.querySelector('.panel-chip.active')?.dataset.panelSection);
    assert.equal(chip, 'senses');
    // Back to the home page through the sidebar.
    await page.click('[data-panel-page="home"]');
    assert.equal(await page.evaluate(() => document.getElementById('tab-home').classList.contains('active')), true);
    assert.equal(await page.evaluate(() => document.getElementById('panel-sections').hidden), true);
    // No result: a line says so.
    await page.fill('#home-search', 'zzzz没有这个');
    assert.match(await page.textContent('.home-search-count'), /没有找到/);
  } finally { await page.close(); }
});

test('every page of the sidebar opens, every section of it opens with its own elements showing and the rest of its old panel away', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    const plan = await page.evaluate(() => window.kit.PANEL_PAGES.filter(item => item.id !== 'home').map(item => item.id));
    for (const id of plan) {
      await page.click(`[data-panel-page="${id}"]`);
      const state = await page.evaluate(() => ({ page: window.view.page, chips: [...document.querySelectorAll('.panel-chip')].map(chip => chip.dataset.panelSection), active: document.querySelectorAll('.tab-panel.active').length }));
      assert.equal(state.page, id);
      assert.equal(state.active, 1, 'one panel at a time');
      assert.ok(state.chips.length >= 4, `${id} lists its sections`);
      for (const section of state.chips) {
        await page.click(`.panel-chip[data-panel-section="${section}"]`);
        const result = await page.evaluate(([sectionId, dynamic]) => {
          const entry = window.kit.PANEL_SECTIONS.find(item => item.id === sectionId);
          const panel = document.getElementById(`tab-${entry.tab}`);
          return { current: window.view.section?.id, active: panel.classList.contains('active'), away: panel.querySelectorAll('.panel-off').length, whole: !!entry.whole, any: entry.show.some(item => document.getElementById(item)),
            missing: entry.show.filter(item => !document.getElementById(item) && !dynamic.includes(item)), away2: entry.show.some(item => document.getElementById(item)?.closest('.panel-off')) };
        }, [section, MADE_BY_THEIR_PANELS]);
        assert.equal(result.current, section);
        assert.equal(result.active, true, `${section}: its old panel is the visible one`);
        assert.deepEqual(result.missing.filter(item => !MADE_BY_THEIR_PANELS.includes(item)), [], `${section}: every element it shows exists in the markup`);
        assert.equal(result.away2, false, `${section}: its own elements are not put away`);
        if (!result.whole && result.any) assert.ok(result.away > 0, `${section}: the rest of its panel is put away`);
      }
    }
  } finally { await page.close(); }
});

test('a section whose first line has nothing to say yet opens on the part that is on screen: no notice that the place is missing', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    // CharacterResponseControls makes its own element when the app starts; the line about a mood that started over stays hidden until that happened.
    await page.evaluate(() => { const own = document.createElement('section'); own.id = 'character-response-controls'; own.textContent = '细调'; document.getElementById('mood-started-over').after(own); });
    await page.click('[data-panel-page="her"]');
    await page.click('[data-panel-section="her-mood"]');
    assert.equal(await page.evaluate(() => window.view.currentLocation.target), 'character-response-controls');
    assert.equal(await shown(page, 'character-response-controls'), true);
    await page.evaluate(() => { document.getElementById('mood-started-over').hidden = false; window.view.openSection('her-look'); window.view.openSection('her-mood'); });
    assert.equal(await page.evaluate(() => window.view.currentLocation.target), 'mood-started-over', 'once it says something it comes first');
  } finally { await page.close(); }
});

test('compatibility: every old leaf still opens the section the map says, and its target is on screen unless the panel itself keeps it hidden', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    const result = await page.evaluate(() => {
      const problems = [];
      for (const item of window.kit.legacyMap()) {
        window.navigation.navigate(item.tab, item.target);
        if (window.view.section?.id !== item.sectionId) problems.push(`${item.leafId}: opened ${window.view.section?.id}, wanted ${item.sectionId}`);
        const target = document.getElementById(item.target);
        if (target && target.closest('.panel-off')) problems.push(`${item.leafId}: its target is put away`);
        if (!document.getElementById(`tab-${item.tab}`).classList.contains('active')) problems.push(`${item.leafId}: its old panel is not the visible one`);
      }
      return { problems, count: window.kit.legacyMap().length };
    });
    assert.deepEqual(result.problems, []);
    assert.ok(result.count >= 60);
  } finally { await page.close(); }
});

test('light and dark: the assistant box and the cards take their colours from the tokens, and the keyboard focus is drawn', { skip }, async () => {
  const code = await bundle();
  for (const [scheme, surface, accent] of [['light', 'rgb(255, 255, 255)', 'rgb(185, 58, 71)'], ['dark', 'rgb(29, 32, 44)', 'rgb(240, 140, 149)']]) {
    const page = await open(code, { scheme });
    try {
      const style = await page.evaluate(() => { const hero = getComputedStyle(document.querySelector('.home-assistant')); const card = getComputedStyle(document.querySelector('.home-card')); return { hero: hero.backgroundColor, border: hero.borderTopColor, card: card.backgroundColor }; });
      assert.equal(style.hero, surface, scheme);
      assert.equal(style.border, accent, scheme);
      assert.equal(style.card, surface, scheme);
      await page.focus('.home-chip');
      await page.keyboard.press('Tab');
      const outline = await page.evaluate(() => { const style = getComputedStyle(document.activeElement); return `${style.outlineStyle} ${style.outlineWidth}`; });
      assert.notEqual(outline.split(' ')[0], 'none', `${scheme}: a focused control shows an outline`);
    } finally { await page.close(); }
  }
});

test('the senses card shows what is on and 「这些全关」 only turns things off: it clicks the switches that are on and never one that is off', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '麦克风、屏幕、摄像头、电脑的声音都关着');
    assert.equal(await page.isDisabled('.home-card-off'), true);
    await page.evaluate(() => {
      window.clicks = [];
      for (const id of ['runtime-voice', 'runtime-screen', 'runtime-camera']) document.getElementById(id).addEventListener('click', () => window.clicks.push(id));
      document.getElementById('runtime-screen').checked = true; document.getElementById('runtime-camera').checked = true;
      window.home.refresh();
    });
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '开着：屏幕、摄像头');
    await page.click('.home-card-off');
    const result = await page.evaluate(() => ({ clicks: window.clicks, on: ['runtime-voice', 'runtime-screen', 'runtime-camera'].filter(id => document.getElementById(id).checked) }));
    assert.deepEqual(result.clicks.sort(), ['runtime-camera', 'runtime-screen']);
    assert.deepEqual(result.on, []);
    assert.equal(await page.evaluate(() => window.soundOffs ?? 0), 0, 'nothing was listened to: nothing asked about sound');
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '麦克风、屏幕、摄像头、电脑的声音都关着');
  } finally { await page.close(); }
});

test('the computer\'s sound is on through the small window only: the senses card says so and 「这些全关」 turns it off (2026-12-30)', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    await page.evaluate(() => { window.computerSound = true; window.home.refresh(); });
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '开着：电脑的声音');
    assert.equal(await page.textContent('.home-card-off'), '这些全关');
    assert.equal(await page.isDisabled('.home-card-off'), false);
    await page.click('.home-card-off');
    assert.equal(await page.evaluate(() => window.soundOffs), 1);
    // It could not be opened, or ended by itself: said as it is, and still there to turn off.
    await page.evaluate(() => { window.computerSound = 'lost'; window.home.refresh(); });
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '开着，但现在听不到电脑的声音。换一个来源，或者关掉再打开。');
    assert.equal(await page.isDisabled('.home-card-off'), false);
    await page.click('.home-card-off');
    assert.equal(await page.evaluate(() => window.soundOffs), 2);
    assert.equal(await page.textContent('[data-home-card="senses"] .home-card-line'), '麦克风、屏幕、摄像头、电脑的声音都关着');
  } finally { await page.close(); }
});

test('header: only 「显示桌宠」 shows by default; the rest is in a 「…」 menu that opens by keyboard, keeps every id, closes on Esc, and 「让她出来」 moves out of it', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    const visible = id => page.evaluate(id => { const el = document.getElementById(id); return !!el && el.getClientRects().length > 0; }, id);
    assert.equal(await visible('show-pet'), true);
    for (const id of ['recover-pet', 'user-profile-toggle', 'privacy-indicator', 'provider-badge']) assert.equal(await visible(id), false, id + ' is in the closed menu');
    await page.focus('#top-more-toggle');
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute('#top-more-toggle', 'aria-expanded'), 'true');
    for (const id of ['recover-pet', 'user-profile-toggle', 'privacy-indicator', 'provider-badge']) assert.equal(await visible(id), true, id + ' shows in the open menu');
    // 「一键恢复桌宠」 is not the brightest thing on the page: it is a raised neutral button, not the accent.
    const background = await page.evaluate(() => getComputedStyle(document.getElementById('recover-pet')).backgroundColor);
    assert.notEqual(background, 'rgb(185, 58, 71)');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute('#top-more-toggle', 'aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'top-more-toggle', 'the focus comes back');
    // 「让她出来」 is made inside the menu (next to the recover button); it is moved into the header.
    await page.evaluate(() => { const b = document.createElement('button'); b.id = 'unbound-entry'; document.getElementById('recover-pet').insertAdjacentElement('afterend', b); });
    await page.waitForFunction(() => document.getElementById('unbound-entry').parentElement === document.getElementById('show-pet').parentElement);
    // A place on a control inside the menu (take-me-there: 「用户画像」) opens it.
    await page.evaluate(() => window.navigation.navigate('chat', 'user-profile-toggle'));
    assert.equal(await page.getAttribute('#top-more-toggle', 'aria-expanded'), 'true');
  } finally { await page.close(); }
});

test('home opens at its top: a scrolled home page is back at the top when it is shown again, and focusing the box does not scroll it', { skip }, async () => {
  const code = await bundle();
  const page = await open(code, { height: 700 });
  try {
    await page.evaluate(() => { const spacer = document.createElement('div'); spacer.style.height = '3000px'; document.getElementById('home-page').append(spacer); document.getElementById('tab-home').scrollTop = 400; });
    assert.ok(await page.evaluate(() => document.getElementById('tab-home').scrollTop) > 100);
    await page.click('[data-panel-page="her"]'); await page.click('[data-panel-page="home"]');
    assert.equal(await page.evaluate(() => document.getElementById('tab-home').scrollTop), 0);
    assert.equal(await page.evaluate(() => { const r = document.getElementById('home-assistant-title').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, 'the assistant heading is in view');
    await page.evaluate(() => { document.getElementById('tab-home').scrollTop = 300; window.home.focusAssistant(); });
    assert.ok(await page.evaluate(() => document.getElementById('tab-home').scrollTop) >= 299, 'focusing the box does not move the page');
  } finally { await page.close(); }
});

test('strip: seven or more sections are a list down the left (150 to 180 px, the current one in the accent); fewer are one row that scrolls sideways and never wraps', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    await page.click('[data-panel-page="her"]');
    const list = await page.evaluate(() => {
      const strip = document.getElementById('panel-sections'), chips = [...strip.querySelectorAll('.panel-chip')];
      const active = getComputedStyle(strip.querySelector('.panel-chip.active'));
      return { layout: strip.dataset.layout, side: document.querySelector('.content-card').classList.contains('strip-side'), width: strip.getBoundingClientRect().width, count: chips.length,
        stacked: chips.every((chip, i) => i === 0 || chip.getBoundingClientRect().top > chips[i - 1].getBoundingClientRect().top), color: active.color,
        beside: strip.getBoundingClientRect().right <= document.getElementById('tab-characters').getBoundingClientRect().left + 1 };
    });
    assert.equal(list.layout, 'list'); assert.equal(list.side, true); assert.ok(list.count >= 7);
    assert.ok(list.width >= 150 && list.width <= 180, 'width ' + list.width);
    assert.equal(list.stacked, true); assert.equal(list.beside, true); assert.equal(list.color, 'rgb(185, 58, 71)');
    // Two sections (home: 首页 and the assistant): a single row.
    await page.click('[data-panel-page="home"]'); await page.evaluate(() => window.view.openSection('assistant'));
    const row = await page.evaluate(() => { const strip = document.getElementById('panel-sections'), chips = [...strip.querySelectorAll('.panel-chip')], s = getComputedStyle(strip.querySelector('.panel-chips'));
      return { layout: strip.dataset.layout, side: document.querySelector('.content-card').classList.contains('strip-side'), wrap: s.flexWrap, overflowX: s.overflowX, oneRow: new Set(chips.map(chip => Math.round(chip.getBoundingClientRect().top))).size === 1 }; });
    assert.deepEqual(row, { layout: 'row', side: false, wrap: 'nowrap', overflowX: 'auto', oneRow: true });
  } finally { await page.close(); }
});

test('preview: about a third of the width on the pages that are not about her body, the whole on 她; the frequency card keeps three buttons in one row; only the assistant box has a 2 px accent border; cards and inputs share one radius', { skip }, async () => {
  const code = await bundle();
  for (const [width, height] of [[1260, 850], [960, 680]]) {
    const page = await open(code, { width, height });
    try {
      const share = () => page.evaluate(() => { const work = document.querySelector('.workspace').getBoundingClientRect(), card = document.querySelector('.preview-card').getBoundingClientRect(); return { ratio: card.width / work.width, mode: document.querySelector('.workspace').dataset.preview }; });
      const home = await share();
      assert.equal(home.mode, 'narrow'); assert.ok(home.ratio >= 0.28 && home.ratio <= 0.36, width + ': home ratio ' + home.ratio);
      for (const id of ['chat-memory', 'voice-senses', 'more']) { await page.click('[data-panel-page="' + id + '"]'); assert.equal((await share()).mode, 'narrow', id); }
      await page.click('[data-panel-page="her"]');
      const her = await share(); assert.equal(her.mode, 'full');
      // The smallest window (960) gives her less room since 2026-12-21: her pages' labels stood one character a line there (tests/control-window-min-size.test.ts).
      assert.ok(her.ratio > (width > 1100 ? 0.4 : 0.32), width + ': her ratio ' + her.ratio);
      await page.click('[data-panel-page="home"]');
      const checks = await page.evaluate(() => {
        const row = [...document.querySelectorAll('[data-home-card="proactive"] .home-segment-button')].map(b => Math.round(b.getBoundingClientRect().top));
        const thick = [...document.querySelectorAll('#tab-home *, #panel-sections *')].filter(el => { const s = getComputedStyle(el); return s.borderTopStyle === 'solid' && parseFloat(s.borderTopWidth) >= 2; }).map(el => el.className);
        const radius = sel => getComputedStyle(document.querySelector(sel)).borderTopLeftRadius;
        return { row, thick, radii: [radius('.home-card'), radius('.home-search'), radius('.home-assistant-input')] };
      });
      assert.equal(checks.row.length, 3); assert.equal(new Set(checks.row).size, 1, width + ': three buttons in one row');
      assert.deepEqual(checks.thick, ['home-assistant']);
      assert.equal(new Set(checks.radii).size, 1, 'one radius: ' + checks.radii.join(' '));
    } finally { await page.close(); }
  }
});

test('hidden always wins: a button with the hidden attribute is not drawn, whatever display the button rule says; the appearance card follows the theme select', { skip }, async () => {
  const code = await bundle();
  const page = await open(code);
  try {
    const display = await page.evaluate(() => { const b = document.createElement('button'); b.hidden = true; b.className = 'pet-recovery-button'; document.body.append(b); return getComputedStyle(b).display; });
    assert.equal(display, 'none');
    // The appearance card appears with its place (#theme-setting) and sets the select by its own choices.
    await page.evaluate(() => { const select = document.createElement('select'); select.id = 'theme-choice'; for (const v of ['system', 'light', 'dark']) select.add(new Option(v, v)); window.themeChanges = []; select.onchange = () => window.themeChanges.push(select.value); document.getElementById('theme-setting').append(select); window.home.refresh(); });
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.home-card')].map(card => card.dataset.homeCard)), ['her', 'senses', 'proactive', 'appearance']);
    assert.equal(await page.textContent('[data-home-card="appearance"] .home-card-line'), 'system');
    await page.click('[data-home-card="appearance"] .home-segment-button[data-value="dark"]');
    assert.deepEqual(await page.evaluate(() => window.themeChanges), ['dark']);
  } finally { await page.close(); }
});
