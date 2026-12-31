#!/usr/bin/env node
// no-pet-ok-file: the launcher's page handle and the existing class names of the small window keep their old names.
// 「软软的」 (docs/claude/2026-12-01-deform-page.md): pictures of the real control window's page, in an isolated temporary profile, on the bundled Gene:
// light and dark, Chinese and English, a wide window and a narrow one; the page with a model that cannot use a tool (a report sent to the page the way the
// host sends it), with no model, and the real round trip: switch on, press 试一下 (the host asks the small window's stage, which really does it and answers),
// the setting file on disk. Builds nothing (run the build first). Same isolation as head-rhythm-look.mjs: a fresh temporary profile, an inert Claude Code path,
// deleted at the end; nothing is clicked on the desktop (the page's own controls are driven inside its window).
//   node scripts/dev/heavy.mjs --label deform-page -- node scripts/dev/deform-page-look.mjs [--out DIR] [--only zh,en] [--exe <a candidate's packaged program>]
// Output: <DIR>/<language>-<scene>.png and numbers.json (what the page said, what the file holds, what the stage answered).
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, lookLaunch } from '../lib/look-launch.mjs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const output = path.resolve(root, arg('--out', '.local/deform-page')), languages = arg('--only', 'zh-CN,en').split(',').map(code => code === 'zh' ? 'zh-CN' : code);
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-deform-page-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# deform page look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the launcher's existing variable name
const report = { output, scenes: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let app = null;
const disarm = armSmokeWatchdog(() => app, 14 * 60_000, 'deform-page-look');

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
const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => { for (const win of BrowserWindow.getAllWindows()) if (!win.isAlwaysOnTop()) { win.show(); win.setMinimumSize(300, 300); win.setBounds({ x: 40, y: 20, width: w, height: h }); } }, [width, height]);
const theme = value => app.evaluate(({ nativeTheme }, v) => { nativeTheme.themeSource = v; }, value);
const settle = () => pause(900);
const text = (page, selector) => page.locator(selector).first().innerText().catch(() => null);
const openPage = async controls => {
  await controls.evaluate(() => document.querySelector('[data-nav-node="soft-layer"]')?.click());
  await controls.locator('#soft-layer-setting').waitFor({ state: 'visible', timeout: 20_000 });
};
const sendReport = (value) => app.evaluate(({ BrowserWindow }, v) => { for (const win of BrowserWindow.getAllWindows()) if (!win.isAlwaysOnTop()) win.webContents.send('desk:soft', { kind: 'report', report: v }); }, value);
const grab = async (controls, name, clip) => { await writeFile(path.join(output, `${name}.png`), await controls.screenshot(clip ? { clip } : {})); };

