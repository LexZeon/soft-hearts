#!/usr/bin/env node
// I-238 + I-256 软层 (src/stage/deform/): look at the soft layer on the bundled models in the real app, in an isolated temporary profile.
// Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as jelly-look.mjs: a fresh temporary
// profile, an inert Claude Code path, an empty Claude config, developer mode on in that profile only; deleted at the end. Only the page's own
// pointer events (CDP) are used, never the real mouse.
//   node scripts/dev/soft-layer-look.mjs [--models Gene,Mumi,One] [--skip-full] [--skip-bench] [--keep] [--amount 0.065]
// For each model: the physics lab (its section, off and on unpinched pixel for pixel, the frame-time comparison, held at full pull), then the
// companion window (a close camera) and full-screen Unbound: press, full pull out, let go, rung out, for both cheeks.
// Output: .local/deform-shots/<time>/ with report.json.
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = name => process.argv.includes(name);
const models = arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.065'));
const output = path.join(root, '.local', 'deform-shots', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-soft-layer-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# soft layer look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 14 * 60_000, 'soft-layer-look');

const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };
/** Her canvas alone (no bubble, hand or panel over it), on grey, cut to `clip` (CSS px): read in the same frame it was drawn in. */
const grab = (page, selector, clip) => page.evaluate(([sel, c]) => new Promise(resolve => requestAnimationFrame(() => {
  const from = document.querySelector(sel), k = from.width / from.clientWidth, to = document.createElement('canvas'), r = c ?? { x: 0, y: 0, width: from.clientWidth, height: from.clientHeight };
  to.width = Math.max(1, Math.round(r.width * k)); to.height = Math.max(1, Math.round(r.height * k));
  const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, to.width, to.height);
  g.drawImage(from, r.x * k, r.y * k, to.width, to.height, 0, 0, to.width, to.height);
  resolve(to.toDataURL('image/png'));
})), [selector, clip ?? null]).then(url => Buffer.from(url.split(',')[1], 'base64'));
async function shot(page, name, clip, selector = 'canvas') {
  try { await writeFile(path.join(output, `${name}.png`), await grab(page, selector, clip)); } catch (error) { report.errors.push(`${name}: ${error.message}`); }
}

async function lab(controls, model) {
  await controls.evaluate(() => window.desktop.openPhysicsLab());
  const page = await poll(async () => app.windows().find(p => p.url().includes('physics-lab')), 20_000);
  if (!page) throw new Error('the lab did not open');
  await poll(() => page.$('#soft-layer'), 40_000);
  await page.evaluate(() => window.physicsLab.setDeform({ enabled: false })); await page.click('text=重新读取'); await pause(2500);
  await pause(1500);
  note(model, 'labSection', await page.$eval('#soft-layer', node => node.textContent.replace(/\s+/g, ' ').slice(0, 400)));
  // Off and on, nobody pinching, the picture standing still: pixel for pixel.
  await page.click('#overlay >> text=暂停').catch(() => {});
  await pause(600);
  const toggle = want => page.evaluate(w => { const input = document.querySelector('#soft-layer label.check input'); if (input.checked !== w) input.click(); }, want);
  const pixels = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    const from = document.querySelector('#view canvas'), to = document.createElement('canvas'); to.width = from.width; to.height = from.height;
    const g = to.getContext('2d'); g.drawImage(from, 0, 0); const now = g.getImageData(0, 0, to.width, to.height).data, last = window.__lastPixels; window.__lastPixels = now;
    let changed = 0, most = 0; if (last && last.length === now.length) for (let i = 0; i < now.length; i++) { const d = Math.abs(now[i] - last[i]); if (d) { changed++; most = Math.max(most, d); } }
    resolve({ size: [to.width, to.height], changed, most });
  })));
  await page.click('#overlay >> text=静止'); await pause(400);
  await pixels(); await pause(700);
  const still = await pixels(); await toggle(true); await pause(900);
  const on = await pixels(); await toggle(false); await pause(900);
  const off = await pixels();
  note(model, 'unpinchedPixels', { twoGrabsOff: still, offToOn: on, onToOff: off });
  await shot(page, `${model}-lab`, null, '#view canvas');
  await page.screenshot({ path: path.join(output, `${model}-lab-window.png`) });
  if (!has('--skip-bench')) {
    await page.click('#soft-layer button');
    note(model, 'frameMs', await poll(() => page.evaluate(() => window.labFrame?.softBench), 120_000, 1000));
  }
  note(model, 'saved', await page.evaluate(a => window.physicsLab.setDeform({ enabled: true, tools: { grab: { enabled: true, feel: a < 0.1 ? 'real' : a < 0.2 ? 'soft' : 'toon', amount: a } } }), amount));
  await page.close().catch(() => {});
}

