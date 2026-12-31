#!/usr/bin/env node
// no-pet-ok-file: the launcher's page handle and the existing class names of the small window keep their old names.
// 「她的一天」页 (docs/claude/2026-12-11-i287-step1-her-day-page.md): pictures of the real control window's page, in an isolated temporary profile, on the bundled card:
// light and dark, Chinese and English, the app's default window (1260x850) and its smallest one (960x680, the control window's minWidth/minHeight). Every picture is the window's
// own viewport, as the user sees it (a tall page is walked by scrolling and taking several, never stitched into one); numbers.json lists what is cut off at the edge (`clipped`). Scenes: freshly opened with 「允许记录」 off, the same on and empty, three days written (one entry she
// keeps to herself, one the user changed), her own switch off, a damaged world file with the confirmation for 「重新开始」, and the real round trips (delete an entry,
// start over: the bin holds the old thing). Fake data is written as real files by her day's own store into the temporary profile, while the app is closed.
// The page is not in the product yet (the master switch is off), so the run asks for it with the development variable (SOFT_HEARTS_HER_DAY_PAGE=live: shown, and she may write
// in this temporary profile); nothing of the user's cards, real settings or development settings is read. No model is called (the placeholder Claude path is inert).
//   node scripts/dev/heavy.mjs --label her-day-page -- node scripts/dev/her-day-page-look.mjs [--out DIR] [--only zh,en] [--exe <a candidate's packaged program>]
// Output: <DIR>/<language>-<scene>.png and numbers.json (what the page said, what the files hold). Builds nothing (run the build first).
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, lookLaunch } from '../lib/look-launch.mjs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const { tsImport } = await import('tsx/esm/api');
const { HerDayStore } = await tsImport('../../electron/memory/her-day/store.ts', import.meta.url);
const { world: fixtureWorld } = await tsImport('../../tests/her-day-support.ts', import.meta.url);
const { characterKey } = await tsImport('../../electron/memory/memory-keywords/store.ts', import.meta.url);