try {
  for (const language of languages) {
    // One launch to choose the language (it takes effect when the app starts), the next one to look.
    let started = await launch();
    await started.controls.evaluate(code => window.desktop.setUiLanguage(code), language);
    await pause(500); await closeElectron(app); app = null;
    started = await launch();
    const { pet, controls } = started;
    const tag = language === 'en' ? 'en' : 'zh';
    await size(1180, 900); await pause(500);
    await openPage(controls);
    await controls.locator('#soft-layer-setting .soft-body').waitFor({ state: 'visible', timeout: 30_000 });
    await settle();
    report.scenes[`${tag}-first`] = { master: await controls.locator('#soft-layer-enabled').isChecked(), tryDisabled: await controls.locator('#soft-layer-try').isDisabled(),
      cost: await text(controls, '#soft-layer-cost'), rows: await controls.locator('.soft-tool').count(), touch: await controls.locator('#channel-gate-touch-soft').isChecked(), headRhythm: await controls.locator('#head-rhythm').inputValue() };
    await controls.locator('#soft-layer-setting').scrollIntoViewIfNeeded();
    await theme('light'); await controls.emulateMedia({ colorScheme: null }); await settle();
    await grab(controls, `${tag}-light-wide`);

    // The real round trip: on, then 试一下 (the host asks the small window's stage; it does it and answers).
    await controls.locator('#soft-layer-enabled').setChecked(true); await settle(); // (the second language starts with the first one's profile)
    await controls.locator('#soft-tool-grab-enabled').scrollIntoViewIfNeeded();
    const tried = await (async () => {
      await controls.locator('#soft-tool-grab-try').click();
      await pause(250);
      const mid = await pet.evaluate(() => [...document.querySelectorAll('canvas')].map(c => c.dataset.soft ?? null).find(Boolean)).catch(() => null);
      await pause(1500);
      return { status: await text(controls, '#soft-layer-status'), mid };
    })();
    report.scenes[`${tag}-try`] = tried;
    await grab(controls, `${tag}-light-tried`);
    const file = JSON.parse(await readFile(path.join(profile, 'deform-settings.json'), 'utf8').catch(() => 'null'));
    report.scenes[`${tag}-file`] = file;
    await controls.locator('#soft-layer-feel').selectOption('soft'); await settle();
    report.scenes[`${tag}-soft-feel`] = JSON.parse(await readFile(path.join(profile, 'deform-settings.json'), 'utf8').catch(() => 'null'));
    await controls.locator('#soft-layer-feel').selectOption('real'); await settle();

    // Every other row as the user meets it: scrolled to, switched on, 试一下 pressed; what the page says after, and a picture of the row.
    for (const tool of ['puff', 'spot', 'box', 'press', 'eyes', 'sway']) {
      const row = controls.locator(`.soft-tool[data-tool="${tool}"]`), toggle = controls.locator(`#soft-tool-${tool}-enabled`), button = controls.locator(`#soft-tool-${tool}-try`);
      if (!await row.count()) { report.scenes[`${tag}-row-${tool}`] = { missing: true }; continue; } // a build from before this tool
      await row.scrollIntoViewIfNeeded();
      const wasOn = await toggle.isChecked(), greyed = await toggle.isDisabled();
      if (!wasOn && !greyed) await toggle.setChecked(true);
      await settle();
      let said = null, mid = null;
      if (!await button.isDisabled()) {
        await button.click(); await pause(250);
        mid = await pet.evaluate(() => [...document.querySelectorAll('canvas')].map(c => c.dataset.soft ?? null).find(Boolean)).catch(() => null);
        await pause(1500); said = await text(controls, '#soft-layer-status');
      }
      report.scenes[`${tag}-row-${tool}`] = { title: await row.locator('strong').first().innerText().catch(() => null), wasOn, greyed,
        reason: await row.locator('.soft-reason').innerText().catch(() => null), amount: await text(controls, `#soft-tool-${tool}-amount-value`), tried: said, mid };
      await writeFile(path.join(output, `${tag}-row-${tool}.png`), await row.screenshot());
    }
    report.scenes[`${tag}-file-all`] = JSON.parse(await readFile(path.join(profile, 'deform-settings.json'), 'utf8').catch(() => 'null'));

    await theme('dark'); await controls.emulateMedia({ colorScheme: null }); await settle();
    await grab(controls, `${tag}-dark-wide`);

    // A model that cannot use the tool, and no model (the host's own kind of message, sent to the page).
    await sendReport({ model: true, looked: true, supported: false, where: 'window', status: [{ tool: 'grab', usable: false, reason: 'no-cheeks', ms: 0 }] }); await settle();
    report.scenes[`${tag}-grey`] = { reason: await text(controls, '.soft-reason'), disabled: await controls.locator('#soft-tool-grab-enabled').isDisabled(), none: await text(controls, '.soft-none') };
    await grab(controls, `${tag}-dark-grey`);
    await sendReport({ model: false, looked: false, supported: false, where: 'window', status: [] }); await settle();
    report.scenes[`${tag}-no-model`] = { says: await text(controls, '.soft-state') };
    await grab(controls, `${tag}-dark-no-model`);
    await sendReport({ model: true, looked: true, supported: true, where: 'window', status: [{ tool: 'grab', usable: true, reason: null, ms: 0.15 }] }); await settle();

    await theme('light'); await controls.emulateMedia({ colorScheme: null });
    await size(430, 900); await pause(900);
    await controls.locator('#soft-layer-setting').scrollIntoViewIfNeeded();
    report.scenes[`${tag}-narrow`] = await controls.evaluate(() => ({ innerWidth, scrollWidth: document.documentElement.scrollWidth, panelScrollWidth: Math.max(...[...document.querySelectorAll('#soft-layer-setting, #soft-layer-setting *')].map(el => Math.ceil(el.getBoundingClientRect().right))) }));
    await grab(controls, `${tag}-light-narrow`);
    await theme('dark'); await controls.emulateMedia({ colorScheme: null }); await settle();
    await grab(controls, `${tag}-dark-narrow`);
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
