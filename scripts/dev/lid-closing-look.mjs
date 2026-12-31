#!/usr/bin/env node
// I-281 (docs/claude/2026-12-05-one-close-eyes.md): her closed eyes, in the same frame, in the real full-screen page, in an isolated temporary
// profile. Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as one-close-look.mjs: a
// throw-away profile, a placeholder Claude, no mouse, no keys.
//   node scripts/dev/lid-closing-look.mjs [--step 1|2] [--models Gene,Mumi,One] [--model-files <a.vrm>,<b.pmx>] [--model-file <one file>]
//                                          [--out <dir>] [--exe <candidate>] [--keep] [--no-flip]
// The blink is read here on the same file as the engine reads it at load (src/unbound/model/lid-closing.ts), three times: as the file has it
// ("raw", also what she has with 闭眼修整 off: the owner, 12-06 "改成完全原样"), scaled as step 1 does so that a blink of 1 just shuts
// ("scaled"), and with the switch on (step 2: a blink that sinks far past shut is redrawn, any other that misses shut is scaled).
// The page has drawn one of these (on, the default): the sheet checks that, target by target, before it draws anything, and stops on a
// mismatch. Each panel then puts the shape it names into her face's blink targets and sets the blink's weight, for one extra draw of the
// same frame (her pose, light and camera as the page drew them), and puts both back.
//  - step 2 (default): eyes open; 闭眼修整 off (the file's own) at half and full; step 1's scaling, full, for reference; on at half and
//    full. A model the engine does not redraw (it already just shuts, or it is only scaled) gets: eyes open; the file's own full blink
//    (闭眼修整 off); the full blink she has with it on.
//  - step 1: eyes open; before: her closed eyes as written until then (0.95) and a full blink; after: a full blink scaled to just shut.
// Two rows: a camera 25 cm in front of her eyes, and the page's own camera.
// Step 2, unless --no-flip, on the first model that is redrawn: the control window is shown (without the focus) at the character page's
// 闭眼修整 row, and the row's switch is clicked off and on again, once with her in the companion window and once in full screen (the host's
// own call when the row cannot be pressed, and the report says so); the report says whether each loaded her again with the other shape,
// how long it took, and what the row said; then off and on again while she is still loading for the first (she must end "on").
// --layers: one more sheet per model, `<model>-layers.png`: her full blink as she has it now, whole and with each of her face's blink layers
// left out in turn (which layer draws what: a white sliver, a liner).
// --model-file(s): models loaded as 「导入模型」 would (read only); the report calls them file-1, file-2 … and never says which file.
// Output: .local/lid-closing-look/<time>/ with one sheet per model and report.json.
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, importModelFile, lookLaunch } from '../lib/look-launch.mjs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = name => process.argv.includes(name);
const step = arg('--step', '2') === '1' ? 1 : 2;
const files = [arg('--model-file', null), ...arg('--model-files', '').split(',')].filter(Boolean).map(file => path.resolve(file));
const fileOf = Object.fromEntries(files.map((file, i) => [`file-${i + 1}`, file]));
const models = [...arg('--models', files.length ? '' : 'Gene,Mumi,One').split(',').filter(Boolean), ...Object.keys(fileOf)];
const output = arg('--out', null) ? path.resolve(arg('--out', null)) : path.join(root, '.local', 'lid-closing-look', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });

// ---- the blink, read on the file as the engine reads it at load ------------------------------------------------------------------
const { tsImport } = await import('tsx/esm/api');
(globalThis).self ??= globalThis;
const { Texture } = await import('three');
const { mmdLidBinds, shutLidsAtClosingPoint } = await tsImport('../../src/unbound/model/lid-closing.ts', import.meta.url);
const { parseVrmModel } = await tsImport('../../src/stage/model-adapter/vrm.ts', import.meta.url);
const { loadPmxForTargets, loadPublicGeneForTargets } = await tsImport('../../tests/public-gene-fixture.ts', import.meta.url);
const BUNDLED = { Gene: null, Mumi: 'assets/bundled/mumi/model.pmx', One: 'assets/bundled/one/one.vrm' };
const inert = () => ({ load: (_u, ok) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } });

