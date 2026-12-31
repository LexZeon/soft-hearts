#!/usr/bin/env node
// no-pet-ok-file: the launcher's page handle and the existing class names of the small window keep their old names.
// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): pictures of the real control window's 「她的声音」 on the character page, in an isolated temporary profile, on the
// bundled card: Chinese and English, light and dark, the default window (1260x850) and the smallest one (960x680). Scenes: her paid voice with no key (her instrument stands in, the
// line says so, its button is folded), her instrument voice chosen (instrument, automatic pitch, preview), a pitch of her own with the button back to automatic, a preview playing
// (the stop button), the system voice (none of the three), and the one-time line about her instrument voice at the start. Every picture is the window's own viewport; numbers.json
// lists what runs past the edge. Nothing of the user's cards, real settings or development settings is read; no model is called (the placeholder Claude path is inert); the windows are muted, so the preview the scene presses runs the real path and nothing is heard.
//   node scripts/dev/heavy.mjs --label voice-page-look -- node scripts/dev/voice-page-look.mjs [--out DIR] [--only zh,en] [--exe <a candidate's packaged program>]
// Output: <DIR>/<language>-<scene>-<light|dark>-<default|narrow>.png and numbers.json. Builds nothing (run the build first).
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, lookLaunch } from '../lib/look-launch.mjs';
import { navigateControlPage } from '../lib/control-navigation.mjs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const output = path.resolve(root, arg('--out', '.local/i288/batch3-shots')), languages = arg('--only', 'zh-CN,en').split(',').map(code => code === 'zh' ? 'zh-CN' : code);
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-voice-look-'));
let profile = path.join(temp, 'profile-start'); const claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# voice page look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData });
const report = { output, scenes: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let app = null;
const disarm = armSmokeWatchdog(() => app, 25 * 60_000, 'voice-page-look');
const DEFAULT = [1260, 850], SMALLEST = [960, 680];

const find = async wanted => {
  for (let i = 0; i < 80; i++) {
    for (const one of app.windows()) {
      const mode = await one.evaluate(() => document.readyState !== 'loading' && !!window.desktop ? document.body.classList.contains('pet-mode') || document.documentElement.classList.contains('pet-root') : null).catch(() => null);
      if (mode === wanted) return one;
    }
    await pause(500);
  }
  throw new Error('a window is missing');
};
async function launch() {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile }));
  await assertOnProfile(app, profile);
  await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.setAudioMuted(true); }); // the preview scene runs the real path, but nothing is heard
  await app.firstWindow();
  await pause(3500);
  const pet = await find(true), controls = await find(false);
  controls.on('console', message => { if (message.type() === 'error') report.errors.push(message.text().slice(0, 300)); });
  controls.on('pageerror', error => report.errors.push(String(error.message).slice(0, 300)));
  for (let i = 0; i < 80; i++) { if (await pet.evaluate(() => [...document.querySelectorAll('canvas')].some(c => c.dataset.presence === 'shown' || Number(c.dataset.presence) >= 1 || c.dataset.modelReady === 'true')).catch(() => false)) break; await pause(500); }
  return { pet, controls };
}
const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => { for (const win of BrowserWindow.getAllWindows()) if (!win.isAlwaysOnTop()) { win.show(); win.setMinimumSize(960, 680); win.setBounds({ x: 40, y: 20, width: w, height: h }); } }, [width, height]);
const theme = value => app.evaluate(({ nativeTheme }, v) => { nativeTheme.themeSource = v; }, value);
const settle = (ms = 900) => pause(ms);
const section = '#character-voice-controls';
const reveal = async controls => { await controls.locator(section).first().evaluate(node => node.scrollIntoView({ block: 'start' })); await settle(300); };
/** What of the section runs past the right edge of the view, and any text box that holds more than it shows (the narrow window must not scroll sideways). */
const clipped = controls => controls.evaluate(() => {
  const root = document.querySelector('#character-voice-controls'); if (!root) return null;
  const view = document.documentElement.clientWidth, out = [];
  for (const node of root.querySelectorAll('*')) {
    if (node.closest('[hidden]')) continue;
    const b = node.getBoundingClientRect(); if (!b.width || !b.height) continue;
    if (b.right > view + 1) out.push({ node: `${node.tagName.toLowerCase()}#${node.id || String(node.className).split(' ')[0]}`, past: Math.round(b.right - view) });
  }
  const sections = root.getBoundingClientRect();
  return { cut: out.slice(0, 10), sectionRight: Math.round(sections.right), view, pageScrollsSideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
});
const grab = async (controls, name) => { await reveal(controls); await writeFile(path.join(output, `${name}.png`), await controls.screenshot()); };
const form = controls => controls.evaluate(() => ({
  provider: document.getElementById('character-voice-provider')?.value,
  instrument: document.getElementById('character-voice-instrument-pick')?.value,
  pitch: document.getElementById('character-voice-instrument-pitch')?.value,
  pitchWords: document.getElementById('character-voice-instrument-pitch-value')?.value,
  pitchAria: document.getElementById('character-voice-instrument-pitch')?.getAttribute('aria-valuetext'),
  instrumentShown: !document.getElementById('character-voice-instrument')?.hidden,
  autoShown: !document.getElementById('character-voice-instrument-auto')?.hidden,
  ready: document.getElementById('character-voice-ready')?.textContent,
  peekShown: !document.getElementById('character-voice-peek')?.hidden,
  tryCalm: document.getElementById('character-voice-instrument-try-calm')?.textContent,
  tryHappy: document.getElementById('character-voice-instrument-try-happy')?.textContent,
  save: document.getElementById('character-voice-save')?.disabled,
}));
const choose = (controls, id, value) => controls.evaluate(([nodeId, v]) => { const node = document.getElementById(nodeId); node.value = v; node.dispatchEvent(new Event('change', { bubbles: true })); }, [id, value]);
const slide = (controls, value) => controls.evaluate(v => { const node = document.getElementById('character-voice-instrument-pitch'); node.value = String(v); node.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const open = async controls => {
  await navigateControlPage(controls, 'characters', { target: 'character-voice-controls' }).catch(async () => navigateControlPage(controls, 'characters'));
  await controls.locator(section).waitFor({ state: 'attached', timeout: 20_000 });
};

/** One scene as it is, in both themes, in the default window and the smallest one. */
async function looks(controls, tag, scene, { narrowToo = true } = {}) {
  const key = `${tag}-${scene}`;
  report.scenes[key] = { form: await form(controls) };
  for (const [sizeName, dims] of [['default', DEFAULT], ...(narrowToo ? [['narrow', SMALLEST]] : [])]) {
    await size(...dims); await settle(800);
    for (const mode of ['light', 'dark']) {
      await theme(mode); await controls.emulateMedia({ colorScheme: null }); await settle(400);
      await grab(controls, `${key}-${mode}-${sizeName}`);
      if (mode === 'light') report.scenes[key][`clipped-${sizeName}`] = await clipped(controls);
    }
  }
  await theme('light'); await controls.emulateMedia({ colorScheme: null }); await size(...DEFAULT); await settle(500);
}

try {
  for (const language of languages) {
    const tag = language === 'en' ? 'en' : 'zh';
    // Each language starts from its own fresh profile (the zh run saves her instrument voice for the last scenes).
    profile = path.join(temp, `profile-${tag}`); await mkdir(profile, { recursive: true }); env.MMD_DESK_USER_DATA = profile;
    // 1. One launch to choose the language (it takes effect when the app starts).
    let started = await launch();
    await started.controls.evaluate(code => window.desktop.setUiLanguage(code), language);
    await pause(500); await closeElectron(app); app = null;
    // That first start already showed (and marked) the one-time line: clear the mark so the next start shows it as a new user would see it.
    // (Playwright makes every page say it has the focus, so here the line also comes in a hidden window; a real start waits until the window is in front of the user.)
    { const file = path.join(profile, 'settings.json'), kept = JSON.parse(await readFile(file, 'utf8')); if (kept.tts) delete kept.tts.instrumentIntroduced; await writeFile(file, JSON.stringify(kept)); }

    // 2. Freshly started: the one-time line about her instrument voice (her bundled card has Drama 3 and no key, so her instrument speaks).
    started = await launch();
    const { controls } = started;
    await size(...DEFAULT); await settle(2500);
    report.scenes[`${tag}-intro-line`] = { toast: await controls.evaluate(() => document.querySelector('#toast')?.textContent ?? null), text: await controls.evaluate(() => (document.body.innerText.match(/[^\n]*(instrument voice|乐器声)[^\n]*/g) ?? []).slice(0, 4)) };
    await writeFile(path.join(output, `${tag}-intro-line.png`), await controls.screenshot());
    report.scenes[`${tag}-home-card-paid`] = { text: await controls.evaluate(() => document.querySelector('[data-home-card="her"] .home-card-line')?.textContent ?? null) };
    await writeFile(path.join(output, `${tag}-home-card-paid.png`), await controls.locator('[data-home-card="her"]').screenshot()).catch(error => report.errors.push(String(error.message).slice(0, 200)));
    await open(controls); await settle(1500);
    // 3. Her paid voice with no key: her instrument stands in; the button is folded.
    await looks(controls, tag, 'paid-no-key');
    await controls.locator('#character-voice-peek').click(); await settle(500);
    await looks(controls, tag, 'paid-no-key-opened');
    // 4. Her instrument voice chosen: the instrument, the automatic pitch, the preview.
    await choose(controls, 'character-voice-provider', 'instrument'); await settle(500);
    await looks(controls, tag, 'instrument');
    // 5. Her own pitch: a value you can read, and the button back to automatic.
    await choose(controls, 'character-voice-instrument-pick', 'ocarina'); await slide(controls, 3); await settle(400);
    await looks(controls, tag, 'instrument-own-pitch');
    await controls.locator('#character-voice-save').click(); await settle(1200); // her card now names her instrument voice (the next start shows the plain line)
    await slide(controls, -12); await settle(300); await grab(controls, `${tag}-instrument-pitch-low`);
    await slide(controls, 12); await settle(300); await grab(controls, `${tag}-instrument-pitch-high`);
    // 6. A preview playing: the playing one reads 停止/Stop and the other stays; then stop it.
    await slide(controls, 3);
    await controls.locator('#character-voice-instrument-try-happy').click(); await settle(500);
    report.scenes[`${tag}-playing`] = { form: await form(controls) };
    await grab(controls, `${tag}-instrument-playing-light-default`);
    await controls.locator('#character-voice-instrument-try-happy').click(); await settle(400);
    report.scenes[`${tag}-after-stop`] = { form: await form(controls) };
    // 7. The system voice: none of the three.
    await choose(controls, 'character-voice-provider', 'system'); await settle(500);
    await looks(controls, tag, 'system', { narrowToo: false });
    await closeElectron(app); app = null;

    // 8. Her card names her instrument voice and the line was never shown: the plain one-time line (no key notice beside it), and the home card names the instrument.
    const settingsFile = path.join(profile, 'settings.json');
    const saved = JSON.parse(await readFile(settingsFile, 'utf8'));
    if (saved.tts) delete saved.tts.instrumentIntroduced;
    await writeFile(settingsFile, JSON.stringify(saved));
    started = await launch();
    await size(...DEFAULT); await settle(2500);
    report.scenes[`${tag}-intro-own`] = { toast: await started.controls.evaluate(() => document.querySelector('#toast')?.textContent ?? null), text: await started.controls.evaluate(() => (document.body.innerText.match(/[^\n]*(instrument voice|乐器声)[^\n]*/g) ?? []).slice(0, 4)) };
    await writeFile(path.join(output, `${tag}-intro-own.png`), await started.controls.screenshot());
    report.scenes[`${tag}-home-card-instrument`] = { text: await started.controls.evaluate(() => document.querySelector('[data-home-card="her"] .home-card-line')?.textContent ?? null) };
    await writeFile(path.join(output, `${tag}-home-card-instrument.png`), await started.controls.locator('[data-home-card="her"]').screenshot()).catch(error => report.errors.push(String(error.message).slice(0, 200)));
    await closeElectron(app); app = null;
  }
} catch (error) {
  report.fatal = String(error?.stack ?? error).slice(0, 1500);
  process.exitCode = 1;
} finally {
  disarm?.();
  if (app) await closeElectron(app).catch(() => {});
  await writeFile(path.join(output, 'numbers.json'), JSON.stringify(report, null, 2));
  console.log(`pictures and numbers.json in ${output}${report.fatal ? `\nFAILED: ${report.fatal}` : ''}`);
}
