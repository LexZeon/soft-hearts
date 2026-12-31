#!/usr/bin/env node
// 软层的「鼓」 (src/stage/deform/puff/): look at the cheeks swelling in the real app, in an isolated temporary profile (the same isolation as
// soft-layer-look.mjs: a fresh temporary profile, an inert Claude Code path, an empty Claude config, developer mode on in that profile only;
// deleted at the end). Builds nothing: run `vite build` and `node scripts/build-electron.mjs` first. No model call, nothing real is touched.
//   node scripts/dev/puff-look.mjs [--models Gene,Mumi,One] [--skip-full] [--skip-window] [--amount 0.022] [--keep]
// For each model: the soft layer on with only the puff (the pinch off) and the user's own words for her actions (the developer test command, the
// same cue a chat pick makes): 鼓腮 (the cheek-puff action; Gene has a shape of its own and the soft layer must stay out of it), 撅嘴 (the pout
// action: a little of a swelling where the model has none of its own), then the same with the puff switched off, in the companion window (a
// close camera) and in full-screen Unbound. Eating a snack needs a picture dropped at her mouth and is not driven here.
// Output: .local/deform-puff/ (png per shot, report.json).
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
const models = arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.047'));
const output = path.join(root, '.local', 'deform-puff');
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-puff-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# puff look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 12 * 60_000, 'puff-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };

/** Her canvas alone on grey, cut to `clip` (CSS px), then scaled up `zoom` times so the cheeks are easy to see. */
const grab = (page, selector, clip, zoom) => page.evaluate(([sel, c, z]) => new Promise(resolve => requestAnimationFrame(() => {
  const from = document.querySelector(sel), k = from.width / from.clientWidth, to = document.createElement('canvas'), r = c ?? { x: 0, y: 0, width: from.clientWidth, height: from.clientHeight };
  to.width = Math.max(1, Math.round(r.width * k * z)); to.height = Math.max(1, Math.round(r.height * k * z));
  const g = to.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, to.width, to.height);
  g.drawImage(from, r.x * k, r.y * k, r.width * k, r.height * k, 0, 0, to.width, to.height);
  resolve(to.toDataURL('image/png'));
})), [selector, clip ?? null, zoom]).then(url => Buffer.from(url.split(',')[1], 'base64'));
async function shot(page, name, clip, selector, zoom = 2) {
  try { const bytes = await grab(page, selector, clip, zoom); await writeFile(path.join(output, `${name}.png`), bytes); return bytes; } catch (error) { report.errors.push(`${name}: ${error.message}`); return null; }
}
const setSoft = (controls, puffOn) => controls.evaluate(([on, a]) => window.desktop.setModelPhysicsSettings({ deform: { enabled: true, softness: 0.5, tools: { grab: { enabled: false }, puff: { enabled: on, amount: a } } } }), [puffOn, amount]);

/** Say one of her actions (the test command a chat pick also makes) and shoot while it plays; the tool's own numbers come with each shot. */
async function perform(controls, page, model, label, command, clip, selector, read, frames = 9, every = 230) {
  const said = await controls.evaluate(text => window.desktop.runTestCommand(text), command);
  note(model, `${label}-said`, typeof said === 'string' ? said.slice(0, 120) : said);
  const peaks = [];
  for (let i = 0; i < frames; i++) {
    await pause(every);
    const state = await read();
    peaks.push(state);
    await shot(page, `${model}-${label}-${i}`, clip, selector);
  }
  note(model, `${label}-notes`, await controls.evaluate(() => window.__notes.splice(0).map(text => text.slice(0, 160))));
  note(model, `${label}-puff`, peaks.map(s => s && [Number(s.left?.toFixed?.(2)), Number(s.right?.toFixed?.(2))]));
  await pause(2200);
}

/**
 * The physics lab's still pose (nothing sways): her own puff off, then on (the lab's demo plays it by itself), the same picture each time, so the
 * difference is only the swelling. Each frame is saved as [off | now | difference x8], cut around what changed; the numbers say how many pixels
 * moved, by how much, and over how many CSS px (the lab's view; a head is `headPx` wide there).
 */
