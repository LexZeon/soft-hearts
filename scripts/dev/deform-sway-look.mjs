#!/usr/bin/env node
// The soft layer's sway (src/stage/deform/sway/): look at it on the bundled models in the real app, in an isolated temporary profile. Builds
// nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as deform-box-look.mjs; only the page's own
// pointer events (CDP) are used, never the real mouse (here none at all: 「试一下」 turns her head by herself).
//   node scripts/dev/deform-sway-look.mjs [--models Gene,Mumi,One] [--only turn,extreme,still] [--amount 0.6] [--keep]
// For each model, in the small window as the user has it (716 x 912, camera distance 47.3, targetY 17.9, targetZ -31.8): one frame drawn twice,
// with the sway's numbers at zero and as they are (the same pose, the same frame: scripts/lib/gl-replay.mjs), so [off | on | difference x8]
// line up to the pixel. Scenes: standing still (the drift alone), four frames of her turning her head (「试一下」, a run of frames), and the
// hardest throws the drive allows (yaw, nod, roll, sideways) put into the shader at the cap, which is where a root crease or hair through her
// face or shoulder would show. Numbers: how many points move, the farthest any is drawn from where it is, in pixels and as a share of her head's width.
// Output: .local/deform-sway/<time>/ with report.json.
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, importModelFile, lookLaunch } from '../lib/look-launch.mjs';
import { installGlReplay } from '../lib/gl-replay.mjs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = name => process.argv.includes(name);
// --model-file <a .pmx or .vrm> looks at one other model instead of the bundled ones, --out <dir> puts the pictures somewhere else: for a
// model that is not ours to show, a folder outside the repository (scripts/lib/look-launch.mjs importModelFile).
const modelFile = arg('--model-file', null);
const models = modelFile ? ['file'] : arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.6')), only = arg('--only', '').split(',').filter(Boolean);
const wanted = scene => !only.length || only.includes(scene);
const output = arg('--out', null) ? path.resolve(arg('--out', null)) : path.join(root, '.local', 'deform-sway', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-deform-sway-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# deform sway look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 25 * 60_000, 'deform-sway-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };

const ZERO = { shDeformSwayLin: [0, 0, 0], shDeformSwayRot: [0, 0, 0] };

/** One frame drawn with each set of numbers, cut to `clip` (CSS px of the canvas), as [first | second | difference x8]; the difference's size. */
async function pair(page, selector, name, clip, a = ZERO, b = {}) {
  try {
    const r = await page.evaluate(async ([sel, c, va, vb]) => {
      const frames = await window.__glReplay(sel, [va, vb]), from = frames.images[0], k = from.width / frames.clientWidth;
      const full = { x: 0, y: 0, width: frames.clientWidth, height: from.height / k }, box = c ? { x: c.x, y: c.y, width: Math.min(c.width, full.width - c.x), height: Math.min(c.height, full.height - c.y) } : full, w = Math.round(box.width * k), h = Math.round(box.height * k), x0 = Math.round(box.x * k), y0 = Math.round(box.y * k);
      const cut = image => { const to = document.createElement('canvas'); to.width = w; to.height = h; const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, w, h); g.drawImage(image, -x0, -y0); return [to, g.getImageData(0, 0, w, h)]; };
      const [one, A] = cut(frames.images[0]), [two, B] = cut(frames.images[1]), out = document.createElement('canvas'); out.width = w * 3; out.height = h;
      const g = out.getContext('2d'), diff = g.createImageData(w, h); let changed = 0, most = 0;
      for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d > 2) { changed++; most = Math.max(most, d); } const v = Math.min(255, d * 8); diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = v; diff.data[i + 3] = 255; }
      g.drawImage(one, 0, 0); g.drawImage(two, w, 0); g.putImageData(diff, w * 2, 0);
      return { png: out.toDataURL('image/png'), changed, most, size: [w, h], scale: k };
    }, [selector, clip ?? null, a, b]);
    await writeFile(path.join(output, `${name}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    return { changed: r.changed, most: r.most, size: r.size };
  } catch (error) { report.errors.push(`${name}: ${error.message.slice(0, 300)}`); return null; }
}
/** What a frame's drawing costs (ms, the GPU waited for): the median and the 95th of every hundred. */
const cost = (page, selector) => page.evaluate(sel => window.__glReplayCost(sel, 90), selector).catch(error => ({ error: error.message.slice(0, 120) }));

const setDeform = (controls, tools, enabled = true) => controls.evaluate(([e, t]) => window.desktop.setModelPhysicsSettings({ deform: { enabled: e, tools: t } }), [enabled, tools]);
const SWAY = on => ({ grab: { enabled: false }, puff: { enabled: false }, spot: { enabled: false }, box: { enabled: false }, sway: { enabled: on, amount } });

try {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile })); // --exe: a packaged candidate (scripts/lib/look-launch.mjs)
  await assertOnProfile(app, profile);
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('console', m => { if (m.type() === 'error') report.errors.push(`${page.url().split('/').pop()}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true));
  const companion = await poll(async () => app.windows().find(p => /[?&]pet\b/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  // The cursor this test says (never the desktop's).
  await app.evaluate(({ ipcMain }) => { globalThis.__cursor = { x: 0.1, y: 0.2 }; ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => globalThis.__cursor); });
  for (const model of models) {
    if (modelFile && !await importModelFile(app, controls, modelFile)) { report.errors.push('the model file was not loaded'); break; }
    const card = modelFile ? null : list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    await pause(5000);
    await setDeform(controls, SWAY(true));
    if (!has('--skip-window')) {
      await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
      await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) if (win.isAlwaysOnTop() && win.webContents.getURL().includes('pet')) win.setBounds({ width: 716, height: 912 }); }); // no-pet-ok: the companion window's URL flag
      await controls.evaluate(async () => { const s = await window.desktop.getSettings(); window.__camera ??= s.camera; await window.desktop.saveSettings({ ...s, camera: { ...window.__camera, distance: 47.3, targetY: 17.9, targetZ: -31.8 } }, { model: null, motion: null }); }).catch(error => report.errors.push(`${model} camera: ${error.message}`));
      await pause(3500);
      await installGlReplay(companion);
      const read = () => companion.evaluate(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null'));
      note(model, 'window', await companion.evaluate(() => { const c = document.querySelector('#stage canvas'); return { css: [c.clientWidth, c.clientHeight], drawn: [c.width, c.height] }; }));
      await scenes(controls, companion, '#stage canvas', model, 'window', async () => (await read())?.tools?.sway, read);
    }
  }
} catch (error) { report.errors.push(String(error?.stack ?? error)); console.error(error); }
finally {
  await closeElectron(app);
  disarm();
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  if (!has('--keep')) await rm(temp, { recursive: true, force: true }).catch(() => {});
  console.log('errors', report.errors.length, report.errors.slice(0, 8));
  console.log('report', path.join(output, 'report.json'));
}


