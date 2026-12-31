#!/usr/bin/env node
// 「碰了才软」 (src/stage/jelly/): press her thigh in the companion window, hold, let go, and see what the jelly did, in the real app on an isolated
// temporary profile. Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Only the page's own pointer events,
// never the real mouse; no Claude (a placeholder path).
//   node scripts/dev/jelly-touch-look.mjs [--models Gene,Mumi,One] [--files a.vrm,b.vrm] [--at "0.44,0.62;0.4,0.6"] [--zoom 0.4] [--lift -0.1] [--drag 40,0] [--out dir] [--keep]
// --at: places on the canvas (parts of its width and height), the first that gives is the one used (hair and skirts are physics', they do not).
// For each model: before the touch, at its peak, held, just let go, settled. The three in the middle are one frame drawn twice (scripts/lib/gl-replay.mjs),
// the jelly's offsets at zero and as they are, so every pixel that differs is the jelly's: `<model>-<stage>.png` = as drawn, `<model>-<stage>-off.png` =
// without it. Before and after, report.json says how many of the frame's programs know the jelly at all (0: she is drawn exactly as without it), and how
// long the frames after the press took. `<model>-2-held-x5.png` is the held frame with the offsets five times as large: to see their shape, never what is shown.
// --drag: while held, the pointer goes this far (CSS px), as a hand does. Output: .local/jelly-touch/<time>/.
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, importModelFile, lookLaunch } from '../lib/look-launch.mjs';
import { installGlReplay } from '../lib/gl-replay.mjs';
import { withTestHome } from '../lib/test-home.mjs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const files = arg('--files', '').split(',').filter(Boolean), names = arg('--models', files.length ? '' : 'Gene,Mumi,One').split(',').filter(Boolean);
const places = arg('--at', '0.44,0.62').split(';').map(p => p.split(',').map(Number)), zoom = Number(arg('--zoom', '0.4')), lift = Number(arg('--lift', '-0.1')), [dragX, dragY] = arg('--drag', '0,0').split(',').map(Number);
const output = path.resolve(arg('--out', path.join(root, '.local', 'jelly-touch', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19))));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-jelly-touch-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# jelly touch look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 12 * 60_000, 'jelly-touch-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };
const STILL = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`shJellyOffset[${i}]`, [0, 0, 0]]));
const CANVAS = '#stage canvas';

/** One frame of hers drawn without the jelly and with it, and how many pixels that moved. */
async function twice(page, name, larger = 0) {
  try {
    const r = await page.evaluate(async ([sel, still, times]) => {
      const drawn = await window.__glReplay(sel, [still, {}, ...(times ? [Object.fromEntries(window.__offsets.map((v, i) => [`shJellyOffset[${i}]`, v.map(x => x * times)]))] : [])]), [w, h] = [drawn.images[0].width, drawn.images[0].height];
      const on = drawn.images.map(image => { const to = document.createElement('canvas'); to.width = w; to.height = h; const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, w, h); g.drawImage(image, 0, 0); return [to, g.getImageData(0, 0, w, h).data]; });
      let changed = 0, most = 0; const [a, b] = [on[0][1], on[1][1]], box = [w, h, 0, 0];
      for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 6) { changed++; most = Math.max(most, d); const x = i / 4 % w, y = Math.floor(i / 4 / w); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } }
      return { large: on[2]?.[0].toDataURL('image/png'), off: on[0][0].toDataURL('image/png'), on: on[1][0].toDataURL('image/png'), changed, most, box, size: [w, h] };
    }, [CANVAS, STILL, larger]);
    if (r.large) await writeFile(path.join(output, `${name}-x${larger}.png`), Buffer.from(r.large.split(',')[1], 'base64'));
    await writeFile(path.join(output, `${name}-off.png`), Buffer.from(r.off.split(',')[1], 'base64'));
    await writeFile(path.join(output, `${name}.png`), Buffer.from(r.on.split(',')[1], 'base64'));
    return { changed: r.changed, most: r.most, box: r.box, size: r.size };
  } catch (error) { report.errors.push(`${name}: ${error.message.slice(0, 300)}`); return null; }
}
/** How many of the programs one frame draws with have the jelly in them. */
const jellyPrograms = page => page.evaluate(sel => new Promise(resolve => {
  const gl = document.querySelector(sel).getContext('webgl2'), use = WebGL2RenderingContext.prototype.useProgram, seen = new Set();
  gl.useProgram = program => { if (program) seen.add(program); use.call(gl, program); };
  setTimeout(() => { delete gl.useProgram; resolve({ programs: seen.size, jelly: [...seen].filter(p => gl.getUniformLocation(p, 'shJellyOffset[0]')).length }); }, 250);
}), CANVAS);

