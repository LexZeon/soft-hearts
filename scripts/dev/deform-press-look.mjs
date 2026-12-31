#!/usr/bin/env node
// The soft layer's press (贴, src/stage/deform/press/, docs/claude/2026-12-04-deform-press.md): look at it on the bundled models in the real
// app, in an isolated temporary profile. Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as
// deform-box-look.mjs; no mouse, no keys (nothing cancels her), no Claude (a placeholder path).
//   node scripts/dev/deform-press-look.mjs [--models Gene,Mumi,One] [--skip-window] [--skip-full] [--amount 0.08] [--keep]
// For each model:
//  - the small window as the user has it (716 x 912, camera distance 47.3, targetY 17.9, targetZ -31.8), seen from the front (the window's
//    camera turns about a point far behind her: at 12 degrees of yaw she is already out of the window, so no side view there): 「试一下」 (she leans in, her face to the glass, back), the held frame drawn twice, the press's numbers at zero and
//    as they are: [off | on | difference x8], to the pixel (`window-<view>-try`);
//  - full screen: a kiss (the director's own plan, sent to the page as the host would; one to her right, one to her left), held:
//    first with the press off (she stops where she always does), then on (she comes the press closer): `kiss-<side>-off.png` and
//    `kiss-<side>-on.png` (the same crop), and the held frame with the press on drawn twice (flat zeroed | as it is | x8): only the flattening.
//    The approach midway too (`kiss-<side>-approach`), the press on.
// Press v2 B (docs/claude/2026-12-05-deform-press-v2.md): the glass fog is on the window, not in the canvas, so each kiss also takes the window itself
//  (scripts/lib/press-fog-look.mjs): `<model>-kiss-<side>-fog-dark|light.png` = [off | press without fog | press with fog], the fog's opacity over
//  the kiss in the report (`kiss-<side>-fog-series`), a hug's fog (`hug-fog`, always 0), the small window's fog (`<model>-window-front-fog-*`). --out <dir> as below.
// Output: .local/deform-press/<time>/ with report.json (the press's numbers at each shot, pixels changed, her head's size on screen).
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, importModelFile, lookLaunch } from '../lib/look-launch.mjs';
import { installGlReplay } from '../lib/gl-replay.mjs';
import { fogSeries, sideBySide, windowShots } from '../lib/press-fog-look.mjs';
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
const models = modelFile ? ['file'] : arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.08'));
const { tsImport } = await import('tsx/esm/api');
const { planCloseMoment } = await tsImport('../../shared/unbound/close-moments/index.ts', import.meta.url);
const { NEUTRAL_MOOD } = await tsImport('../../shared/unbound/director.ts', import.meta.url);
const output = arg('--out', null) ? path.resolve(arg('--out', null)) : path.join(root, '.local', 'deform-press', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-deform-press-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# deform press look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 25 * 60_000, 'deform-press-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };
const FLAT = { shDeformPressSize: [0, 0, 0, 0] };

/** The frame drawn once per set of numbers, cut to `clip` (CSS px), side by side; with two sets a third panel: their difference x8. */
async function frames(page, selector, name, clip, sets) {
  try {
    const r = await page.evaluate(async ([sel, c, list]) => {
      const drawn = await window.__glReplay(sel, list), from = drawn.images[0], k = from.width / drawn.clientWidth;
      const full = { x: 0, y: 0, width: drawn.clientWidth, height: from.height / k }, box = c ? { x: Math.max(0, c.x), y: Math.max(0, c.y), width: Math.min(c.width, full.width - Math.max(0, c.x)), height: Math.min(c.height, full.height - Math.max(0, c.y)) } : full;
      const w = Math.round(box.width * k), h = Math.round(box.height * k), x0 = Math.round(box.x * k), y0 = Math.round(box.y * k);
      const cut = image => { const to = document.createElement('canvas'); to.width = w; to.height = h; const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, w, h); g.drawImage(image, -x0, -y0); return [to, g.getImageData(0, 0, w, h)]; };
      const cuts = drawn.images.map(cut), panels = cuts.length === 2 ? 3 : cuts.length, out = document.createElement('canvas'); out.width = w * panels; out.height = h;
      const g = out.getContext('2d'); cuts.forEach(([canvas], i) => g.drawImage(canvas, w * i, 0));
      let changed = 0, most = 0;
      if (cuts.length === 2) {
        const [A, B] = [cuts[0][1], cuts[1][1]], diff = g.createImageData(w, h);
        for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d > 2) { changed++; most = Math.max(most, d); } const v = Math.min(255, d * 8); diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = v; diff.data[i + 3] = 255; }
        g.putImageData(diff, w * 2, 0);
      }
      return { png: out.toDataURL('image/png'), changed, most, size: [w, h] };
    }, [selector, clip ?? null, sets]);
    await writeFile(path.join(output, `${name}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    return { changed: r.changed, most: r.most, size: r.size };
  } catch (error) { report.errors.push(`${name}: ${error.message.slice(0, 300)}`); return null; }
}

// The soft layer's settings, saved the way the settings page saves them and nothing more: full screen takes them with its scene, which that save
// now sends (found here on 2026-12-04: a physics update alone sent none, so a tool switched while she was in full screen showed from the next
// scene on; this script then saved the settings again to get one). `full-<side>-on-set` in the report says the press is on in full screen.
const setDeform = (controls, press) => controls.evaluate(async p => {
  await window.desktop.setModelPhysicsSettings({ deform: { enabled: true, tools: { grab: { enabled: false }, puff: { enabled: false }, spot: { enabled: false }, box: { enabled: false }, press: p } } });
}, press);
const round = s => s && Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v]));

try {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile })); // --exe: a packaged candidate (scripts/lib/look-launch.mjs)
  await assertOnProfile(app, profile);
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('console', m => { if (m.type() === 'error') report.errors.push(`${page.url().split('/').pop()}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true)); // the small window's canvas says the soft layer's numbers only then
  const companion = await poll(async () => app.windows().find(p => /[?&]pet\b/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  await app.evaluate(({ ipcMain }) => { globalThis.__cursor = { x: 0.1, y: 0.2 }; ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => globalThis.__cursor); });

  for (const model of models) {
    if (modelFile && !await importModelFile(app, controls, modelFile)) { report.errors.push('the model file was not loaded'); break; }
    const card = modelFile ? null : list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    await pause(5000);
    await setDeform(controls, { enabled: true, amount });
    if (!has('--skip-window')) await smallWindow(controls, companion, model);
    if (!has('--skip-full')) await fullScreen(controls, model);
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

async function smallWindow(controls, companion, model) {
  await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
  await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) if (win.isAlwaysOnTop() && win.webContents.getURL().includes('pet')) win.setBounds({ width: 716, height: 912 }); }); // no-pet-ok: the companion window's URL flag
  const read = () => companion.evaluate(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null')?.tools?.press ?? null);
  // Seen as the user has her. Head on, a press toward the viewer shows only in the outline and a little of the shading (the normals are not
  // changed); the kiss's own turn (full screen, to her right and left) is the view from a little to her side.
  for (const [view, yaw] of [['front', 0]]) {
    await controls.evaluate(async y => { const s = await window.desktop.getSettings(); window.__camera ??= s.camera; await window.desktop.saveSettings({ ...s, camera: { ...window.__camera, yaw: y, distance: 47.3, targetY: 17.9, targetZ: -31.8 } }, { model: null, motion: null }); }, yaw).catch(error => report.errors.push(`${model} camera: ${error.message}`));
    await pause(3500);
    await installGlReplay(companion);
    const spot = await poll(() => companion.evaluate(() => { const c = document.querySelector('#stage canvas'), r = JSON.parse(c.dataset.interactionRegion ?? 'null'); return r ? { x: r.x, y: r.y, w: r.referenceWidth } : null; }), 15_000);
    if (!spot) { note(model, `window-${view}`, 'her head is not on screen'); continue; }
    const w = spot.w, head = { x: spot.x - 1.2 * w, y: spot.y - 1.1 * w, width: 2.4 * w, height: 2.6 * w };
    note(model, `window-${view}-headPx`, Math.round(w));
    note(model, `window-${view}-try`, await controls.evaluate(() => window.desktop.trySoft('press')));
    // Frame by frame while she leans in (the first press also compiles its shader: give it the time), then the held moment drawn twice.
    note(model, `window-${view}-try-frames`, await companion.evaluate(() => new Promise(resolve => { const out = []; const step = () => { const s = JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null'); out.push([Math.round(performance.now()), s?.tools?.press?.asked, s?.tools?.press?.shown]); if (out.length < 40) requestAnimationFrame(step); else resolve(out.filter((_, i) => i % 5 === 0)); }; requestAnimationFrame(step); })));
    const held = await poll(async () => { const s = await read(); return s && s.trial === 1 && s.depth > 0 && Math.abs(s.depth - s.shown) < 1e-3 ? s : null; }, 4000, 50);
    note(model, `window-${view}-try-held`, { ...await frames(companion, '#stage canvas', `${model}-window-${view}-try`, head, [FLAT, {}]), press: round(held ?? await read()) });
    // The glass fog in 「试一下」 (same view as full screen): the window with and without it, on a dark and a light backdrop.
    const fogShot = await windowShots(companion, head, true).catch(error => { report.errors.push(`${model} window fog: ${error.message.slice(0, 200)}`); return null; });
    if (fogShot) {
      note(model, `window-${view}-fog`, { ...fogShot.fog, hits: fogShot.hits });
      for (const [name, solid] of [['dark', '#3a4656'], ['light', '#d9dee6']]) await writeFile(path.join(output, `${model}-window-${view}-fog-${name}.png`), await sideBySide(controls, [fogShot.hidden, fogShot.shown], solid));
    }
    await poll(async () => { const s = await read(); return s && s.trial === 0 ? s : null; }, 6000);
  }
  await controls.evaluate(async () => { const s = await window.desktop.getSettings(); await window.desktop.saveSettings({ ...s, camera: { ...window.__camera, yaw: 0, distance: 47.3, targetY: 17.9, targetZ: -31.8 } }, { model: null, motion: null }); }).catch(() => {});
}

/** A hug with the press on never has a fog (it never presses): the largest opacity over the whole hug. */
async function hugFog(controls, out, model, phase) {
  await setDeform(controls, { enabled: true, amount }); await pause(1500);
  await poll(async () => !(await phase()).active, 20_000);
  const plan = planCloseMoment({ kind: 'hug', after: 'grin', via: 'own', mood: { ...NEUTRAL_MOOD, O: 78, E: 65, D: 60 }, label: 'close' }, () => 0.4);
  const series = fogSeries(out, phase);
  await app.evaluate(({ BrowserWindow }, command) => { for (const win of BrowserWindow.getAllWindows()) if (win.webContents.getURL().includes('unbound')) win.webContents.send('unbound:peek', command); }, { type: 'start', id: 'press-look-hug', plan, trial: true, armAfterMs: 0 });
  const reached = !!await poll(async () => (await phase()).phase === 'hold', 20_000, 50);
  await poll(async () => !(await phase()).active, 25_000);
  const summary = await series.done();
  note(model, 'hug-fog', { reached, max: summary.max });
}

async function fullScreen(controls, model) {
  await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
  const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
  const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
  if (!ready) { note(model, 'full', 'did not start'); return; }
  await pause(6000);
  await installGlReplay(out);
  const read = () => out.evaluate(() => { const s = window.__unboundProbe.soft(); return s ? { ...s.tools.press, gain: s.gain, usable: s.status.find(t => t.tool === 'press')?.usable ? 1 : 0 } : null; }), phase = () => out.evaluate(() => window.__unboundProbe.peek());
  for (const [side, random] of [['right', 0.3], ['left', 0.7]]) {
    const plan = planCloseMoment({ kind: 'kiss', after: 'grin', via: 'own', mood: { ...NEUTRAL_MOOD, O: 78, E: 65, D: 60 }, label: 'close' }, () => random);
    let offClip = null, offShot = null; // the press-on kiss is cut the same as the off one: what changed is where she is and how flat
    for (const on of [false, true]) {
      await setDeform(controls, { enabled: on, amount }); await pause(1500);
      note(model, `full-${side}-${on ? 'on' : 'off'}-set`, round(await read()));
      await poll(async () => !(await phase()).active, 20_000);
      const id = `press-look-${side}-${on ? 'on' : 'off'}`;
      const series = on ? fogSeries(out, phase) : null; // the fog's opacity from the start of the kiss to a few seconds after she has left
      await app.evaluate(({ BrowserWindow }, command) => { for (const win of BrowserWindow.getAllWindows()) if (win.webContents.getURL().includes('unbound')) win.webContents.send('unbound:peek', command); }, { type: 'start', id, plan, trial: true, armAfterMs: 0 });
      const crop = async () => { const h = await out.evaluate(() => window.__unboundProbe.headSpot()); const r = (h?.r ?? h?.radius ?? 200) * 1.6; return h ? { x: h.x - r, y: h.y - r, width: 2 * r, height: 2 * r } : null; };
      if (on && await poll(async () => (await phase()).phase === 'lean', 15_000, 50)) {
        await pause(700); const s = await read();
        note(model, `kiss-${side}-approach`, { ...await frames(out, 'canvas', `${model}-kiss-${side}-approach`, await crop(), [FLAT, {}]), press: round(s) });
      }
      const holding = await poll(async () => (await phase()).phase === 'hold', 20_000, 50);
      if (!holding) { note(model, `kiss-${side}-${on ? 'on' : 'off'}`, { reached: false, peek: await phase() }); series?.stop(); continue; }
      await pause(on ? 1200 : 600); // with the press on the fog has had its second by now (the press shows from the last half of the arrival)
      const clip = on && offClip ? offClip : await crop(), s = await read();
      if (!on) offClip = clip;
      note(model, `kiss-${side}-${on ? 'on' : 'off'}`, { ...await frames(out, 'canvas', `${model}-kiss-${side}-${on ? 'on' : 'off'}`, clip, [{}]), clip, press: round(s) });
      if (on) note(model, `kiss-${side}-flat`, { ...await frames(out, 'canvas', `${model}-kiss-${side}-flat`, clip, [FLAT, {}]), press: round(s) });
      // The whole window as the user sees it (the fog is on the window, not in the canvas): the same moment with the fog hidden and shown, cut the same.
      const page = await windowShots(out, clip, on);
      if (!on) offShot = page.shown;
      else {
        note(model, `kiss-${side}-fog`, { ...page.fog, hits: page.hits });
        if (offShot) for (const [name, solid] of [['dark', '#3a4656'], ['light', '#d9dee6']])
          await writeFile(path.join(output, `${model}-kiss-${side}-fog-${name}.png`), await sideBySide(controls, [offShot, page.hidden, page.shown], solid));
      }
      await poll(async () => !(await phase()).active, 20_000);
      if (series) note(model, `kiss-${side}-fog-series`, await series.done());
    }
  }
  await hugFog(controls, out, model, phase);
  // The quality tier she ended at and every tier change of this stretch: a canvas that changed size between the scenes (12-04, on a busy machine) is then explained by the numbers.
  note(model, 'full-perf', await out.evaluate(() => ({ ...window.__unboundProbe.perf(), journal: JSON.parse(localStorage.getItem('unbound.perf.journal.v1') ?? '[]') })).catch(error => String(error?.message ?? error).slice(0, 120)));
  await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
  await pause(4500);
}