async function scenes(controls, page, selector, model, place, state, read) {
  const name = scene => `${model}-${place}-${scene}`;
  const spot = await poll(() => page.evaluate(() => { const c = document.querySelector('#stage canvas'), r = JSON.parse(c.dataset.interactionRegion ?? 'null'); return r ? { x: r.x, y: r.y, w: r.referenceWidth } : null; }), 15_000);
  if (!spot) { note(model, place, 'her head is not on screen'); return; }
  const w = spot.w, head = { x: Math.max(0, spot.x - 1.3 * w), y: Math.max(0, spot.y - 1.2 * w), width: 2.6 * w, height: 3.6 * w };
  note(model, `${place}-headPx`, Math.round(w));
  const until = async (ok, ms) => poll(async () => { const s = await state(); return s && ok(s) ? s : null; }, ms, 25);
  const px = s => s && { moved: Math.round(s.moved * 1e5) / 1e5, movedPx: Math.round(s.moved * w * 100) / 100, points: s.points, cap: s.cap, arm: s.arm, shownLin: s.shownLin, shownRot: s.shownRot, trial: Math.round(s.trial * 100) / 100 };
  const shot = async (scene, clip = head, a, b) => { const s = await state(); const r = await pair(page, selector, name(scene), clip, a, b); note(model, `${place}-${scene}`, { ...r, sway: px(s) }); };
  const first = await until(s => s.points > 0, 8000);
  note(model, `${place}-field`, first ? { points: first.points * 4, cap: first.cap, arm: first.arm } : 'the tool is not on this model');
  if (!first) return;
  if (wanted('still')) { await pause(1500); await shot('still'); }
  if (wanted('turn')) {
    note(model, `${place}-try`, await controls.evaluate(() => window.desktop.trySoft('sway')));
    // Her two quick head turns: four frames and the one after, taken at the turn's own clock.
    for (const [at, label] of [[0.45, 'a'], [0.8, 'b'], [1.2, 'c'], [1.75, 'd'], [2.3, 'e']]) { await until(s => s.trial > at || s.trial < 0, 6000); await shot(`turn-${label}`); }
    await until(s => s.trial < 0, 8000);
  }
  if (wanted('extreme')) {
    // The hardest throws, at the cap: the angle that moves the farthest point by the cap (cap / longest arm), and the position lag by the cap.
    const s = await state(), cap = s.cap, arm = s.arm, r = cap / arm;
    for (const [scene, b] of [['yaw', { shDeformSwayRot: [0, -r, 0] }], ['yaw-back', { shDeformSwayRot: [0, r, 0] }], ['nod', { shDeformSwayRot: [-r, 0, 0] }], ['nod-back', { shDeformSwayRot: [r, 0, 0] }], ['roll', { shDeformSwayRot: [0, 0, r] }], ['sideways', { shDeformSwayLin: [cap, 0, 0] }], ['forward', { shDeformSwayLin: [0, 0, -cap] }]])
      await shot(`extreme-${scene}`, head, ZERO, { ...ZERO, ...b });
  }
}