async function lab(controls, model) {
  await controls.evaluate(() => window.desktop.openPhysicsLab());
  const page = await poll(async () => app.windows().find(p => p.url().includes('physics-lab')), 20_000);
  if (!page) throw new Error('the lab did not open');
  await poll(() => page.$('#soft-layer'), 40_000);
  const setDeform = on => page.evaluate(([enabled, a]) => window.physicsLab.setDeform({ enabled, softness: 0.5, tools: { grab: { enabled: false }, puff: { enabled: true, amount: a } } }), [on, amount]);
  await setDeform(true); await page.click('text=重新读取'); await pause(3500); // the layer on with only the puff, read into the lab; nothing shows until the demo plays it
  await page.click('#overlay >> text=暂停').catch(() => {}); await pause(500);
  await page.click('#overlay >> text=静止').catch(() => {}); await pause(1200);
  // Close to her face: the lab's own hook puts the camera on her head (the same camera, the same frame for off and on).
  await page.evaluate(up => window.labCloseUp?.(up, 0.6), model === 'Gene' ? 0.86 : 0.88);
  await pause(500);
  await page.screenshot({ path: path.join(output, `${model}-lab-framing.png`) });
  note(model, 'lab-section', await page.$eval('#soft-layer', node => node.textContent.replace(/\s+/g, ' ').slice(0, 200)));
  const store = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    const from = document.querySelector('#view canvas'), to = document.createElement('canvas'); to.width = from.width; to.height = from.height;
    const g = to.getContext('2d'); g.drawImage(from, 0, 0); window.__puffRef = g.getImageData(0, 0, to.width, to.height); resolve([to.width, to.height]);
  })));
  note(model, 'lab-size', await store());
  const own = await page.evaluate(() => window.labMorph?.('cheekPuff', 0) === true);
  note(model, 'lab-own-shape', own);
  if (own) { await page.evaluate(() => window.labMorph('cheekPuff', 1)); await pause(600); } else {
  await setDeform(true); await pause(800);
  await page.evaluate(() => { const box = [...document.querySelectorAll('#soft-layer label.check')].find(l => /自动鼓给我看/.test(l.textContent)); const input = box?.querySelector('input'); if (input && !input.checked) input.click(); }); }
  const frame = name => page.evaluate(([n]) => new Promise(resolve => requestAnimationFrame(() => {
    const from = document.querySelector('#view canvas'), w = from.width, h = from.height, to = document.createElement('canvas'); to.width = w; to.height = h;
    const g = to.getContext('2d'); g.drawImage(from, 0, 0); const now = g.getImageData(0, 0, w, h), ref = window.__puffRef;
    let changed = 0, most = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    const diff = g.createImageData(w, h);
    for (let i = 0; i < now.data.length; i += 4) {
      const d = Math.max(Math.abs(now.data[i] - ref.data[i]), Math.abs(now.data[i + 1] - ref.data[i + 1]), Math.abs(now.data[i + 2] - ref.data[i + 2]));
      if (d > 2) { changed++; most = Math.max(most, d); const p = i / 4, x = p % w, y = (p - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const v = Math.min(255, d * 8); diff.data[i] = v; diff.data[i + 1] = v; diff.data[i + 2] = v; diff.data[i + 3] = 255;
    }
    if (!changed) { resolve({ name: n, changed: 0, most: 0 }); return; }
    const cw = Math.min(w, 800), ch = Math.min(h, 800), cx = (w - cw) / 2, cy = (h - ch) / 2;
    const out = document.createElement('canvas'); out.width = cw * 3; out.height = ch; const o = out.getContext('2d');
    const put = (data, k) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(data, 0, 0); o.drawImage(c, cx, cy, cw, ch, k * cw, 0, cw, ch); };
    put(ref, 0); put(now, 1); put(diff, 2);
    resolve({ name: n, changed, most, box: [x0, y0, x1, y1], png: out.toDataURL('image/png') });
  })), [name]);
  let best = null;
  for (let i = 0; i < 28; i++) {
    const r = await frame(`${model}-lab-${i}`);
    if (!best || r.changed > best.changed) best = r;
    if (r.png && (i % 3 === 0 || r === best)) await writeFile(path.join(output, `${model}-lab-${i}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    await pause(110);
  }
  if (best?.png) { await writeFile(path.join(output, `${model}-lab-best.png`), Buffer.from(best.png.split(',')[1], 'base64')); (report.abPictures ??= []).push({ model, png: best.png }); }
  note(model, 'lab-best', best && { name: best.name, changed: best.changed, most: best.most, box: best.box, widthPx: best.box && best.box[2] - best.box[0] });
  await setDeform(false);
  await page.close().catch(() => {});
}

try {
  app = await electron.launch({ args: ['.'], cwd: root, env });
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('console', m => { if (m.type() === 'error') report.errors.push(`${page.url().split('/').pop()}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await controls.evaluate(() => { window.__notes = []; window.desktop.onTestNote(note => window.__notes.push(note.text)); window.desktop.setMoodDeveloperMode(true); });
  const companion = await poll(async () => app.windows().find(p => /[?&]pet\b/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards());
  const list = cards.cards ?? cards.characters ?? [];
  for (const model of models) {
    const card = list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    const url = await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 10_000);
    note(model, 'model', { card: card?.id ?? null, url: String(url).split('/').pop() });
    await pause(4000);
    if (has('--lab')) await lab(controls, model).catch(error => report.errors.push(`${model} lab: ${error.message}`));
    if (has('--lab-only')) continue;
    // The companion window, close to her face.
    if (!has('--skip-window')) {
      await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
      await controls.evaluate(async () => {
        const s = await window.desktop.getSettings(), c = window.__fullCamera ??= s.camera, tall = c.distance * 2 * Math.tan(c.fov * Math.PI / 360) / 1.2;
        await window.desktop.saveSettings({ ...s, camera: { ...c, distance: c.distance * 0.4, targetY: c.targetY + tall * 0.27 } }, { model: null, motion: null });
      }).catch(error => report.errors.push(`${model} camera: ${error.message}`));
      await pause(2500);
      const regionNow = () => poll(() => companion.evaluate(() => { const c = document.querySelector('#stage canvas'); const r = JSON.parse(c.dataset.interactionRegion ?? 'null'); return r?.cheeks?.length ? r : null; }), 15_000);
      const read = () => companion.evaluate(() => { const d = JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null'); return d && { showing: d.showing, materials: d.materials, ...(d.tools?.puff ?? {}), status: d.status }; });
      const region = await regionNow();
      if (!region) note(model, 'window', 'no cheek on screen');
      else {
        const w = region.referenceWidth, clip = { x: Math.max(0, region.mouthX - w * 1.2), y: Math.max(0, region.mouthY - w * 1.3), width: w * 2.4, height: w * 2.2 };
        note(model, 'window-clip', { ...clip, referenceWidth: w });
        await setSoft(controls, false); await pause(1500);
        await shot(companion, `${model}-window-idle-off`, clip, '#stage canvas');
        await setSoft(controls, true); await pause(2500);
        note(model, 'window-state', await read());
        await shot(companion, `${model}-window-idle-on`, clip, '#stage canvas');
        await perform(controls, companion, model, 'window-cheekpuff', '测试：鼓腮', clip, '#stage canvas', read);
        await perform(controls, companion, model, 'window-pout', '测试：撅嘴', clip, '#stage canvas', read);
        await setSoft(controls, false); await pause(1500);
        await perform(controls, companion, model, 'window-cheekpuff-off', '测试：鼓腮', clip, '#stage canvas', read, 5);
      }
      await setSoft(controls, true); await pause(800);
    }
    if (has('--skip-full')) continue;
    await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
    const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
    const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
    if (!ready) { note(model, 'full', 'did not start'); continue; }
    await pause(5000);
    await setSoft(controls, true); await pause(2000);
    const head = await out.evaluate(() => window.__unboundProbe.headSpot());
    note(model, 'fullHead', head);
    const r = head.r ?? head.radius ?? 60, clip = { x: Math.max(0, head.x - r * 1.5), y: Math.max(0, head.y - r * 1.2), width: r * 3, height: r * 2.8 };
    const read = () => out.evaluate(() => { const d = window.__unboundProbe.soft(); return d && { showing: d.showing, materials: d.materials, ...(d.tools?.puff ?? {}), status: d.status }; });
    note(model, 'full-state', await read());
    await setSoft(controls, false); await pause(1500);
    await shot(out, `${model}-full-idle-off`, clip, 'canvas', 3);
    await setSoft(controls, true); await pause(2500);
    await shot(out, `${model}-full-idle-on`, clip, 'canvas', 3);
    await perform(controls, out, model, 'full-cheekpuff', '测试：鼓腮', clip, 'canvas', read);
    await perform(controls, out, model, 'full-pout', '测试：撅嘴', clip, 'canvas', read);
    await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
    await pause(4000);
  }
  if (report.abPictures?.length) {
    const png = await controls.evaluate(pictures => new Promise(resolve => { const rows = []; let left = pictures.length; const done = () => { if (--left) return; const w = Math.max(...rows.map(r => r.img.width)), h = rows.reduce((n, r) => n + r.img.height + 36, 0), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#10131a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8eaf0'; g.font = '26px sans-serif'; let y = 0; for (const r of rows) { g.fillText(`${r.model}: off | on | difference x8`, 12, y + 26); g.drawImage(r.img, 0, y + 36); y += r.img.height + 36; } resolve(c.toDataURL('image/png')); }; for (const p of pictures) { const img = new Image(); img.onload = () => { rows.push({ model: p.model, img }); done(); }; img.src = p.png; } }), report.abPictures);
    await writeFile(path.join(output, 'puff-ab.png'), Buffer.from(png.split(',')[1], 'base64'));
    delete report.abPictures;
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