/** A pinch on one cheek with the page's own pointer events, with shots through it. `at`: where, `px`: a head width there, `out`: away from her nose on screen. */
async function pinch(page, model, name, at, px, out, read, clip) {
  const selector = /unbound/.test(page.url()) ? 'canvas' : '#stage canvas';
  shot_ = (p, n, c) => shot(p, n, c, selector);
  // The real mouse over the window can reach the page too and end a press (own-mouse.mjs): such a try is made again.
  for (const spot of [].concat(at, at)) {
    if (await pinchOnce(page, model, name, typeof spot === 'function' ? await spot() : spot, px, out, read, clip)) return true;
    await pause(1000);
  }
  note(model, name, 'no press was kept (not a cheek there, or the real mouse)');
  return false;
}
let shot_ = shot;
async function pinchOnce(page, model, name, at, px, out, read, clip) {
  if (!at) return false;
  await page.mouse.move(at.x - 3, at.y); await page.mouse.move(at.x, at.y); await pause(250);
  await page.mouse.down(); await pause(250);
  const pressed = await read();
  if (pressed?.held !== 1) { await page.mouse.up(); await page.mouse.move(3, 3); return false; }
  await shot_(page, `${name}-1-press`, clip);
  for (let i = 1; i <= 12; i++) { await page.mouse.move(at.x + out * px * 0.9 * i / 12, at.y + px * 0.12 * i / 12); await pause(16); }
  await pause(450);
  const pulled = await read();
  await shot_(page, `${name}-2-pulled`, clip);
  await page.mouse.up();
  await pause(60); await shot_(page, `${name}-3-released`, clip);
  await pause(120); await shot_(page, `${name}-4-back`, clip);
  await pause(1600);
  const after = await read();
  await shot_(page, `${name}-5-settled`, clip);
  await page.mouse.move(3, 3);
  note(model, name, { pressed, pulled, after });
  return pulled?.held === 1 && pulled.pulled > 0.5;
}

try {
  app = await electron.launch({ args: ['.'], cwd: root, env });
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('console', m => { if (m.type() === 'error') report.errors.push(`${page.url().split('/').pop()}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await controls.evaluate(() => window.desktop.setMoodDeveloperMode(true));
  const companion = await poll(async () => app.windows().find(p => /[?&]pet\b/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards());
  const list = cards.cards ?? cards.characters ?? [];
  console.log('cards', list.map(c => [c.id, c.name ?? c.card?.name]));
  for (const model of models) {
    const card = list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    const url = await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 10_000);
    note(model, 'model', { card: card?.id ?? null, url: String(url).split('/').pop() });
    await pause(4000);
    await lab(controls, model);
    // The companion window, close to her face.
    await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
    await controls.evaluate(async () => {
      const s = await window.desktop.getSettings(), c = window.__fullCamera ??= s.camera, tall = c.distance * 2 * Math.tan(c.fov * Math.PI / 360) / 1.2;
      await window.desktop.saveSettings({ ...s, camera: { ...c, distance: c.distance * 0.4, targetY: c.targetY + tall * 0.27 } }, { model: null, motion: null });
    }).catch(error => report.errors.push(`${model} camera: ${error.message}`));
    await pause(3000);
    const regionNow = () => poll(() => companion.evaluate(() => { const c = document.querySelector('#stage canvas'); const r = JSON.parse(c.dataset.interactionRegion ?? 'null'); const b = document.querySelector('#stage').getBoundingClientRect(); return r?.cheeks?.length ? { ...r, left: b.left, top: b.top } : null; }), 15_000);
    const readWindow = () => companion.evaluate(() => { const d = JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null'); return d && { showing: d.showing, materials: d.materials, unsupported: d.unsupported, pulled: d.tools?.grab?.pulled, share: d.tools?.grab?.share, held: d.tools?.grab?.held }; });
    const region = await regionNow();
    if (!region) note(model, 'window', 'no cheek on screen');
    else {
      const w = region.referenceWidth, close = { x: Math.max(0, region.mouthX - w * 1.2), y: Math.max(0, region.mouthY - w * 1.3), width: w * 2.4, height: w * 2.2 };
      await shot(companion, `${model}-window-0-idle`, close, '#stage canvas');
      for (const side of ['left', 'right']) {
        const now = await regionNow(), cheek = now?.cheeks.find(c => c.side === side);
        if (!cheek) { note(model, `${model}-window-${side}`, 'not on screen'); continue; }
        const mid = now.cheeks.reduce((sum, c) => sum + c.x, 0) / now.cheeks.length;
        const where = (u, v) => async () => { const n = (await regionNow())?.cheeks.find(c => c.side === side); return n && { x: region.left + n.x + n.axisXX * u + n.axisYX * v, y: region.top + n.y + n.axisXY * u + n.axisYY * v }; };
        await pinch(companion, model, `${model}-window-${side}`, [where(0, 0), where(0.3, 0.3), where(-0.3, 0.4), where(0.4, -0.2), where(-0.4, -0.2)], cheek.referenceWidth, Math.sign(cheek.x - mid) || (side === 'left' ? -1 : 1), readWindow, close);
      }
    }
    if (has('--skip-full')) continue;
    await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
    const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
    const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
    if (!ready) { note(model, 'full', 'did not start'); continue; }
    await pause(5000);
    const head = await out.evaluate(() => window.__unboundProbe.headSpot());
    note(model, 'fullHead', head);
    const r = head.r ?? head.radius ?? 60, clip = { x: Math.max(0, head.x - r * 2.2), y: Math.max(0, head.y - r * 2), width: r * 4.4, height: r * 4.2 };
    const readFull = () => out.evaluate(() => { const d = window.__unboundProbe.soft(); return d && { showing: d.showing, materials: d.materials, unsupported: d.unsupported, pulled: d.tools?.grab?.pulled, share: d.tools?.grab?.share, held: d.tools?.grab?.held }; });
    // Where a press is a pinch is not told to the page: look for it beside and below the middle of her head.
    await shot(out, `${model}-full-0-idle`, clip);
    for (const side of [-1, 1]) {
      const spots = [[0.35, 0.35], [0.4, 0.2], [0.3, 0.5], [0.45, 0.45], [0.35, 0.1], [0.25, 0.65], [0.5, 0.3]].map(([fx, fy]) => async () => { const h = await out.evaluate(() => window.__unboundProbe.headSpot()); return { x: h.x + side * r * fx, y: h.y + r * fy }; });
      await pinch(out, model, `${model}-full-${side < 0 ? 'left' : 'right'}`, spots, r * 1.6, side, readFull, clip);
    }
    await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
    await pause(4000);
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