/** The model's file parsed afresh: its lid binds, and how to let it go. */
async function parse(model) {
  if (!(model in BUNDLED) && !fileOf[model]) throw new Error(`no such model here: ${model}`);
  const file = fileOf[model] ?? (BUNDLED[model] && path.join(root, BUNDLED[model]));
  if (file && /\.vrm$/i.test(file)) {
    const loaded = await parseVrmModel(new Uint8Array(await readFile(file)), { textureLoader: inert, relaxArms: false });
    return { bindsOf: slot => loaded.expression(slot), done: () => {} };
  }
  const loaded = file ? await loadPmxForTargets(file) : await loadPublicGeneForTargets();
  return { bindsOf: slot => mmdLidBinds(loaded.mesh, slot), done: () => loaded.close() };
}

const flat = attr => { const out = new Array(attr.count * 3); for (let i = 0; i < attr.count; i++) { out[3 * i] = attr.getX(i); out[3 * i + 1] = attr.getY(i); out[3 * i + 2] = attr.getZ(i); } return out; };
/** In index order, as the page sums its own (equal when the data is). */
const sumOf = values => { let s = 0; for (let i = 0; i < values.length; i += 3) s += values[i] + values[i + 1] + values[i + 2]; return s; };

/**
 * The blink's targets as the file has them (raw), with 闭眼修整 off and on: per target (a mesh's morph, found in the page by its vertex
 * count, morph index and name), the vertices that differ between the three and their values, and each shape's sum; and what was read.
 */
async function readShapes(model) {
  const states = {}, reads = {};
  for (const state of ['raw', 'scaled', 'on']) {
    const parsed = await parse(model), seen = new Map();
    try {
      if (state !== 'raw') reads[state] = shutLidsAtClosingPoint(parsed.bindsOf, { reshape: state === 'on' }).blink;
      for (const bind of parsed.bindsOf('blink')) {
        const g = bind.mesh.geometry, pos = g.morphAttributes.position?.[bind.index], nor = g.morphAttributes.normal?.[bind.index];
        if (!pos) continue;
        const count = g.attributes.position.count, name = bind.mesh.name ?? '', key = `${name}|${count}|${bind.index}`;
        if (seen.has(key)) { seen.get(key).weight += bind.weight; continue; } // bound twice: the weights add (as the engine reads it)
        const morph = Object.entries(bind.mesh.morphTargetDictionary ?? {}).find(([, i]) => i === bind.index)?.[0] ?? null;
        seen.set(key, { key, name, count, index: bind.index, weight: bind.weight, morph, pos: flat(pos), nor: nor ? flat(nor) : null });
      }
    } finally { parsed.done(); }
    states[state] = seen;
  }
  const binds = [];
  for (const [key, on] of states.on) {
    const scaled = states.scaled.get(key), raw = states.raw.get(key);
    if (!scaled || !raw) continue;
    const picked = { pos: { raw: [], scaled: [], on: [] }, nor: on.nor && scaled.nor && raw.nor ? { raw: [], scaled: [], on: [] } : null }, verts = [];
    const lists = [['pos', 'pos'], ...(picked.nor ? [['nor', 'nor']] : [])];
    for (let v = 0; v < on.count; v++) {
      const differs = lists.some(([field]) => [0, 1, 2].some(c => raw[field][3 * v + c] !== on[field][3 * v + c] || scaled[field][3 * v + c] !== on[field][3 * v + c]));
      if (!differs) continue;
      verts.push(v);
      for (const [field] of lists) for (const [state, shape] of [['raw', raw], ['scaled', scaled], ['on', on]]) picked[field][state].push(shape[field][3 * v], shape[field][3 * v + 1], shape[field][3 * v + 2]);
    }
    binds.push({ key, name: on.name, count: on.count, index: on.index, weight: on.weight, morph: on.morph, verts, ...picked, sum: { raw: sumOf(raw.pos), scaled: sumOf(scaled.pos), on: sumOf(on.pos) } });
  }
  const read = reads.on, rounded = list => list.map(w => Math.round(w * 1000) / 1000);
  return { point: read.point, why: read.why, reshaped: read.reshaped, eyes: rounded(read.eyes), scaledPoint: reads.scaled.point, binds,
    redrawn: binds.some(b => b.sum.on !== b.sum.scaled) };
}
/** A bind without its values: what the page needs to find a target and sum it. */
const lite = binds => binds.map(({ key, name, count, index, sum }) => ({ key, name, count, index, sum }));
const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
/** Which shape a page's sums are: 'on', 'raw' (闭眼修整 off), 'scaled' (the first that fits every target), 'other', or why none were read. */
const shapeOf = (sums, binds) => {
  if (!sums || sums.error) return sums?.error ?? 'not read';
  if (sums.waiting) return 'not drawn yet';
  for (const shape of ['on', 'raw', 'scaled']) if (binds.every((b, i) => same(sums.sums[i], b.sum[shape]))) return shape;
  return 'other';
};

