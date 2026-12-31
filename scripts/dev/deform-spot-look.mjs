#!/usr/bin/env node
// The soft layer's pulled piece (src/stage/deform/spot/): look at it on the bundled models in the real app, in an isolated temporary profile.
// Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as soft-layer-look.mjs; only the page's
// own pointer events (CDP) are used, never the real mouse.
//   node scripts/dev/deform-spot-look.mjs [--models Gene,Mumi,One] [--skip-window] [--skip-full] [--skip-bench] [--amount 0.06] [--keep]
// For each model, in the companion window and in full-screen Unbound: her body, a sleeve, a hand, hair and her head, each with the tool off and
// on: pressed (a dent), dragged, let go, rung out. Output: .local/deform-spot/<time>/ with report.json.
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
const models = arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.06')), only = arg('--parts', '').split(',').filter(Boolean);
const output = path.join(root, '.local', 'deform-spot', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-deform-spot-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# deform spot look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 14 * 60_000, 'deform-spot-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };

/** Her canvas alone on grey, cut to `clip` (CSS px), read in the frame it was drawn in. */
async function shot(page, selector, name, clip) {
  try {
    const url = await page.evaluate(([sel, c]) => new Promise(resolve => requestAnimationFrame(() => {
      const from = document.querySelector(sel), k = from.width / from.clientWidth, to = document.createElement('canvas'), r = c ?? { x: 0, y: 0, width: from.clientWidth, height: from.clientHeight };
      to.width = Math.max(1, Math.round(r.width * k)); to.height = Math.max(1, Math.round(r.height * k));
      const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, to.width, to.height);
      g.drawImage(from, r.x * k, r.y * k, to.width, to.height, 0, 0, to.width, to.height);
      resolve(to.toDataURL('image/png'));
    })), [selector, clip ?? null]);
    await writeFile(path.join(output, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
  } catch (error) { report.errors.push(`${name}: ${error.message}`); }
}

/** One press on her at `at` (page CSS px) dragged by `drag`; `read` says what the layer holds. */
async function press(page, selector, model, name, at, drag, read, box, wantTaken, skin = false) {
  const clip = { x: Math.max(0, at.x - box.left - box.w), y: Math.max(0, at.y - box.top - box.h), width: 2 * box.w, height: 2 * box.h };
  await page.mouse.move(at.x - 3, at.y); await page.mouse.move(at.x, at.y); await pause(120);
  await page.mouse.down(); await pause(70);
  const pressed = await read();
  if ((wantTaken && pressed?.held !== 1) || (skin && pressed?.limit > amount + 0.005)) { await page.mouse.up(); await page.mouse.move(3, 3); await pause(700); return null; }
  await shot(page, selector, `${name}-1-pressed`, clip);
  for (let i = 1; i <= 12; i++) { await page.mouse.move(at.x + drag.x * i / 12, at.y + drag.y * i / 12); await pause(16); }
  await pause(40);
  const early = await read();
  await shot(page, selector, `${name}-2-early`, clip);
  await pause(700);
  const pulled = await read();
  await shot(page, selector, `${name}-3-pulled`, clip);
  await page.mouse.up(); await pause(60);
  await shot(page, selector, `${name}-4-let-go`, clip);
  await pause(1900);
  const after = await read();
  await shot(page, selector, `${name}-5-settled`, clip);
  await page.mouse.move(3, 3); await pause(300);
  return { at, pressed, early, pulled, after };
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
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  const setTool = on => controls.evaluate(([enabled, a]) => window.desktop.setModelPhysicsSettings({ deform: { enabled: true, tools: { grab: { enabled: true }, spot: { enabled, amount: a } } } }), [on, amount]);
  const readOf = soft => soft && { showing: soft.showing, materials: soft.materials, unsupported: soft.unsupported, held: soft.tools?.spot?.held, pulled: soft.tools?.spot?.pulled, share: soft.tools?.spot?.share, limit: soft.tools?.spot?.limit, pressed: soft.tools?.spot?.pressed, pressMs: soft.tools?.spot?.pressMs };
  for (const model of models) {
    const card = list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    await pause(4500);
    if (!has('--skip-bench')) {
      await controls.evaluate(() => window.desktop.openPhysicsLab());
      const lab = await poll(async () => app.windows().find(p => p.url().includes('physics-lab')), 20_000);
      await poll(() => lab.$('#soft-layer'), 40_000); await pause(2500);
      await lab.selectOption('#soft-measure', 'spot');
      await lab.click('#soft-layer button');
      note(model, 'frameMs', await poll(() => lab.evaluate(() => window.labFrame?.softBench), 120_000, 1000));
      await lab.evaluate(() => { const boxes = [...document.querySelectorAll('#soft-layer label.check input')]; boxes[0].checked || boxes[0].click(); });
      await lab.screenshot({ path: path.join(output, `${model}-lab-window.png`) });
      await lab.close().catch(() => {});
    }
    await setTool(true); await pause(1500);
    if (!has('--skip-window')) {
      await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
      // A closer camera, on her upper body, so the pictures show what moves.
      await controls.evaluate(async () => {
        const s = await window.desktop.getSettings(), c = window.__fullCamera ??= s.camera, tall = c.distance * 2 * Math.tan(c.fov * Math.PI / 360) / 1.2;
        await window.desktop.saveSettings({ ...s, camera: { ...c, distance: c.distance * 0.5, targetY: c.targetY + tall * 0.06 } }, { model: null, motion: null });
      }).catch(error => report.errors.push(`${model} camera: ${error.message}`));
      await pause(3000);
      const regionNow = () => poll(() => companion.evaluate(() => { const c = document.querySelector('#stage canvas'); const r = JSON.parse(c.dataset.interactionRegion ?? 'null'); const b = document.querySelector('#stage').getBoundingClientRect(); return r ? { ...r, left: b.left, top: b.top } : null; }), 15_000);
      const read = () => companion.evaluate(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null')).then(readOf);
      await runParts(companion, '#stage canvas', model, 'window', async () => { const r = await regionNow(); return r && { x: r.left + r.x, y: r.top + r.y, w: r.referenceWidth, left: r.left, top: r.top }; }, read, setTool);
    }
    if (has('--skip-full')) continue;
    await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
    const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
    const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
    if (!ready) { note(model, 'full', 'did not start'); continue; }
    await pause(5000);
    const read = () => out.evaluate(() => window.__unboundProbe.soft()).then(readOf);
    await runParts(out, 'canvas', model, 'full', async () => { const h = await out.evaluate(() => window.__unboundProbe.headSpot()); return h && { x: h.x, y: h.y, w: (h.r ?? h.radius ?? 60) * 1.5, left: 0, top: 0 }; }, read, setTool);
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

/** Her parts, in head widths from the middle of her head (x right, y down), tried in order until one is taken; and the drag. */
async function runParts(page, selector, model, place, head, read, setTool) {
  const parts = {
    sleeve: { at: [[1.0, 2.9], [0.95, 2.6], [0.9, 2.3], [1.1, 3.2], [0.8, 2.0], [0.75, 1.8], [0.7, 2.4], [1.2, 2.6], [1.3, 3.0]], drag: [0.9, 0.2] },
    sleeve2: { at: [[-1.0, 2.9], [-0.95, 2.6], [-0.9, 2.3], [-1.1, 3.2], [-0.8, 2.0], [-0.75, 1.8], [-0.7, 2.4], [-1.2, 2.6], [-1.3, 3.0]], drag: [-0.6, -0.6] },
    hand: { at: [-0.25, 0.2, 0.05].flatMap(x => [3.0, 3.15, 3.3, 3.45, 3.6, 3.75].map(y => [x, y])), drag: [0.5, 0.15], skin: true },
    hem: { at: [[0.55, 4.6], [-0.55, 4.6], [0.35, 4.2], [-0.35, 4.2], [0.4, 5.2]], drag: [0.6, 0.3] },
    hair: { at: [[0.55, 0.5], [-0.55, 0.5], [0.6, 0.2], [0.5, 0.9]], drag: [0.9, 0.1], any: true },
    head: { at: [[0, -0.6], [0.2, -0.6], [-0.2, -0.65]], drag: [0.8, -0.1], any: true },
    body: { at: [[0.25, 2.6], [0, 2.8], [-0.3, 2.5], [0.2, 3.2], [0, 2.2]], drag: [1.0, 0.1] },
  };
  const first = await head();
  if (!first) { note(model, place, 'her head is not on screen'); return; }
  await shot(page, selector, `${model}-${place}-0-idle`);
  for (const [name, part] of Object.entries(parts)) {
    if (only.length && !only.includes(name)) continue;
    let done = null;
    for (const [fx, fy] of part.skin ? part.at : [...part.at, ...part.at]) {
      const h = await head();
      if (!h) continue;
      const box = { left: h.left, top: h.top, w: h.w * 1.6, h: h.w * 1.6 }, at = { x: h.x + fx * h.w, y: h.y + fy * h.w }, drag = { x: part.drag[0] * h.w, y: part.drag[1] * h.w };
      done = await press(page, selector, model, `${model}-${place}-${name}`, at, drag, read, box, !part.any, part.skin);
      if (done) { done.where = [fx, fy]; if (name === 'body' || name === 'sleeve' || name === 'hand') { await setTool(false); await pause(900); const off = await press(page, selector, model, `${model}-${place}-${name}-OFF`, at, drag, read, box, false); done.off = off?.pulled ?? null; await setTool(true); await pause(900); } break; }
    }
    note(model, `${place}-${name}`, done ?? 'not taken at any of the places tried');
  }
}