const output = path.resolve(root, arg('--out', '.local/her-day-page')), languages = arg('--only', 'zh-CN,en').split(',').map(code => code === 'zh' ? 'zh-CN' : code);
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-her-day-page-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# her day page look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left', SOFT_HEARTS_HER_DAY_PAGE: 'live' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the launcher's existing variable name
const report = { output, scenes: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let app = null;
const disarm = armSmokeWatchdog(() => app, 20 * 60_000, 'her-day-page-look');

const find = async wanted => {
  for (let i = 0; i < 80; i++) {
    for (const one of app.windows()) {
      const mode = await one.evaluate(() => document.readyState !== 'loading' && !!window.desktop ? document.body.classList.contains('pet-mode') || document.documentElement.classList.contains('pet-root') : null).catch(() => null); // no-pet-ok: existing class names
      if (mode === wanted) return one;
    }
    await pause(500);
  }
  throw new Error('a window is missing');
};
async function launch() {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile })); // --exe: a packaged candidate (scripts/lib/look-launch.mjs)
  await assertOnProfile(app, profile);
  await app.firstWindow();
  await pause(3500);
  const pet = await find(true), controls = await find(false);
  controls.on('console', message => { if (message.type() === 'error') report.errors.push(message.text().slice(0, 300)); });
  controls.on('pageerror', error => report.errors.push(String(error.message).slice(0, 300)));
  for (let i = 0; i < 80; i++) { if (await pet.evaluate(() => [...document.querySelectorAll('canvas')].some(c => c.dataset.presence === 'shown' || Number(c.dataset.presence) >= 1 || c.dataset.modelReady === 'true')).catch(() => false)) break; await pause(500); }
  return { pet, controls };
}
const DEFAULT = [1260, 850], SMALLEST = [960, 680]; // the control window opens at 1260x850 and cannot be made smaller than 960x680 (electron/main.ts)
const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => { for (const win of BrowserWindow.getAllWindows()) if (!win.isAlwaysOnTop()) { win.show(); win.setMinimumSize(960, 680); win.setBounds({ x: 40, y: 20, width: w, height: h }); } }, [width, height]);
const theme = value => app.evaluate(({ nativeTheme }, v) => { nativeTheme.themeSource = v; }, value);
const settle = (ms = 900) => pause(ms);
const text = (page, selector) => page.locator(selector).first().innerText({ timeout: 3000 }).catch(() => null);
/** The element of the page that scrolls (the right-hand panel), marked so the script can reach it; null when the window itself scrolls. */
const markScroller = controls => controls.evaluate(() => { let node = document.getElementById('her-day'); while (node && node !== document.body) { const o = getComputedStyle(node).overflowY; if ((o === 'auto' || o === 'scroll') && node.scrollHeight > node.clientHeight + 2) { node.dataset.lookScroll = '1'; return true; } node = node.parentElement; } return false; });
const scrollTo = (controls, y) => controls.evaluate(top => { (document.querySelector('[data-look-scroll]') ?? document.scrollingElement).scrollTop = top; }, y);
const scrollState = controls => controls.evaluate(() => { const box = document.querySelector('[data-look-scroll]') ?? document.scrollingElement; return { top: box.scrollTop, client: box.clientHeight, height: box.scrollHeight }; });
/** One picture of the window as it is. With a selector, the page is first scrolled so that element is in the middle of the view (never an element-sized, stitched picture). */
const grab = async (controls, name, selector) => {
  if (selector) { await markScroller(controls); await controls.locator(selector).first().evaluate(node => node.scrollIntoView({ block: 'center' })); await settle(250); }
  await writeFile(path.join(output, `${name}.png`), await controls.screenshot());
};
/** The whole page of a window, as several viewport pictures from the top (each one a real view; the scroll step is 80% of the view so the pictures overlap). */
const walk = async (controls, name, max = 4) => {
  await markScroller(controls); await scrollTo(controls, 0); await settle(250);
  const shots = [];
  for (let i = 0; i < max; i++) {
    const state = await scrollState(controls);
    await writeFile(path.join(output, `${name}-${i + 1}.png`), await controls.screenshot()); shots.push(state.top);
    if (state.top + state.client >= state.height - 2) break;
    await scrollTo(controls, state.top + Math.round(state.client * 0.8)); await settle(250);
  }
  await scrollTo(controls, 0);
  return shots;
};
/** What of the page is cut off at the edge of the view: every shown element of the page whose box runs past the edge of the panel that shows it, and any text box that holds more than it shows. */
const clipped = controls => controls.evaluate(() => {
  const root = document.getElementById('her-day'); if (!root) return null;
  const box = document.querySelector('[data-look-scroll]') ?? document.documentElement, rect = box.getBoundingClientRect();
  const left = rect.left, right = rect.left + box.clientWidth, out = [];
  const name = node => `${node.tagName.toLowerCase()}.${String(node.className).split(' ')[0]} "${(node.textContent ?? '').trim().slice(0, 24)}"`;
  for (const node of root.querySelectorAll('*')) {
    if (node.closest('[hidden]')) continue;
    const b = node.getBoundingClientRect(); if (!b.width || !b.height) continue;
    if (b.right > right + 1 || b.left < left - 1) out.push({ node: name(node), past: Math.round(Math.max(b.right - right, left - b.left)) });
    else if (node.children.length === 0 && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push({ node: name(node), textCut: node.scrollWidth - node.clientWidth });
  }
  const at = selector => { const node = root.querySelector(selector); if (!node) return null; const b = node.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), panelRight: Math.round(right) }; };
  return { cut: out.slice(0, 12), axisEnd: at('.her-day-axis span:last-child'), switch: at('#her-day-enabled'), confirm: at('.her-day-confirm'), window: { width: innerWidth, height: innerHeight } };
});
const openPage = async controls => {
  await controls.evaluate(() => document.querySelector('[data-nav-node="memory-her-day"]')?.click());
  await controls.locator('#her-day').waitFor({ state: 'visible', timeout: 20_000 });
  await controls.locator('#her-day').scrollIntoViewIfNeeded();
};
/** 「允许记录」 as the privacy page's own call sets it (the page follows within a few seconds). */
const allowRecording = async (controls, enabled) => controls.evaluate(async on => {
  const view = await window.desktop.getUserProfile();
  await window.desktop.setUserProfileEnabled({ scopeId: view.scopeId, generation: view.generation, revision: view.revision, enabled: on });
}, enabled);
const cardId = controls => controls.evaluate(async () => (await window.desktop.getCharacterCards()).activeId);