// ---- the app ---------------------------------------------------------------------------------------------------------------------
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-lid-closing-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# lid closing look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, step, models: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 20 * 60_000, 'lid-closing-look');
const note = (model, key, value) => { (report.models[model] ??= {})[key] = value; console.log(model, key, JSON.stringify(value).slice(0, 400)); };

/** Before any page script: three.js announces each renderer and scene to this. */
function watchThree() {
  if (window.__lookThree) return;
  const seen = window.__lookThree = { renderers: [] }, target = new EventTarget();
  target.addEventListener('observe', event => { const d = event.detail; if (d && typeof d.render === 'function' && d.domElement) seen.renderers.push(d); });
  window.__THREE_DEVTOOLS__ = target;
}

/**
 * In a page that draws her (self-contained: Playwright sends it alone). op 'sums': each target's sum as the page has it now ({ waiting }
 * until the page has drawn once with the hook on). op 'sheet': checks the page has the 'on' shape, then draws the panels (see the header).
 */
function lidPage({ op, binds, panels }) {
  const T = window.__lookThree, r = T?.renderers.find(x => x.domElement.isConnected) ?? T?.renderers[0];
  if (!r) return { error: 'no renderer was announced' };
  if (!window.__lidLook) {
    const L = window.__lidLook = { last: null }, own = r.render;
    L.draw = (scene, camera) => own.call(r, scene, camera);
    r.render = function (scene, camera) { L.last = { scene, camera }; own.call(r, scene, camera); };
    return { waiting: true };
  }
  const L = window.__lidLook;
  if (!L.last) return { waiting: true };
  const { scene, camera } = L.last;
  const find = b => {
    const hits = [];
    scene.traverse(o => { const g = o.isMesh && o.geometry; if (g && g.morphAttributes?.position?.[b.index] && g.attributes.position.count === b.count) hits.push(o); });
    const named = hits.filter(o => o.name === b.name);
    return (named.length ? named : hits)[0] ?? null;
  };
  const meshes = binds.map(find);
  if (meshes.some(m => !m)) return { error: `targets not found: ${binds.filter((_, i) => !meshes[i]).map(b => b.key).join(', ')}` };
  const sum = attr => { let s = 0; for (let i = 0; i < attr.count; i++) s += attr.getX(i) + attr.getY(i) + attr.getZ(i); return s; };
  const sums = meshes.map((m, i) => sum(m.geometry.morphAttributes.position[binds[i].index]));
  if (op === 'sums') return { sums };
  const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  if (!binds.every((b, i) => same(sums[i], b.sum.on))) return { error: `the page's blink is not the shape read with 闭眼修整 on (${binds.map((b, i) => ['on', 'raw', 'scaled'].find(s => same(sums[i], b.sum[s])) ?? 'other').join(', ')})` };
  // Puts a shape in (three.js keeps a model's morphs in a texture made once per geometry: dispose() makes the next draw build it again).
  let shown = 'on';
  const put = shape => {
    if (shape === shown) return;
    binds.forEach((b, i) => {
      const g = meshes[i].geometry, pos = g.morphAttributes.position[b.index], nor = g.morphAttributes.normal?.[b.index];
      b.verts.forEach((v, k) => {
        pos.setXYZ(v, b.pos[shape][3 * k], b.pos[shape][3 * k + 1], b.pos[shape][3 * k + 2]);
        if (nor && b.nor) nor.setXYZ(v, b.nor[shape][3 * k], b.nor[shape][3 * k + 1], b.nor[shape][3 * k + 2]);
      });
      g.dispose();
    });
    shown = shape;
  };
  const UNITS_PER_M = 12.5, bones = {};
  scene.traverse(o => {
    if (o.isBone) for (const [key, list] of Object.entries({ eyeL: ['左目', 'J_Adj_L_FaceEye'], eyeR: ['右目', 'J_Adj_R_FaceEye'], head: ['頭', 'J_Bip_C_Head'], neck: ['首', 'J_Bip_C_Neck'] })) if (list.includes(o.name) && !bones[key]) bones[key] = o;
  });
  if (!bones.eyeL || !bones.eyeR || !bones.head || !bones.neck) return { error: `bones ${Object.keys(bones)}` };
  const world = bone => { bone.updateWorldMatrix(true, false); return bone.getWorldPosition(camera.position.clone()); };
  const eyes = () => { const a = world(bones.eyeL), b = world(bones.eyeR); return { a, b, mid: a.clone().add(b).multiplyScalar(0.5) }; };
  const close = () => {
    const saved = { p: camera.position.clone(), q: camera.quaternion.clone(), proj: camera.projectionMatrix.clone(), inv: camera.projectionMatrixInverse.clone() };
    const { a, b, mid } = eyes(), forward = a.clone().sub(b).cross(world(bones.head).sub(world(bones.neck))).normalize();
    camera.position.copy(mid).addScaledVector(forward, 0.25 * UNITS_PER_M); camera.lookAt(mid); camera.updateMatrixWorld(true);
    const near = 0.01 * UNITS_PER_M, top = near * Math.tan(14 * Math.PI / 180), aspect = r.domElement.width / r.domElement.height;
    camera.projectionMatrix.makePerspective(-top * aspect, top * aspect, top, -top, near, 400); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return () => { camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.projectionMatrix.copy(saved.proj); camera.projectionMatrixInverse.copy(saved.inv); camera.updateMatrixWorld(true); };
  };
  const box = (wide, tall, drop) => {
    const W = r.domElement.width, H = r.domElement.height, { a, b, mid } = eyes();
    const px = v => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H }; };
    const pa = px(a), pb = px(b), m = px(mid), span = Math.hypot(pa.x - pb.x, pa.y - pb.y), w = Math.round(span * wide), h = Math.round(span * tall);
    return { x: Math.round(m.x - w / 2), y: Math.round(m.y + drop * span - h / 2), w, h };
  };
  const rows = [], saved = meshes.map((m, i) => m.morphTargetInfluences[binds[i].index]);
  // Close: the camera looks at the middle of her eyes, so the middle of the picture is both eyes (a model's eye bones may sit far inside its
  // painted eyes, so the box is not made from them); the page's camera: a box round the eyes' bones.
  try {
    for (const [label, near] of [['close', true], ['page', false]]) {
      const undo = near ? close() : () => {}, shots = [];
      try {
        const W = r.domElement.width, H = r.domElement.height, b = near ? { x: Math.round(W * 0.12), y: Math.round(H * 0.3), w: Math.round(W * 0.76), h: Math.round(H * 0.42) } : box(4.2, 1.9, 0.25);
        for (const p of panels) {
          put(p.shape);
          meshes.forEach((m, i) => { m.morphTargetInfluences[binds[i].index] = p.weight * binds[i].weight; });
          // --layers: one of her face's layers left out (hide), or every other mesh of the scene (only).
          const kept = Number.isInteger(p.only) ? meshes[p.only] : null, hidden = [];
          if (Number.isInteger(p.hide)) hidden.push(meshes[p.hide]);
          const above = new Set(); for (let o = kept?.parent; o; o = o.parent) above.add(o); // a VRM's standard body is a mesh her face hangs under
          if (kept) scene.traverse(o => { if (o.isMesh && o !== kept && !above.has(o) && o.visible) hidden.push(o); });
          const was = hidden.map(o => o.visible);
          hidden.forEach(o => { o.visible = false; });
          try { L.draw(scene, camera); } finally { hidden.forEach((o, i) => { o.visible = was[i]; }); }
          const nameOf = o => `${[o.material].flat()[0]?.name || o.name}`;
          if (!p.label && Number.isInteger(p.hide)) p.label = `去掉 ${nameOf(meshes[p.hide])}`.slice(0, 40);
          if (!p.label && kept) p.label = `${p.shape === 'raw' ? '原样 ' : ''}只留 ${nameOf(kept)}`.slice(0, 40);
          const c = document.createElement('canvas'); c.width = b.w; c.height = b.h;
          const g = c.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, b.w, b.h); g.drawImage(r.domElement, -b.x, -b.y);
          shots.push({ label: p.label, canvas: c });
        }
      } finally { undo(); }
      rows.push({ label, shots });
    }
  } finally { put('on'); meshes.forEach((m, i) => { m.morphTargetInfluences[binds[i].index] = saved[i]; }); L.draw(scene, camera); }
  const zoomOf = row => Math.min(2, Math.max(0.25, (row.label === 'close' ? 620 : 330) / row.shots[0].canvas.width));
  const cell = rows.map(row => ({ w: Math.round(row.shots[0].canvas.width * zoomOf(row)), h: Math.round(row.shots[0].canvas.height * zoomOf(row)) }));
  const head = 30, sheet = document.createElement('canvas');
  sheet.width = Math.max(...cell.map(c => c.w)) * panels.length; sheet.height = cell.reduce((s, c) => s + c.h + head, 0);
  const g = sheet.getContext('2d'); g.fillStyle = '#20242a'; g.fillRect(0, 0, sheet.width, sheet.height);
  let y = 0;
  rows.forEach((row, k) => {
    row.shots.forEach((s, i) => {
      const x = i * cell[k].w; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(s.canvas, x, y + head, cell[k].w, cell[k].h); g.fillStyle = 'white'; g.font = '16px "Microsoft YaHei", sans-serif'; g.fillText(s.label, x + 6, y + 21);
    });
    y += cell[k].h + head;
  });
  return { png: sheet.toDataURL('image/png'), targets: meshes.length };
}

