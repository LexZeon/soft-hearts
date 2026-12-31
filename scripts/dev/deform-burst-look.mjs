#!/usr/bin/env node
// Twelve real drawn head crops during one small-window trial (「试一下」's first two seconds), on one sheet: what a tool looks like in motion,
// which the other look scripts' stills do not show. Built source by default; --exe takes a packaged candidate. From Codex (C-460, 12-04);
// run on a candidate's packaged program with a bundled model and with --model-file before it was taken in.
//   node scripts/dev/deform-burst-look.mjs --tool sway|eyes|press --amount max [--exe <candidate exe>] [--model-file <file>] [--out <dir>]
// A sheet of a model that is not bundled goes outside the repository (--out); its frames.json calls the model "file".
import { _electron as electron } from 'playwright';
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { lookLaunch, assertOnProfile, importModelFile } from '../lib/look-launch.mjs';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { armGlBurst } from '../lib/gl-replay.mjs';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: opt } = parseArgs({ options: { tool: { type: 'string', default: 'sway' }, exe: { type: 'string' },
  'model-file': { type: 'string' }, out: { type: 'string' }, amount: { type: 'string' }, help: { type: 'boolean' } } });
if (opt.help) {
  console.log('node scripts/dev/deform-burst-look.mjs [--tool sway|eyes|press] [--amount number|max] [--exe candidate.exe] [--model-file model.pmx|model.vrm] [--out directory]');
  process.exit(0);
}
const tool = opt.tool, ranges = { sway: [0, 1, 0.6], eyes: [0, 1, 0.5], press: [0.02, 0.08, 0.05] };
if (!Object.hasOwn(ranges, tool)) throw Error('Unknown tool ' + tool);
const [lo, hi, normal] = ranges[tool], amount = opt.amount === 'max' ? hi : Number(opt.amount ?? normal);
if (!Number.isFinite(amount) || amount < lo || amount > hi) throw Error('Expected --amount in [' + lo + ', ' + hi + '] or max.');
const exe = opt.exe ? await realpath(opt.exe) : null; // a candidate's program; lookLaunch refuses an installed build
if (!exe) await Promise.all(['dist/index.html', 'dist-electron/main.cjs'].map(f => stat(path.join(root, f))));
const modelFile = opt['model-file'] ? await realpath(opt['model-file']) : null;
if (modelFile && !/\.(pmx|vrm)$/i.test(modelFile)) throw Error('Expected a .pmx or .vrm model.');
const outputRoot = path.resolve(opt.out ?? path.join(root, '.local', 'deform-burst'));
await mkdir(outputRoot, { recursive: true });
const out = await mkdtemp(path.join(outputRoot, tool + '-'));
const temp = await mkdtemp(path.join(os.tmpdir(), 'sh-deform-burst-'));
let app;
const disarm = armSmokeWatchdog(() => app, 300_000, 'deform-burst-look');
try {
  const profile = path.join(temp, 'profile'), roaming = path.join(temp, 'AppData', 'Roaming'), local = path.join(temp, 'AppData', 'Local');
  await Promise.all([profile, roaming, local].map(dir => mkdir(dir, { recursive: true })));
  const placeholder = path.join(temp, 'no-claude.txt');
  await writeFile(placeholder, 'Isolated visual trial\n');
  const keep = new Set(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']);
  const env = withTestHome({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => keep.has(key.toUpperCase()))),
    USERPROFILE: temp, HOME: temp, APPDATA: roaming, LOCALAPPDATA: local, TEMP: temp, TMP: temp,
    CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: path.join(temp, 'claude'), CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex'),
    SOFT_HEARTS_CLAUDE_CODE_LINK: 'off', MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData: local }); // no-pet-ok: the isolated companion window
  const launch = lookLaunch({ exe, root, env, profile });
  if (!exe) launch.args.push('--user-data-dir=' + profile);
  app = await electron.launch(launch);
  await assertOnProfile(app, profile);
  console.log('isolated instance ready');
  const findPage = async accept => {
    for (const end = Date.now() + 30_000; Date.now() < end;) {
      const found = app.windows().find(p => accept(p.url()));
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    throw Error('Expected application window did not open.');
  };
  const controls = await findPage(url => /\/index\.html(?:$|[?#])/.test(url) && !/[?&]pet\b|unbound|physics-lab/.test(url)); // no-pet-ok: companion URL flag
  const companion = await findPage(url => /[?&]pet\b/.test(url)); // no-pet-ok: companion URL flag
  controls.setDefaultTimeout(25_000); companion.setDefaultTimeout(25_000);
  companion.on('pageerror', error => console.error('Companion renderer:', error.message));
  companion.on('console', m => { if (m.type() === 'error') console.error('Companion:', m.text().slice(0, 240)); });
  console.log('both windows ready');
  await controls.waitForFunction(async () => { try { return !!(await window.desktop?.getSettings())?.model?.url; } catch { return false; } }, undefined, { polling: 150, timeout: 30_000 });
  console.log('control API ready');
  // Keep the real cursor out of this trial, as in deform-sway-look.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('desk:pointer');
    ipcMain.handle('desk:pointer', () => ({ x: 0.1, y: 0.2 }));
  });
  console.log('test cursor ready');
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true));
  console.log('developer mode ready');
  console.log('awaiting a shown model');
  try { await companion.waitForFunction(() => document.querySelector('#stage canvas')?.dataset.presence === '1'); }
  catch (error) {
    console.error('Stage readiness:', await companion.evaluate(() => { const c = document.querySelector('#stage canvas'); return { hidden: document.hidden, canvas: !!c, presence: c?.dataset.presence, width: c?.width, clock: c?.dataset.frameClock?.slice(0, 420), status: document.getElementById('stage-status')?.textContent?.slice(0, 180) }; }));
    throw error;
  }
  const original = await controls.evaluate(async () => (await window.desktop.getSettings()).model?.path ?? '');
  if (modelFile && path.resolve(original).toLowerCase() !== modelFile.toLowerCase()) {
    // The host accepts the file before its mesh is ready. Witness the old model fading out and the new one fully shown.
    await companion.evaluate(() => {
      const c = document.querySelector('#stage canvas');
      window.__burstFaded = false;
      const observer = new MutationObserver(() => { if (c.dataset.presence !== '1') { window.__burstFaded = true; observer.disconnect(); } });
      observer.observe(c, { attributes: true, attributeFilter: ['data-presence'] });
    });
    if (!await importModelFile(app, controls, modelFile)) throw Error('Model import did not complete.');
    await companion.waitForFunction(() => window.__burstFaded && document.querySelector('#stage canvas')?.dataset.presence === '1', undefined, { timeout: 60_000 });
  } else if (!modelFile && !/(?:^|[\\/])gene\.pmx$/i.test(original)) throw Error('Fresh profile did not select the bundled Gene; use --model-file.');
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => /[?&]pet\b/.test(w.webContents.getURL())); // no-pet-ok: companion URL flag
    if (!win) throw Error('Companion window missing.');
    win.setBounds({ width: 716, height: 912 });
  });
  await controls.evaluate(async ([tool, amount]) => {
    const s = await window.desktop.getSettings();
    await window.desktop.saveSettings({ ...s, camera: { ...s.camera, yaw: 0, distance: 47.3, targetY: 17.9, targetZ: -31.8 } }, { model: null, motion: null });
    const tools = Object.fromEntries(['grab','puff','spot','box','sway','eyes','press'].map(k => [k, { enabled: k === tool }]));
    tools[tool].amount = amount;
    await window.desktop.setModelPhysicsSettings({ deform: { enabled: true, tools } });
  }, [tool, amount]);
  await companion.waitForFunction(tool => {
    const c = document.querySelector('#stage canvas'), s = JSON.parse(c?.dataset.softLayer || 'null');
    return c?.dataset.presence === '1' && c.dataset.interactionRegion && s?.gain >= 0.99 && s.tools?.[tool] && s.status?.some(x => x.tool === tool && x.usable);
  }, tool, { timeout: 30_000 });
  if (tool === 'press') {
    // The first visible contact may compile its material. Finish one unrecorded trial before arming the two-second capture.
    const warm = await controls.evaluate(() => window.desktop.trySoft('press'));
    if (warm !== 'shown') throw Error('Press warm-up: ' + warm);
    await companion.waitForFunction(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer).tools.press.trial === 1);
    await companion.waitForFunction(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer).tools.press.trial === 0);
  }
  // Require a fresh projection after the final camera/model change, not a stale ready-state rectangle.
  await companion.evaluate(() => new Promise((resolve, reject) => {
    const c = document.querySelector('#stage canvas');
    const observer = new MutationObserver(() => { clearTimeout(timer); observer.disconnect(); resolve(true); });
    const timer = setTimeout(() => { observer.disconnect(); reject(Error('Head projection did not refresh.')); }, 5000);
    observer.observe(c, { attributes: true, attributeFilter: ['data-interaction-region'] });
  }));
  await companion.evaluate(armGlBurst, tool);
  const answer = await controls.evaluate(t => window.desktop.trySoft(t), tool);
  if (answer !== 'shown') throw Error('Trial request: ' + answer);
  const capture = await companion.evaluate(() => window.__deformBurst);
  if (capture.error) throw Error(capture.error);
  const { png, ...data } = capture.value;
  await writeFile(path.join(out, 'burst.png'), Buffer.from(png.split(',')[1], 'base64'));
  await writeFile(path.join(out, 'frames.json'), JSON.stringify({ tool, amount, model: modelFile ? 'file' : 'Gene', clock: 'performance.now in ms since the first drawn active frame', ...data }, null, 2) + '\n');
  console.log(path.join(out, 'burst.png'));
} finally {
  try {
    const result = await closeElectron(app);
    if (!result.closed && !result.killed) throw Error('Could not confirm own Electron shutdown: ' + result.error);
    await rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  } finally { disarm(); }
}
