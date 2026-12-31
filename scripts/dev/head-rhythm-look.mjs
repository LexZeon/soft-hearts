#!/usr/bin/env node
// I-269 待着时头的节奏 (docs/claude/2026-12-01-head-rhythm.md): pictures of the real small window, in an isolated temporary profile, on the
// bundled Gene: nobody comes, she looks at the cursor, she is called back from looking around, you type (conversation), sad and happy, and
// the same with the setting off. Builds nothing (run the build first). Same isolation as jelly-look.mjs: a fresh temporary profile, an inert
// Claude Code path, deleted at the end. The cursor is not the real one: the app's own answer to "where is the cursor" is replaced in this
// test process, so nothing is moved or clicked on the desktop. The mood of the last scenes is the mood view sent to the small window again
// with other numbers (nothing is saved).
//   node scripts/dev/head-rhythm-look.mjs [--out DIR] [--only alone,cursor]
// Output: .local/head-rhythm/look/<scene>.png (a strip of frames, 0.5 s apart) and numbers.json (per frame: how far her face moved).
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const output = path.resolve(root, arg('--out', '.local/head-rhythm/look')), only = arg('--only', '').split(',').filter(Boolean);
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-head-rhythm-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# head rhythm look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE', 'PROGRAMFILES']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the launcher's existing variable name
const report = { output, scenes: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const COLUMNS = 8, STEP_MS = 500;
let app;
const disarm = armSmokeWatchdog(() => app ?? null, 540_000, 'head-rhythm-look');
try {
  app = await electron.launch({ args: ['.'], cwd: root, env });
  // The two windows, whichever opens first.
  const find = async wanted => { for (let i = 0; i < 80; i++) { for (const one of app.windows()) { const mode = await one.evaluate(() => document.readyState !== 'loading' && !!window.desktop ? document.body.classList.contains('pet-mode') || document.documentElement.classList.contains('pet-root') : null).catch(() => null); if (mode === wanted) return one; } await pause(500); } throw new Error('a window is missing'); }; // no-pet-ok: existing class names
  await app.firstWindow();
  await pause(3000);
  const page = await find(true), controls = await find(false);
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text().slice(0, 300)); });
  for (let i = 0; i < 80; i++) { if (await page.evaluate(() => [...document.querySelectorAll('canvas')].some(c => c.dataset.presence === 'shown' || Number(c.dataset.presence) >= 1 || c.dataset.modelReady === 'true')).catch(() => false)) break; await pause(500); }
  // The cursor this test says, not the desktop's; a bigger window so her face is readable.
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    globalThis.__cursor = { x: 0, y: 0 };
    ipcMain.removeHandler('desk:pointer');
    ipcMain.handle('desk:pointer', () => globalThis.__cursor);
    for (const win of BrowserWindow.getAllWindows()) if (win.isAlwaysOnTop()) win.setBounds({ width: 640, height: 900 });
  });
  const cursor = (x, y) => app.evaluate((_electron, at) => { globalThis.__cursor = at; }, { x, y });
  const setting = async level => { const s = await controls.evaluate(() => window.desktop.getSettings()); await controls.evaluate(([value, next]) => window.desktop.saveSettings({ ...value, headRhythm: next, camera: { ...value.camera, distance: 22, targetY: 16.5, targetX: 0, yaw: 0, pitch: 0 }, pet: { ...value.pet, followMouse: true, fps: 60 } }), [s, level]); }; // no-pet-ok: the settings field
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true)); // the canvas readouts (this profile only)
  await page.addStyleTag({ content: '[class*="gaze-debug"], [id*="gaze-debug"], [data-gaze-debug] { display: none !important; }' });
  const readout = () => page.evaluate(() => JSON.parse([...document.querySelectorAll('canvas')].map(c => c.dataset.headRhythm).find(Boolean) ?? 'null')).catch(() => null);
  await setting('mid');
  await pause(6000); // the model, the idle, the window's fade
  const clip = { x: 70, y: 150, width: 500, height: 525 };
  async function scene(name, seconds, script) {
    const shots = [];
    const start = Date.now();
    for (let i = 0; Date.now() - start < seconds * 1000; i++) {
      await script((Date.now() - start) / 1000);
      shots.push({ t: (Date.now() - start) / 1000, r: await readout(), png: (await page.screenshot({ clip, omitBackground: true })).toString('base64') });
      await pause(Math.max(0, (i + 1) * STEP_MS - (Date.now() - start)));
    }
    // One strip: every frame small, its time under it (drawn in the control window's page, saved as a file).
    const strip = await controls.evaluate(async ([frames, columns]) => {
      const w = 200, h = 210, rows = Math.ceil(frames.length / columns), canvas = document.createElement('canvas');
      canvas.width = w * columns; canvas.height = (h + 16) * rows;
      const g = canvas.getContext('2d');
      g.fillStyle = 'rgb(236,240,244)'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = 'rgb(20,20,20)'; g.font = '12px sans-serif';
      for (const [i, f] of frames.entries()) {
        const img = new Image(); img.src = 'data:image/png;base64,' + f.png; await img.decode();
        const x = (i % columns) * w, y = Math.floor(i / columns) * (h + 16);
        g.drawImage(img, x, y, w, h); g.fillText(f.t.toFixed(1) + ' s ' + (f.r ? f.r.state + ' ' + (f.r.place ?? f.r.busy ?? '') + ' y' + f.r.yaw.toFixed(0) + ' r' + f.r.roll.toFixed(0) + ' p' + f.r.pitch.toFixed(0) : ''), x + 4, y + h + 12);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, [shots, COLUMNS]);
    await writeFile(path.join(output, `${name}.png`), Buffer.from(strip, 'base64'));
    report.scenes[name] = { frames: shots.length, readout: shots.map(s => s.r) };
    console.log(name, shots.length, 'frames');
  }
  // What she is told of her mood, sent again every half second: her own life off (she is with you), the numbers of the scene.
  let told = { primary: 'calm', values: {} };
  const tell = async () => {
    const view = await controls.evaluate(() => window.desktop.getMood()).catch(() => null);
    if (!view) return;
    const next = { ...view, revision: view.revision + 1, snapshot: { ...view.snapshot, primary: told.primary, phase: 'idle', cue: null, values: { ...view.snapshot.values, ...told.values } } };
    delete next.herLife; delete next.herNeed;
    await app.evaluate(({ BrowserWindow }, value) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.send('desk:mood', value); }, next);
  };
  const alone = async () => { await cursor(0.25, -0.9); for (let i = 0; i < 100; i++) { await tell(); if ((await readout())?.state === 'own') return; await pause(400); } report.errors.push('never alone'); };
  const type = value => page.evaluate(text => { const box = document.getElementById('chat-input'); if (box) { box.value = text; document.dispatchEvent(new CompositionEvent(text ? 'compositionstart' : 'compositionend')); box.dispatchEvent(new Event('input', { bubbles: true })); } }, value);
  const SCENES = [
    ['alone', 24, alone, tell],
    ['cursor', 22, async () => { await cursor(0.8, -0.3); await pause(1500); }, async t => { await tell(); await cursor(0.8 + 0.02 * (Math.floor(t) % 2), -0.3); }],
    ['called-back', 9, async () => { await alone(); await pause(4000); }, async t => { await tell(); if (t > 3) await cursor(-0.8 + 0.02 * (Math.floor(t) % 2), 0.4); }],
    ['chat', 12, async () => { await alone(); await pause(3000); await type('在吗'); }, async t => { await tell(); if (t > 9) await type(''); }],
    ['sad', 18, async () => { await type(''); told = { primary: 'sad', values: { D: 25, O: 45, E: 30, N: 30, C: 50 } }; await pause(16_000); await alone(); }, tell],
    ['happy', 18, async () => { told = { primary: 'happy', values: { D: 80, O: 65, E: 65, N: 78, C: 40 } }; await alone(); }, tell],
    ['off', 16, async () => { told = { primary: 'calm', values: {} }; await setting('off'); await cursor(0.25, -0.9); await pause(6000); }, tell],
  ];
  for (const [name, seconds, before, script] of SCENES) if (!only.length || only.includes(name)) { await before(); await scene(name, seconds, script); }
} catch (error) {
  report.errors.push(String(error?.stack ?? error));
  console.error(error);
  process.exitCode = 1;
} finally {
  disarm();
  await closeElectron(app);
  await writeFile(path.join(output, 'numbers.json'), JSON.stringify(report, null, 1));
  await rm(temp, { recursive: true, force: true }).catch(() => {});
  console.log('errors', report.errors.length, report.errors.slice(0, 3));
}