/** The panels of a model's sheet (see the header). */
function panelsOf(shapes) {
  const k = shapes.scaledPoint ?? 1;
  if (step === 1) return [{ label: '睁眼', shape: 'on', weight: 0 }, { label: '修前：闭眼（写 0.95）', shape: 'raw', weight: 0.95 }, { label: '修前：眨眼满（1）', shape: 'raw', weight: 1 },
    { label: shapes.scaledPoint ? `修后：眨眼满（1，收到 ${k.toFixed(3)}）` : '修后：眨眼满（1，模型不变）', shape: 'scaled', weight: 1 }];
  if (!shapes.redrawn) return [{ label: '睁眼', shape: 'on', weight: 0 }, { label: '修整关（模型原样）：眨眼满', shape: 'raw', weight: 1 },
    { label: shapes.scaledPoint ? `修整开：眨眼满（按比例收到 ${k.toFixed(3)}，没重画）` : '修整开：眨眼满（模型不变）', shape: 'on', weight: 1 }];
  return [{ label: '睁眼', shape: 'on', weight: 0 }, { label: '修整关（模型原样）：半闭', shape: 'raw', weight: 0.5 }, { label: '修整关（模型原样）：眨眼满', shape: 'raw', weight: 1 },
    { label: `参考：只按比例收到 ${k.toFixed(3)}（第 1 步）`, shape: 'scaled', weight: 1 }, { label: '修整开：半闭', shape: 'on', weight: 0.5 }, { label: '修整开：眨眼满（重画）', shape: 'on', weight: 1 }];
}