/** From now on, frame by frame: how far the jelly shows its most moved spot (mm; 0 while no program of the frame has it). */
const follow = page => page.evaluate(sel => {
  const gl = document.querySelector(sel).getContext('webgl2'), use = WebGL2RenderingContext.prototype.useProgram, out = [], start = performance.now(); let on = null, known = new Map(), live = true;
  gl.useProgram = program => { if (program) { if (!known.has(program)) known.set(program, Array.from({ length: 12 }, (_, i) => gl.getUniformLocation(program, `shJellyOffset[${i}]`)).filter(Boolean)); if (known.get(program).length) on = program; } use.call(gl, program); };
  const step = () => { if (!live) return; let most = 0; if (on) { window.__offsets = known.get(on).map(at => [...gl.getUniform(on, at)]); for (const v of window.__offsets) most = Math.max(most, Math.hypot(...v)); } out.push([Math.round(performance.now() - start), Math.round(most * 8000) / 100]); on = null; requestAnimationFrame(step); };
  requestAnimationFrame(step);
  window.__stopFollow = () => { live = false; delete gl.useProgram; return out; };
}, CANVAS);
const followed = page => page.evaluate(() => window.__stopFollow());
/** The series' peak, what it holds, its largest step between two frames, and when it is gone. */
const sum = (series, upAt) => { const v = series.map(x => x[1]), steps = v.slice(1).map((x, i) => Math.abs(x - v[i])); return { peak: Math.max(...v), held: series.filter(([t]) => t < upAt).at(-1)?.[1], largestStep: Math.round(Math.max(...steps) * 100) / 100, goneAfterMs: (series.filter(([t, x]) => t > upAt && x > 0).at(-1)?.[0] ?? upAt) - upAt, every6: series.filter((_, i) => i % 6 === 0) }; };

try {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile }));
  await assertOnProfile(app, profile);
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('console', m => { if (m.type() === 'error') report.errors.push(`${page.url().split('/').pop()}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  await app.evaluate(({ app: self }) => self.on('render-process-gone', (_, contents, details) => console.log('GONE', contents.getURL().slice(-40), JSON.stringify(details))));
  app.process().stdout.on('data', text => { if (/GONE/.test(text)) report.errors.push(String(text).trim()); });
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true));
  const page = await poll(async () => app.windows().find(p => /[?&]pet\b/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => ({ x: 0.1, y: 0.2 })); });
  for (const model of [...names, ...files]) {
    const file = files.includes(model), name = file ? path.basename(model, path.extname(model)) : model;
    if (file && !await importModelFile(app, controls, model)) { report.errors.push(`${name}: the model file was not loaded`); continue; }
    const card = file ? null : list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${name}: ${error.message}`));
    await pause(6000);
    await poll(() => page.evaluate(sel => document.querySelector(sel)?.dataset.presence === '1', CANVAS), 30_000);
    await controls.evaluate(async ([z, up]) => {
      const s = await window.desktop.getSettings(), c = window.__fullCamera ??= s.camera, tall = c.distance * 2 * Math.tan(c.fov * Math.PI / 360) / 1.2;
      await window.desktop.saveSettings({ ...s, camera: { ...c, distance: c.distance * z, targetY: c.targetY + tall * up } }, { model: null, motion: null });
    }, [zoom, lift]);
    await pause(3500);
    await installGlReplay(page);
    const box = await page.evaluate(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }, CANVAS);
    note(name, 'canvas', box);
    note(name, 'before-programs', await jellyPrograms(page));
    note(name, 'before', await twice(page, `${name}-0-before`));
    let at = null;
    const drag = async () => { for (let i = 1; i <= 8; i++) { const k = i / 8; await page.mouse.move(at.x + dragX * k, at.y + dragY * k); await pause(16); } };
    for (const [px, py] of places) {
      at = { x: box.x + box.w * px, y: box.y + box.h * py };
      await follow(page); await page.mouse.move(at.x - 3, at.y); await page.mouse.move(at.x, at.y); await pause(300);
      await page.mouse.down(); await pause(1000); await page.mouse.up(); await pause(2200);
      const got = (await followed(page)).reduce((most, [, mm]) => Math.max(most, mm), 0);
      note(name, `try-${px},${py}`, got);
      if (got > 1) break;
    }
    await page.mouse.move(at.x - 3, at.y); await page.mouse.move(at.x, at.y); await pause(300);
    await page.evaluate(() => { const out = window.__frames = []; let last = performance.now(); const step = now => { out.push(Math.round((now - last) * 10) / 10); last = now; if (out.length < 60) requestAnimationFrame(step); }; requestAnimationFrame(step); });
    await page.mouse.down(); await pause(500); await drag(); await pause(500);
    note(name, 'frames-ms-from-press', await page.evaluate(() => { const f = window.__frames.slice(1).sort((a, b) => b - a); return { longest: f.slice(0, 3), median: f[Math.floor(f.length / 2)] }; }));
    note(name, 'held-programs', await jellyPrograms(page));
    await follow(page); await pause(100); await followed(page);
    note(name, 'held', await twice(page, `${name}-2-held`, 5));
    await page.mouse.up(); await pause(20);
    note(name, 'let-go', await twice(page, `${name}-3-let-go`));
    await pause(2500);
    note(name, 'after-programs', await jellyPrograms(page));
    note(name, 'after', await twice(page, `${name}-4-after`));
    const again = async () => { await page.mouse.move(at.x - 3, at.y); await page.mouse.move(at.x, at.y); await pause(300); await page.mouse.down(); };
    await again(); await pause(520); // for the first moment of a touch (a shorter press is a click: she answers it and moves)
    note(name, 'touched', await twice(page, `${name}-1-touched`));
    await page.mouse.up(); await pause(2500);
    await follow(page); await again(); await pause(500); await drag(); await pause(550); await page.mouse.up(); await pause(2200); // and once with nothing but the numbers read
    note(name, 'series', sum(await followed(page), 1500));
    await page.mouse.move(3, 3); await pause(500);
  }
} catch (error) { report.errors.push(String(error?.stack ?? error)); console.error(error); }
finally {
  await closeElectron(app);
  disarm();
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  if (!process.argv.includes('--keep')) await rm(temp, { recursive: true, force: true }).catch(() => {});
  console.log('errors', report.errors.length, report.errors.slice(0, 8));
  console.log('report', path.join(output, 'report.json'));
}