// ---- the files she would have written, as her day's own store writes them (the app is closed while this runs) ---------------------------------------------------
const pad = n => String(n).padStart(2, '0');
const dateOf = offset => { const d = new Date(); d.setDate(d.getDate() - offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00`).getTime();
async function writeThreeDays(id) {
  const store = new HerDayStore(profile, { recording: () => true });
  const [d1, d2, d3] = [dateOf(1), dateOf(2), dateOf(3)];
  const entry = (n, date, hhmm, text, tell, extra = {}) => ({ id: `e${n}`, block: '', at: at(date, hhmm), text, source: 'evening', keep: false, tell, uses: [], ...extra });
  const records = [
    { date: d3, blocks: [], next: [], entries: [entry(1, d3, '20:30', '下了一点雨，我在屋里看了半本书。', 'for-you')] },
    { date: d2, blocks: [], next: ['去河边走走'], entries: [entry(1, d2, '21:00', '把窗台的花浇了，叶子有点黄，明天再看看。', 'for-you'), entry(2, d2, '21:10', '有一件小事，我想先自己留着。', 'private')] },
    { date: d1, blocks: [], next: ['把杯子洗了', '给窗边的花换个位置', '听一听昨天那首歌'], entries: [
      entry(1, d1, '19:40', '你不在的时候我在窗边哼了一会儿歌。', 'for-you'),
      entry(2, d1, '20:15', '洗了杯子，又擦了桌子。', 'let-go', { edited: at(d1, '22:05') }),
      entry(3, d1, '21:30', '想着河边那排柳树，不知道今年什么时候发芽。', 'private'),
    ] },
  ];
  if (!await store.putDays(id, records, fixtureWorld())) throw new Error('the days were not written');
  const today = dateOf(0), midnight = at(today, '00:00'), now = Date.now();
  // a day with every kind in it: closed overnight, seen from 07:30, hidden 10:00-11:00 (nobody saw her), seen again; a long stretch with her, and one chat that is a minute long
  const ledger = { changes: [{ at: at(today, '07:30'), seen: true }, { at: at(today, '10:00'), seen: false, reason: 'hidden' }, { at: at(today, '11:00'), seen: true }], closed: [{ from: midnight, to: at(today, '07:30'), reason: 'closed' }],
    interactions: [{ at: at(today, '08:10'), kind: 'chat' }, { at: at(today, '08:25'), kind: 'chat' }, { at: at(today, '08:40'), kind: 'pat' }, { at: at(today, '09:00'), kind: 'chat' }, { at: at(today, '11:30'), kind: 'chat' }], unrecorded: [], writtenUntil: Math.min(now, at(today, '23:59')) };
  if (!await store.putLedger(id, ledger)) throw new Error('the ledger was not written');
}
const herFile = (id, name) => path.join(profile, 'her-day', `${characterKey(id)}.${name}`);
const filesNow = async () => (await readdir(path.join(profile, 'her-day')).catch(() => [])).sort();
const binNow = async () => { const dir = path.join(profile, 'recycle-bin'); return (await readdir(dir, { recursive: true }).catch(() => [])).length; };

async function lookAt(controls, tag, scene, wait = 1200) {
  await settle(wait);
  await controls.locator('#her-day').scrollIntoViewIfNeeded().catch(() => {});
  for (const mode of ['light', 'dark']) {
    await theme(mode); await controls.emulateMedia({ colorScheme: null }); await settle(500);
    const shots = await walk(controls, `${tag}-${scene}-${mode}-default`, mode === 'light' ? 3 : 2);
    if (mode === 'light') report.scenes[`${tag}-${scene}-default`] = { shots, clipped: await clipped(controls) };
  }
  await theme('light'); await controls.emulateMedia({ colorScheme: null });
}
async function narrow(controls, tag, scene) {
  await size(...SMALLEST); await settle(900);
  await controls.locator('#her-day').scrollIntoViewIfNeeded().catch(() => {});
  const lights = await walk(controls, `${tag}-${scene}-light-smallest`, 5);
  report.scenes[`${tag}-${scene}-smallest`] = { shots: lights, clipped: await clipped(controls), page: await controls.evaluate(() => ({ innerWidth, scrollWidth: document.documentElement.scrollWidth, panelScrollWidth: document.getElementById('her-day')?.scrollWidth ?? null })) };
  await theme('dark'); await controls.emulateMedia({ colorScheme: null }); await settle(500);
  await walk(controls, `${tag}-${scene}-dark-smallest`, 3);
  await theme('light'); await controls.emulateMedia({ colorScheme: null });
  await size(...DEFAULT); await settle(700);
}

try {
  for (const language of languages) {
    const tag = language === 'en' ? 'en' : 'zh';
    // 1. One launch to choose the language (it takes effect when the app starts).
    let started = await launch();
    await started.controls.evaluate(code => window.desktop.setUiLanguage(code), language);
    await allowRecording(started.controls, false);
    await pause(500); await closeElectron(app); app = null;

    // 2. Freshly opened, 「允许记录」 off; then on, nothing written yet.
    started = await launch();
    let { controls } = started;
    await size(...DEFAULT); await pause(500);
    const id = await cardId(controls);
    await openPage(controls);
    report.scenes[`${tag}-recording-off`] = { switchDisabled: await controls.locator('#her-day-enabled').isDisabled(), says: await text(controls, '.her-day-why'), inNavigation: await controls.locator('[data-nav-node="memory-her-day"]').count() };
    await lookAt(controls, tag, 'recording-off');
    await allowRecording(controls, true); await settle(4000);
    report.scenes[`${tag}-empty`] = { switchDisabled: await controls.locator('#her-day-enabled').isDisabled(), says: await text(controls, '.her-day-why'), days: await text(controls, '.her-day-days') };
    await lookAt(controls, tag, 'empty');
    await narrow(controls, tag, 'empty');
    await closeElectron(app); app = null;

    // 3. Three days written; one kept to herself, one the user changed.
    await writeThreeDays(id);
    started = await launch(); controls = started.controls;
    await size(...DEFAULT); await pause(500);
    await openPage(controls);
    report.scenes[`${tag}-days`] = { days: await controls.locator('.her-day-day').count(), badge: await text(controls, '.her-day-badge'), foldedOpen: await controls.locator('.her-day-own').first().evaluate(node => node.open).catch(() => null),
      world: await controls.locator('.her-day-world .her-day-item, .her-day-world-item').count().catch(() => null) };
    await lookAt(controls, tag, 'days');
    await narrow(controls, tag, 'days');
    // the folded part open, and an entry in its edit form
    await controls.locator('.her-day-own summary').first().click(); await settle(400);
    await controls.locator('.her-day-entry-form').first().waitFor({ state: 'hidden', timeout: 500 }).catch(() => {});
    await controls.getByRole('button', { name: /^(改|Edit)：/ }).first().click(); await settle(600);
    await grab(controls, `${tag}-days-light-edit`, '.her-day-entry-form');
    // too long: the counter and the refusal; nothing is cut
    await controls.locator('.her-day-entry-form textarea').first().fill('字'.repeat(900)); await settle(300);
    report.scenes[`${tag}-too-long`] = { counter: await text(controls, '.her-day-counter'), saveDisabled: await controls.locator('.her-day-entry-form .primary').first().isDisabled() };
    await grab(controls, `${tag}-days-light-toolong`, '.her-day-entry-form');
    await size(...SMALLEST); await settle(700); await grab(controls, `${tag}-days-light-toolong-smallest`, '.her-day-entry-form'); report.scenes[`${tag}-too-long-smallest`] = await clipped(controls);
    await theme('dark'); await controls.emulateMedia({ colorScheme: null }); await settle(400); await grab(controls, `${tag}-days-dark-toolong-smallest`, '.her-day-entry-form'); await theme('light'); await controls.emulateMedia({ colorScheme: null });
    await size(...DEFAULT); await settle(600);
    await controls.locator('.her-day-entry-form textarea').first().fill('洗了杯子，又擦了桌子，还把窗台扫了一遍。'); await controls.locator('.her-day-entry-form .primary').first().click(); await settle(1500);
    report.scenes[`${tag}-edited`] = { badges: await controls.locator('.her-day-badge').count(), line: await text(controls, '.her-day-edited .her-day-words') };
    // delete one: into the bin first
    const binBefore = await binNow(), entriesBefore = await controls.locator('.her-day-entry').count();
    await controls.getByRole('button', { name: /^(删掉|Delete)：/ }).first().click(); await settle(1500);
    await grab(controls, `${tag}-days-light-deleted`, '.her-day-deleted'); // the line in the day lasts a few seconds: the picture comes first
    const saidInDay = await text(controls, '.her-day-deleted');
    report.scenes[`${tag}-deleted`] = { entriesBefore, entriesAfter: await controls.locator('.her-day-entry').count(), binBefore, binAfter: await binNow(), recentlyDeleted: await text(controls, '.recycle-list, [data-recycle=list]') };
    report.scenes[`${tag}-deleted`].saidInDay = saidInDay;
    // her own switch off, through the page
    await controls.locator('#her-day-enabled').uncheck(); await settle(2000);
    report.scenes[`${tag}-switch-off`] = { checked: await controls.locator('#her-day-enabled').isChecked(), says: await text(controls, '.her-day-why') };
    await lookAt(controls, tag, 'switch-off');
    await controls.locator('#her-day-enabled').check(); await settle(1500);
    await closeElectron(app); app = null;

    // 4. A world file she cannot read: the page offers 「重新开始」, says what it does, and does it.
    const broken = '{"v":1,"type":"world","items":[{"id":"w1"';
    await writeFile(herFile(id, 'world.json'), broken);
    started = await launch(); controls = started.controls;
    await size(...DEFAULT); await pause(500);
    await openPage(controls);
    const startButton = controls.getByRole('button', { name: /^(重新开始|Start over)…/ });
    report.scenes[`${tag}-broken`] = { offered: await startButton.count(), says: await text(controls, '.her-day-file-says') };
    await lookAt(controls, tag, 'broken');
    await startButton.first().click(); await settle(500);
    report.scenes[`${tag}-confirm`] = { says: await text(controls, '.her-day-confirm') };
    await grab(controls, `${tag}-broken-light-confirm`, '.her-day-confirm');
    report.scenes[`${tag}-confirm-default`] = await clipped(controls);
    await size(...SMALLEST); await settle(700); await grab(controls, `${tag}-broken-light-confirm-smallest`, '.her-day-confirm'); report.scenes[`${tag}-confirm-smallest`] = await clipped(controls);
    await theme('dark'); await controls.emulateMedia({ colorScheme: null }); await settle(400); await grab(controls, `${tag}-broken-dark-confirm-smallest`, '.her-day-confirm'); await theme('light'); await controls.emulateMedia({ colorScheme: null });
    await size(...DEFAULT); await settle(600);
    const before = await binNow();
    await controls.locator('.her-day-confirm .her-day-actions button').first().click(); await settle(2500);
    report.scenes[`${tag}-started-over`] = { stillBroken: await controls.locator('.her-day-files').count(), binBefore: before, binAfter: await binNow(), filesNow: await filesNow() };
    await grab(controls, `${tag}-started-over-light`, '.her-day-days');
    await allowRecording(controls, false); await settle(4000);
    report.scenes[`${tag}-recording-off-again`] = { switchDisabled: await controls.locator('#her-day-enabled').isDisabled() };
    await grab(controls, `${tag}-recording-off-with-days`, '#her-day-enabled');
    const goButton = controls.locator('.her-day-go');
    report.scenes[`${tag}-go-to-recording`] = { offered: await goButton.count() };
    if (await goButton.count()) { await goButton.click(); await settle(1200); report.scenes[`${tag}-go-to-recording`].landedOn = await controls.evaluate(() => ({ title: document.getElementById('page-title')?.textContent, drawerOpen: document.getElementById('user-profile-toggle')?.getAttribute('aria-expanded'), flashing: document.querySelectorAll('[class*=flash]').length })); await grab(controls, `${tag}-go-to-recording-landed`); await openPage(controls); }
    await allowRecording(controls, true);
    await closeElectron(app); app = null;
  }
} catch (error) {
  report.errors.push(String(error?.stack ?? error));
  console.error(error);
  process.exitCode = 1;
} finally {
  disarm();
  await closeElectron(app);
  await writeFile(path.join(output, 'numbers.json'), JSON.stringify(report, null, 1));
  await rm(temp, { recursive: true, force: true }).catch(() => {});
  console.log(JSON.stringify(report.scenes, null, 1));
  console.log('errors', report.errors.length, report.errors.slice(0, 3));
}