/** The character page's 闭眼修整 row as the control window shows it. */
const rowOf = controls => controls.evaluate(() => {
  const row = document.querySelector('[data-capability="lidShape"]'), toggle = document.getElementById('model-capability-lid-shape');
  return row ? { text: row.textContent.replace(/\s+/g, ' ').trim().slice(0, 160), checked: toggle?.checked ?? null, disabled: toggle?.disabled ?? null } : null;
});

/**
 * Presses 闭眼修整 off, waits for `page` to have her with the file's own shape ('raw'), then on again and waits for 'on'; the row's own switch when it can
 * be pressed (as the user would), else the host's own call (and the report says so).
 */
async function flipCheck(model, where, page, controls, binds) {
  const press = async on => {
    // The switch is styled over its checkbox: the user clicks the row's label, as here.
    const row = await rowOf(controls), toggle = controls.locator('[data-capability="lidShape"] label.toggle-row');
    if (row && !row.disabled && row.checked !== on && await toggle.isVisible().catch(() => false)) { await toggle.click(); return 'switch'; }
    const key = await controls.evaluate(() => window.desktop.getModelCapabilities().then(v => v?.modelKey ?? null));
    if (!key) return 'no model key';
    await controls.evaluate(([k, choice]) => window.desktop.setModelCapabilityChoice(k, 'lidShape', choice), [key, on ? 'on' : 'off']);
    return 'host call';
  };
  for (const on of [false, true]) {
    const want = on ? 'on' : 'raw', t0 = Date.now(), how = await press(on);
    const got = await poll(async () => { const s = await page.evaluate(lidPage, { op: 'sums', binds: lite(binds) }); return shapeOf(s, binds) === want ? want : null; }, 40_000, 250);
    const ms = Date.now() - t0, settled = await poll(async () => { const r = await rowOf(controls); return r && !r.disabled && r.checked === on ? r : null; }, 25_000, 250);
    note(model, `${where}: 闭眼修整 ${on ? '开' : '关'}`, { pressed: how, reloaded: !!got, ms, rowSettledMs: settled ? Date.now() - t0 : null,
      now: shapeOf(await page.evaluate(lidPage, { op: 'sums', binds: lite(binds) }), binds), row: settled ?? await rowOf(controls) });
  }
  // DeepSeek C-472 item 5: flipped off, then on again while she is still loading for the first flip (after her load has asked the host,
  // before it is in). She must end with "on", as the row says. `seen`: the shapes she showed meanwhile ("raw" in it: the race was hit,
  // her load came in with the older choice); `heard`: the host's broadcasts the page got (the second one must land before her load is in).
  const key = await controls.evaluate(() => window.desktop.getModelCapabilities().then(v => v?.modelKey ?? null));
  if (!key) { note(model, `${where}: 载入中再切`, 'no model key'); return; }
  const set = choice => controls.evaluate(([k, c]) => window.desktop.setModelCapabilityChoice(k, 'lidShape', c), [key, choice]);
  const seen = [], t0 = Date.now(), look = async () => { const read = shapeOf(await page.evaluate(lidPage, { op: 'sums', binds: lite(binds) }).catch(() => null), binds);
    const s = read.startsWith('targets not found') ? 'loading' : read; if (seen.at(-1) !== s) seen.push(s); return s; };
  await page.evaluate(() => {
    const heard = window.__lidHeard = [], t = performance.now(), at = () => Math.round(performance.now() - t);
    const note = u => heard.push({ ms: at(), lid: u?.record?.choices?.lidShape ?? 'on' });
    (window.desktop?.onModelCapabilities ?? window.unbound?.onModelCard)?.(note);
  }).catch(() => {});
  await set('off');
  // The companion window lets her model go right before its load asks the host; full screen keeps her until the new one is in and asks
  // after her fade-out (300 ms). Flipped back then; the host's broadcast takes a few hundred ms while three windows read the file.
  for (const t1 = Date.now(); ;) { const s = await look(); if (where === 'full screen' ? Date.now() - t1 >= 400 : s === 'loading' || Date.now() - t1 > 1500) break; await pause(10); }
  const flippedAt = Date.now() - t0;
  await set('on');
  let last = Date.now(), now = await look();
  while (Date.now() - t0 < 30_000 && Date.now() - last < 4000) { await pause(100); const s = await look(); if (s !== now) { now = s; last = Date.now(); } }
  const row = await poll(async () => { const r = await rowOf(controls); return r && !r.disabled ? r : null; }, 25_000, 250);
  const heard = await page.evaluate(() => window.__lidHeard ?? null).catch(() => null);
  note(model, `${where}: 载入中再切`, { ends: now, ok: now === 'on' && row?.checked === true, raceHit: seen.includes('raw'), seen, heard, flippedAt, ms: last - t0, row });
}

