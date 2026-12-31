#!/usr/bin/env node
// The soft layer's eyes (src/stage/deform/eyes/): look at them on the bundled models in the real app, in an isolated temporary profile. Builds
// nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as deform-box-look.mjs; the page's own pointer
// events are never used here, and the real mouse never.
//   node scripts/dev/deform-eyes-look.mjs [--models Gene,Mumi,One] [--skip-window] [--skip-full] [--skip-bench] [--only turn,startle,sad,surprise,whole] [--amount 0.5] [--keep]
// For each model, in the small window as the user has it (716 x 912, camera distance 47.3, targetY 17.9, targetZ -31.8) and in full screen:
// one frame drawn twice, with the eyes' numbers at zero and as they are (the same pose, the same frame: scripts/lib/gl-replay.mjs), so
// [off | on | difference x8] line up to the pixel. Close-ups of the eyes ("eyes-") and the whole head ("head-"). Scenes: the turn of the
// 「试一下」 (she looks to one side), the startle that follows it, sad, surprised (「测试：惊喜」), and the whole window at its size ("whole-"):
// how many pixels of a full-body window move at all.
// The frame's cost: the same frame's drawing, waited for, with the eyes off and on in turns.
// Output: .local/deform-eyes/<time>/ with report.json.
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
// --model-file <a .pmx or .vrm>: one other model instead of the bundled ones, loaded as the page's own 「导入模型」 would (read only; this
// throw-away profile keeps its path and nothing else). The report calls it "file" and never says which file; give --out a folder outside the
// repository when the pictures must not be kept here (a model that is not ours to show).
const modelFile = arg('--model-file', null);
const models = modelFile ? ['file'] : arg('--models', 'Gene,Mumi,One').split(','), amount = Number(arg('--amount', '0.5')), only = arg('--only', '').split(',').filter(Boolean);
const wanted = scene => !only.length || only.includes(scene);
const output = arg('--out', null) ? path.resolve(arg('--out', null)) : path.join(root, '.local', 'deform-eyes', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-deform-eyes-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# deform eyes look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, amount, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 25 * 60_000, 'deform-eyes-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value)); };

const VECTORS = ['Swing', 'Shiver', 'Turn'].flatMap(name => [`shDeformEyes${name}L`, `shDeformEyes${name}R`]);
/** The eyes' numbers all zero: what the frame would be without the tool (the attribute stays, and nothing moves). */
const ZERO = { ...Object.fromEntries(VECTORS.map(name => [name, [0, 0, 0]])), shDeformEyesShrink: [0, 0] };

/** One frame drawn with each set of numbers, cut to `clip` (CSS px of the canvas), as [first | second | difference x8] (scaled up by `zoom`); the difference's size. */
async function pair(page, selector, name, clip, zoom = 1, a = ZERO, b = {}) {
  try {
    const r = await page.evaluate(async ([sel, c, z, va, vb]) => {
      const frames = await window.__glReplay(sel, [va, vb]), from = frames.images[0], k = from.width / frames.clientWidth;
      const full = { x: 0, y: 0, width: frames.clientWidth, height: from.height / k }, box = c ? { x: c.x, y: c.y, width: Math.min(c.width, full.width - c.x), height: Math.min(c.height, full.height - c.y) } : full, w = Math.round(box.width * k), h = Math.round(box.height * k), x0 = Math.round(box.x * k), y0 = Math.round(box.y * k);
      const cut = image => { const to = document.createElement('canvas'); to.width = w; to.height = h; const g = to.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, w, h); g.drawImage(image, -x0, -y0); return [to, g.getImageData(0, 0, w, h)]; };
      const [one, A] = cut(frames.images[0]), [two, B] = cut(frames.images[1]), out = document.createElement('canvas'); out.width = w * 3 * z; out.height = h * z;
      const g = out.getContext('2d'), diff = g.createImageData(w, h); let changed = 0, most = 0, sum = 0;
      for (let i = 0; i < A.data.length; i += 4) { const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2])); if (d > 2) { changed++; most = Math.max(most, d); sum += d; } const v = Math.min(255, d * 8); diff.data[i] = diff.data[i + 1] = diff.data[i + 2] = v; diff.data[i + 3] = 255; }
      const dc = document.createElement('canvas'); dc.width = w; dc.height = h; dc.getContext('2d').putImageData(diff, 0, 0);
      g.imageSmoothingEnabled = z <= 1; g.drawImage(one, 0, 0, w * z, h * z); g.drawImage(two, w * z, 0, w * z, h * z); g.drawImage(dc, w * 2 * z, 0, w * z, h * z);
      return { png: out.toDataURL('image/png'), changed, most, mean: changed ? Math.round(sum / changed * 10) / 10 : 0, size: [w, h], scale: k };
    }, [selector, clip ?? null, zoom, a, b]);
    await writeFile(path.join(output, `${name}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    return { changed: r.changed, most: r.most, mean: r.mean, size: r.size };
  } catch (error) { report.errors.push(`${name}: ${error.message.slice(0, 300)}`); return null; }
}
/** What a frame's drawing costs (ms, the GPU waited for): the median and the 95th of every hundred. */
const cost = (page, selector) => page.evaluate(sel => window.__glReplayCost(sel, 90), selector).catch(error => ({ error: error.message.slice(0, 120) }));

const setDeform = (controls, tools, enabled = true) => controls.evaluate(([e, t]) => window.desktop.setModelPhysicsSettings({ deform: { enabled: e, tools: t } }), [enabled, tools]);
const EYES = on => ({ grab: { enabled: false }, puff: { enabled: false }, spot: { enabled: false }, box: { enabled: false }, eyes: { enabled: on, amount } });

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
  await app.evaluate(({ ipcMain }) => { globalThis.__cursor = { x: 0.1, y: 0.2 }; ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => globalThis.__cursor); });
  let told = null;
  const tell = async () => {
    if (!told) return;
    const view = await controls.evaluate(() => window.desktop.getMood()).catch(() => null);
    if (!view) return;
    const next = { ...view, revision: view.revision + 1, snapshot: { ...view.snapshot, primary: told.primary, phase: 'idle', cue: null, values: { ...view.snapshot.values, ...told.values }, longing: told.longing ?? 0 } };
    delete next.herLife; delete next.herNeed;
    await app.evaluate(({ BrowserWindow }, value) => { for (const win of BrowserWindow.getAllWindows()) win.webContents.send('desk:mood', value); }, next);
  };
  const hold = async seconds => { for (const end = Date.now() + seconds * 1000; Date.now() < end;) { await tell(); await pause(400); } };

  for (const model of models) {
    if (modelFile && !await importModelFile(app, controls, modelFile)) { report.errors.push('the model file was not loaded'); break; }
    const card = modelFile ? null : list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    await pause(5000);
    await setDeform(controls, EYES(true));
    if (!has('--skip-window')) {
      await poll(() => companion.evaluate(() => document.querySelector('#stage canvas')?.dataset.presence === '1'), 30_000);
      await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) if (win.isAlwaysOnTop() && win.webContents.getURL().includes('pet')) win.setBounds({ width: 716, height: 912 }); }); // no-pet-ok: the companion window's URL flag
      await controls.evaluate(async () => { const s = await window.desktop.getSettings(); window.__camera ??= s.camera; await window.desktop.saveSettings({ ...s, camera: { ...window.__camera, distance: 47.3, targetY: 17.9, targetZ: -31.8 } }, { model: null, motion: null }); }).catch(error => report.errors.push(`${model} camera: ${error.message}`));
      await pause(3500);
      await installGlReplay(companion);
      const read = () => companion.evaluate(() => JSON.parse(document.querySelector('#stage canvas').dataset.softLayer ?? 'null'));
      note(model, 'window', await companion.evaluate(() => { const c = document.querySelector('#stage canvas'); return { css: [c.clientWidth, c.clientHeight], drawn: [c.width, c.height] }; }));
      note(model, 'window-state', (await read())?.tools?.eyes ?? 'no eyes tool in the state');
      await scenes(controls, companion, '#stage canvas', model, 'window', async () => (await read())?.tools?.eyes, tell, hold, value => { told = value; }, read);
    }
    if (has('--skip-full')) continue;
    await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
    const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
    const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
    if (!ready) { note(model, 'full', 'did not start'); continue; }
    await pause(6000);
    await installGlReplay(out);
    const read = () => out.evaluate(() => window.__unboundProbe.soft());
    await scenes(controls, out, 'canvas', model, 'full', async () => (await read())?.tools?.eyes, tell, hold, value => { told = value; }, read);
    // The quality tier she ended at and every tier change of this stretch (a canvas that changed size between the scenes is then explained by the numbers).
    note(model, 'full-perf', await out.evaluate(() => ({ ...window.__unboundProbe.perf(), journal: JSON.parse(localStorage.getItem('unbound.perf.journal.v1') ?? '[]') })).catch(error => String(error?.message ?? error).slice(0, 120)));
    await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
    await pause(4500);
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

async function scenes(controls, page, selector, model, place, state, tell, hold, say, read) {
  const name = scene => `${model}-${place}-${scene}`, where = async () => place === 'window'
    ? page.evaluate(() => { const c = document.querySelector('#stage canvas'), r = JSON.parse(c.dataset.interactionRegion ?? 'null'); return r ? { x: r.x, y: r.y, w: r.referenceWidth } : null; })
    : page.evaluate(() => { const h = window.__unboundProbe.headSpot(); return h ? { x: h.x, y: h.y, w: (h.r ?? h.radius ?? 60) * 1.5 } : null; });
  const spot = await poll(where, 15_000);
  if (!spot) { note(model, place, 'her head is not on screen'); return; }
  const w = spot.w, head = { x: Math.max(0, spot.x - 1.2 * w), y: Math.max(0, spot.y - 1.1 * w), width: 2.4 * w, height: 3.4 * w };
  const eyesBox = { x: Math.max(0, spot.x - 0.35 * w), y: Math.max(0, spot.y + 0.15 * w), width: 1.0 * w, height: 0.6 * w };
  note(model, `${place}-headPx`, Math.round(w));
  const until = async (ok, ms) => poll(async () => { const s = await state(); return s && ok(s) ? s : null; }, ms, 25);
  const round = s => s && Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]));
  const shot = async scene => {
    const s = await state(), r = await pair(page, selector, name(`eyes-${scene}`), eyesBox, 3), h = await pair(page, selector, name(`head-${scene}`), head, 1);
    note(model, `${place}-${scene}`, { eyes: r, head: h, state: round(s) });
  };
  const tryOut = () => controls.evaluate(() => window.desktop.trySoft('eyes'));
  if (wanted('turn') || wanted('startle')) {
    note(model, `${place}-try`, await tryOut());
    if (wanted('turn')) { await until(s => s.trial > 1.3, 4000); await shot('turn'); }
    if (wanted('startle')) { await until(s => s.trial > 2.95 && s.shrink > 0.02, 4500); await shot('startle'); await until(s => s.trial > 4.3, 3000); await shot('startle-late'); }
    await until(s => s.trial < 0, 8000);
  }
  if (wanted('sad') && place === 'window') {
    say({ primary: 'sad', values: { D: 22, O: 45, E: 30, N: 35, C: 50 }, longing: 70 }); await hold(8); await shot('sad'); await shot('sad-again'); say(null); await pause(3000);
  }
  if (wanted('surprise')) { note(model, `${place}-surprise-said`, await controls.evaluate(() => window.desktop.runTestCommand('测试：惊喜'))); await until(s => s.pupil > 0.3 || s.shrink > 0.02, 3000); await shot('surprise'); await pause(2500); }
  if (wanted('whole') && place === 'window') {
    await tryOut(); await until(s => s.trial > 2.95 && s.shrink > 0.02, 6000);
    note(model, `${place}-whole`, { whole: await pair(page, selector, name('whole-startle'), null, 1), state: round(await state()) });
  }
  if (!has('--skip-bench') && wanted('bench')) {
    const rows = [];
    for (let round = 0; round < 3; round++) for (const on of [false, true]) { await setDeform(controls, EYES(on), on); await pause(2500); rows.push({ on, ...await cost(page, selector), cpuMs: (await read())?.status?.find(s => s.tool === 'eyes')?.ms ?? null, materials: (await read())?.materials ?? 0 }); }
    const of = on => rows.filter(r => r.on === on && typeof r.median === 'number'), mid = (list, key) => list.map(r => r[key]).sort((a, b) => a - b)[Math.floor(list.length / 2)];
    note(model, `${place}-frameMs`, { off: { median: mid(of(false), 'median'), p95: mid(of(false), 'p95') }, on: { median: mid(of(true), 'median'), p95: mid(of(true), 'p95') }, cpuMs: mid(of(true), 'cpuMs'), materials: mid(of(true), 'materials'), rows });
    await setDeform(controls, EYES(true)); await pause(1500);
  }
}