/** The control window on screen without taking the focus, at the character page's check-up row (as the user opens it). */
async function showRow(controls) {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('index.html') && !new URL(w.webContents.getURL()).searchParams.has('pet')); // no-pet-ok: the companion window's URL flag
    win?.showInactive();
  });
  // As the user goes: the sidebar's 她 page, then its 这个模型能做什么 section (src/settings/panel-registry.ts, her-checkup).
  await controls.locator('[data-panel-page="her"]').first().click();
  await controls.locator('[data-panel-section="her-checkup"]').first().click();
  await controls.evaluate(() => document.querySelector('[data-capability="lidShape"]')?.scrollIntoView({ block: 'center' }));
  return poll(async () => { const r = await rowOf(controls); return r && !r.disabled ? r : null; }, 30_000, 300);
}

try {
  app = await electron.launch(lookLaunch({ exe: arg('--exe', null), root, env, profile }));
  await assertOnProfile(app, profile);
  await app.context().addInitScript(watchThree);
  await app.firstWindow();
  const controls = await poll(async () => app.windows().find(p => /index\.html(?:$|[?#])/.test(p.url()) && !/[?&]pet\b|unbound|physics-lab/.test(p.url())), 20_000); // no-pet-ok: the companion window's URL flag
  await controls.waitForLoadState('domcontentloaded');
  const listen = page => { page.on('pageerror', e => report.errors.push(`${page.url().split('/').pop()}: ${e.message}`)); };
  app.on('window', listen); app.windows().forEach(listen);
  await poll(() => controls.evaluate(() => window.desktop.getSettings().then(s => s.model?.url ?? null)), 40_000);
  await app.evaluate(({ ipcMain }) => { globalThis.__cursor = { x: 0.1, y: 0.2 }; ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => globalThis.__cursor); });
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  let flipped = has('--no-flip') || step === 1;
  for (const model of models) {
    const shapes = await readShapes(model), { binds } = shapes;
    note(model, 'read', { point: shapes.point, why: shapes.why, reshaped: shapes.reshaped, redrawn: shapes.redrawn, eyes: shapes.eyes, targets: binds.map(b => ({ morph: b.morph, verts: b.verts.length, weight: b.weight })) });
    if (fileOf[model] && !await importModelFile(app, controls, fileOf[model])) { report.errors.push(`${model}: the model file was not loaded`); continue; }
    const card = fileOf[model] ? null : list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
    if (card) await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id).catch(error => report.errors.push(`${model}: ${error.message}`));
    await pause(6000);
    note(model, 'row', await rowOf(controls));
    if (!flipped && shapes.redrawn) {
      // Her companion window: hooked once (it may have been made before the hook was); her shape there, then the switch with her there.
      const companion = app.windows().find(p => /[?&]pet\b/.test(p.url())); // no-pet-ok: the companion window's URL flag
      if (companion && !await companion.evaluate(() => !!window.__lookThree).catch(() => false)) { await companion.reload(); await pause(8000); }
      const there = companion && await poll(async () => { const s = await companion.evaluate(lidPage, { op: 'sums', binds: lite(binds) }); return s.waiting ? null : s; }, 20_000, 300);
      note(model, 'companion window has', shapeOf(there, binds));
      note(model, 'row, control window shown', await showRow(controls).catch(error => ({ error: error.message })) ?? 'still not readable after 30 s');
      if (there && !there.error) await flipCheck(model, 'companion window', companion, controls, binds);
      // The check-up as the user sees it (after the flips: switched back on).
      await controls.locator('#model-capabilities').screenshot({ path: path.join(output, `${model}-checkup.png`) }).catch(error => note(model, 'check-up picture', error.message));
    }
    await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
    const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
    const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
    if (!ready) { note(model, 'full', 'did not start'); continue; }
    await poll(async () => !(await out.evaluate(() => window.__unboundProbe.perf().testing)), 40_000, 500); // the first-open self-test may change the pixel ratio
    await pause(3000);
    const panels = panelsOf(shapes);
    const shot = await poll(() => out.evaluate(lidPage, { op: 'sheet', binds, panels }).then(v => (v.waiting ? null : v)), 10_000, 200);
    if (!shot || shot.error) note(model, 'sheet', shot?.error ?? 'no frame');
    else { await writeFile(path.join(output, `${model}.png`), Buffer.from(shot.png.split(',')[1], 'base64')); note(model, 'sheet', { targets: shot.targets, panels: panels.length }); }
    if (has('--layers')) { // the blink she has now, full, once whole and once with each of her face's blink layers left out (which layer shows what)
      const layers = [{ label: '全部', shape: 'on', weight: 1 }, ...binds.map((_, i) => ({ label: '', shape: 'on', weight: 1, hide: i })),
        ...binds.map((_, i) => ({ label: '', shape: 'on', weight: 1, only: i })), ...binds.map((_, i) => ({ label: '', shape: 'raw', weight: 1, only: i }))];
      const look = await out.evaluate(lidPage, { op: 'sheet', binds, panels: layers }).catch(error => ({ error: error.message }));
      if (look.png) await writeFile(path.join(output, `${model}-layers.png`), Buffer.from(look.png.split(',')[1], 'base64'));
      note(model, 'layers', look.error ?? { panels: layers.length });
    }
    if (!flipped && shapes.redrawn) { flipped = true; await flipCheck(model, 'full screen', out, controls, binds); }
    await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
    await pause(3000);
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
