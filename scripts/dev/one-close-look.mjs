#!/usr/bin/env node
// Development only (12-05, the user: One's face close up is not as fine, and the closed-eye line does not look good): look at a VRM's face close
// up in the real full-screen page, in an isolated temporary profile, and tell the model's own look from what our engine and the picture do to it.
// Builds nothing (run the build first: `vite build`, `node scripts/build-electron.mjs`). Same isolation as deform-press-look.mjs: a throw-away
// profile, a placeholder Claude, no mouse, no keys. Changes nothing of the model file or the app: every change is made in the page for one draw
// and put back.
//   node scripts/dev/one-close-look.mjs [--model One] [--out <dir>] [--watch 25] [--skip-kiss] [--keep]
// How: three.js tells a page about its renderer and scenes through window.__THREE_DEVTOOLS__ (set before the page's own scripts); the
// renderer's render() is wrapped so the page's own frame is drawn as always and, when asked, drawn again inside the same task with other
// morph weights, another camera, another pixel ratio or outlines off (so every panel of a sheet is the same pose, the same light).
//  - lids-*: the face's morphs as the MODEL has them (every face primitive gets the same weights, nothing else on): open, blink, joy eyes,
//    blink + joy stacked, happy, happy + blink, at a camera 25 cm in front of her eyes (28° lens) and at the page's own camera.
//  - live-*: the engine's own frames: the frame of the deepest lid closure while she idles (natural blinks) and during a kiss, drawn as the engine
//    wrote it and, the same frame, with only the model's own blink, at the page's camera and at the close camera; the weights it wrote.
//  - quality-*: one close frame at the pixel ratio she draws at, at the screen's own, at twice that (shown at the screen's density), outlines
//    off, outlines at the width the model asks in metres (the page's scene unit is 8 cm), textures mipmapped.
// The lid metric: on the eyeline and the skin's lid vertices, how far the weights move each vertex along the blink's own direction, over the
// blink's own distance (1 = exactly the model's shut lid; above 1 the lid is pushed past shut).
// Output: .local/one-close-eyes/<time>/ with report.json.
import { _electron as electron } from 'playwright';
import { armSmokeWatchdog, closeElectron } from '../lib/electron-cleanup.mjs';
import { assertOnProfile, lookLaunch } from '../lib/look-launch.mjs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTestHome } from '../lib/test-home.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = name => process.argv.includes(name);
const model = arg('--model', 'One'), watchSeconds = Number(arg('--watch', '25'));
const { tsImport } = await import('tsx/esm/api');
const { planCloseMoment } = await tsImport('../../shared/unbound/close-moments/index.ts', import.meta.url);
const { NEUTRAL_MOOD } = await tsImport('../../shared/unbound/director.ts', import.meta.url);
const output = arg('--out', null) ? path.resolve(arg('--out', null)) : path.join(root, '.local', 'one-close-eyes', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
await mkdir(output, { recursive: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-one-close-look-'));
const profile = path.join(temp, 'profile'), claudeHome = path.join(temp, 'claude-home'), localAppData = path.join(temp, 'local');
await Promise.all([profile, claudeHome, localAppData].map(dir => mkdir(dir, { recursive: true })));
const placeholder = path.join(temp, 'claude-placeholder.txt');
await writeFile(placeholder, '# one close look: CLAUDE_PATH placeholder, never a real Claude Code\n');
const pick = keys => Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toUpperCase())));
const env = withTestHome({ ...pick(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS']),
  LOCALAPPDATA: localAppData, CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: claudeHome, CODEX_PATH: path.join(temp, 'no-codex'), CODEX_HOME: path.join(temp, 'codex-home'),
  MMD_DESK_USER_DATA: profile, SOFT_HEARTS_TEST_PET_CORNER: 'top-left' }, path.join(temp, 'home'), { localAppData }); // no-pet-ok: the app's own test variable
const report = { output, model, notes: {}, errors: [] };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function poll(fn, ms = 30_000, every = 300) { const end = Date.now() + ms; for (;;) { const value = await fn().catch(() => null); if (value) return value; if (Date.now() > end) return null; await pause(every); } }
let app = null;
const disarm = armSmokeWatchdog(() => app, 20 * 60_000, 'one-close-look');
const note = (key, value) => { report.notes[key] = value; console.log(key, JSON.stringify(value).slice(0, 600)); };
const savePng = (name, dataUrl) => writeFile(path.join(output, `${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));

/** Before any page script: three.js announces each renderer and scene to this. */
function watchThree() {
  if (window.__lookThree) return;
  const seen = window.__lookThree = { renderers: [], scenes: [] }, target = new EventTarget();
  target.addEventListener('observe', event => { const d = event.detail; if (d?.isScene) seen.scenes.push(d); else if (d && typeof d.render === 'function' && d.domElement) seen.renderers.push(d); });
  window.__THREE_DEVTOOLS__ = target;
}

/** In the full-screen page: the wrapped render and the helpers the steps below call (window.__look). */
function installLook() {
  if (window.__look) return 'already';
  const T = window.__lookThree;
  if (!T?.renderers.length) return 'no renderer was announced';
  const r = T.renderers.find(x => x.domElement.isConnected) ?? T.renderers[0];
  const L = window.__look = { r, last: null, frames: 0, onFrame: null, error: null };
  const own = r.render;
  L.draw = (scene, camera) => own.call(r, scene, camera);
  r.render = function (scene, camera) {
    L.last = { scene, camera }; own.call(r, scene, camera); L.frames++;
    if (L.onFrame) { try { L.onFrame(scene, camera); } catch (error) { L.error = String(error?.stack ?? error).slice(0, 400); L.onFrame = null; } }
  };
  const UNITS_PER_M = 12.5, EYE = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
  L.find = () => {
    const scene = L.last.scene, face = [], bones = {}, outlines = [];
    let standard = null;
    scene.traverse(o => {
      if (o.isSkinnedMesh && o.morphTargetDictionary && 'Fcl_EYE_Close' in o.morphTargetDictionary) face.push(o);
      if (o.isSkinnedMesh && o.morphTargetDictionary && 'まばたき' in o.morphTargetDictionary && !standard) standard = o;
      if (o.isBone && /^(J_Adj_L_FaceEye|J_Adj_R_FaceEye|J_Bip_C_Head|J_Bip_C_Neck)$/.test(o.name)) bones[o.name] = o;
      if (o.isMesh) for (const m of [o.material].flat()) if (m?.isOutline) outlines.push(m);
    });
    const name = mesh => [mesh.material].flat()[0]?.name ?? '';
    L.face = face; L.bones = bones; L.standard = standard; L.outlines = outlines;
    L.skin = face.find(m => /Face_00_SKIN/.test(name(m))); L.eyeline = face.find(m => /FaceEyeline/.test(name(m)));
    L.close = face[0]?.morphTargetDictionary.Fcl_EYE_Close;
    L.lidVerts = [L.eyeline, L.skin].filter(Boolean).map(mesh => lidVertices(mesh, L.close));
    return { face: face.map(m => ({ material: name(m), morphs: m.morphTargetInfluences.length, vertices: m.geometry.attributes.position.count, relative: m.geometry.morphTargetsRelative })),
      bones: Object.keys(bones), standard: standard ? Object.keys(standard.morphTargetDictionary).length : 0, outlines: outlines.map(m => ({ name: m.name, mode: m.outlineWidthMode, factor: m.outlineWidthFactor })),
      lidVertices: L.lidVerts.map(v => v.list.length) };
  };
  /** The vertices the blink moves most (over a fifth of its largest move): their blink offset and length. */
  function lidVertices(mesh, close) {
    const target = mesh.geometry.morphAttributes.position[close], list = [];
    let most = 0;
    for (let v = 0; v < target.count; v++) most = Math.max(most, Math.hypot(target.getX(v), target.getY(v), target.getZ(v)));
    for (let v = 0; v < target.count; v++) { const x = target.getX(v), y = target.getY(v), z = target.getZ(v), len = Math.hypot(x, y, z); if (len > most * 0.2) list.push({ v, x: x / len, y: y / len, z: z / len, len }); }
    return { mesh, list };
  }
  /** Closure ratio: max over the lid vertices of (the weights' offset · the blink's direction) / the blink's length. */
  L.closure = weights => {
    let worst = 0;
    for (const { mesh, list } of L.lidVerts) {
      const targets = mesh.geometry.morphAttributes.position, on = [];
      weights.forEach((w, i) => { if (w > 1e-4) on.push([i, w]); });
      for (const p of list) { let along = 0; for (const [i, w] of on) along += w * (targets[i].getX(p.v) * p.x + targets[i].getY(p.v) * p.y + targets[i].getZ(p.v) * p.z); worst = Math.max(worst, along / p.len); }
    }
    return Math.round(worst * 1000) / 1000;
  };
  const nonzero = arr => Object.fromEntries([...arr].flatMap((w, i) => w > 0.005 ? [[i, Math.round(w * 1000) / 1000]] : []));
  L.weightsNow = () => ({ face: nonzero(L.skin.morphTargetInfluences), named: L.standard ? Object.fromEntries(Object.entries(L.standard.morphTargetDictionary).flatMap(([k, i]) => L.standard.morphTargetInfluences[i] > 0.005 ? [[k, Math.round(L.standard.morphTargetInfluences[i] * 1000) / 1000]] : [])) : null,
    differ: L.face.filter(m => m.morphTargetInfluences.some((w, i) => Math.abs(w - L.skin.morphTargetInfluences[i]) > 1e-6)).length });
  // ---- one draw with other things, everything put back --------------------------------------------------------------------------
  const saveFace = () => L.face.map(m => [...m.morphTargetInfluences]);
  const loadFace = saved => L.face.forEach((m, k) => saved[k].forEach((w, i) => { m.morphTargetInfluences[i] = w; }));
  const setFace = weights => L.face.forEach(m => { m.morphTargetInfluences.fill(0); for (const [i, w] of Object.entries(weights)) m.morphTargetInfluences[i] = w; });
  const world = bone => { bone.updateWorldMatrix(true, false); return bone.getWorldPosition(L.last.camera.position.clone()); };
  L.eyes = () => { const a = world(L.bones.J_Adj_L_FaceEye), b = world(L.bones.J_Adj_R_FaceEye); return { left: a, right: b, mid: a.clone().add(b).multiplyScalar(0.5) }; };
  /** Puts the camera `meters` in front of her eyes (along her face's own forward), a symmetric lens of `fov` degrees; returns the undo. */
  L.closeCamera = (meters, fov = 28) => {
    const cam = L.last.camera, saved = { p: cam.position.clone(), q: cam.quaternion.clone(), proj: cam.projectionMatrix.clone(), inv: cam.projectionMatrixInverse.clone() };
    const { left, right, mid } = L.eyes(), across = left.clone().sub(right), up = world(L.bones.J_Bip_C_Head).sub(world(L.bones.J_Bip_C_Neck));
    const forward = across.clone().cross(up).normalize();
    cam.position.copy(mid).addScaledVector(forward, meters * UNITS_PER_M); cam.lookAt(mid); cam.updateMatrixWorld(true);
    const near = 0.01 * UNITS_PER_M, top = near * Math.tan(fov / 2 * Math.PI / 180), aspect = r.domElement.width / r.domElement.height;
    cam.projectionMatrix.makePerspective(-top * aspect, top * aspect, top, -top, near, 400); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    return () => { cam.position.copy(saved.p); cam.quaternion.copy(saved.q); cam.projectionMatrix.copy(saved.proj); cam.projectionMatrixInverse.copy(saved.inv); cam.updateMatrixWorld(true); };
  };
  /** The eyes' box on the drawing buffer at the camera as it is now: `wide` eye spans across, `tall` down, centred `drop` spans below the eyes. */
  L.box = (wide = 2.2, tall = 1.0, drop = 0) => {
    const cam = L.last.camera, { left, right, mid } = L.eyes(), W = r.domElement.width, H = r.domElement.height;
    const px = v => { const p = v.clone().project(cam); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H }; };
    const a = px(left), b = px(right), m = px(mid), span = Math.hypot(a.x - b.x, a.y - b.y);
    const w = Math.round(span * wide), h = Math.round(span * tall);
    return { x: Math.round(m.x - w / 2), y: Math.round(m.y + drop * span - h / 2), w, h, span: Math.round(span) };
  };
  /** Draws the scene now (the page's own scene and camera) and copies `box` of the drawing buffer. */
  L.grab = box => {
    L.draw(L.last.scene, L.last.camera);
    const c = document.createElement('canvas'); c.width = box.w; c.height = box.h;
    const g = c.getContext('2d'); g.fillStyle = '#9aa0ab'; g.fillRect(0, 0, box.w, box.h); g.drawImage(r.domElement, -box.x, -box.y);
    return c;
  };
  /** Each variant drawn once: { label, weights?: {index: w} (the model's own morphs only), outline?: 'off'|'metre', pixelRatio? }. */
  L.variants = (list, boxArgs = [2.2, 1.0, 0], camera = null) => {
    const undoCam = camera ? L.closeCamera(camera.meters, camera.fov) : () => {};
    const face = saveFace(), ratio = r.getPixelRatio(), out = [];
    try {
      const base = L.box(...boxArgs);
      for (const v of list) {
        if (v.weights) setFace(v.weights);
        const widths = L.outlines.map(m => m.outlineWidthFactor), shown = L.outlines.map(m => m.visible);
        if (v.outline === 'off') L.outlines.forEach(m => { m.visible = false; });
        if (v.outline === 'metre') L.outlines.forEach(m => { m.outlineWidthFactor *= UNITS_PER_M; });
        let box = base;
        if (v.pixelRatio && v.pixelRatio !== ratio) { r.setPixelRatio(v.pixelRatio); r.setSize(innerWidth, innerHeight, false); box = L.box(...boxArgs); }
        const canvas = L.grab(box);
        out.push({ label: v.label, canvas, scale: r.getPixelRatio() / ratio, closure: v.weights ? L.closure(Object.assign(new Array(L.skin.morphTargetInfluences.length).fill(0), v.weights)) : L.closure([...L.skin.morphTargetInfluences]) });
        if (r.getPixelRatio() !== ratio) { r.setPixelRatio(ratio); r.setSize(innerWidth, innerHeight, false); }
        L.outlines.forEach((m, i) => { m.outlineWidthFactor = widths[i]; m.visible = shown[i]; });
        loadFace(face);
      }
      return { panels: out, box: base };
    } finally { loadFace(face); undoCam(); L.draw(L.last.scene, L.last.camera); }
  };
  /** Panels side by side (`cols` a row), each shown at the base box's size × `zoom` (a panel drawn at another pixel ratio is scaled to it, as a screen would), labels on top. */
  L.sheet = (panels, cols = panels.length, zoom = 1, blurPx = 0) => {
    const w = Math.round(panels[0].canvas.width / panels[0].scale * zoom), h = Math.round(panels[0].canvas.height / panels[0].scale * zoom), label = 26;
    const rows = Math.ceil(panels.length / cols), sheet = document.createElement('canvas'); sheet.width = w * cols; sheet.height = (h + label) * rows;
    const g = sheet.getContext('2d'); g.fillStyle = '#20242a'; g.fillRect(0, 0, sheet.width, sheet.height);
    panels.forEach((p, i) => {
      const x = (i % cols) * w, y = Math.floor(i / cols) * (h + label);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.filter = blurPx > 0 && p.blur ? `blur(${blurPx * zoom}px)` : 'none';
      g.drawImage(p.canvas, x, y + label, w, h); g.filter = 'none';
      g.fillStyle = 'white'; g.font = '15px sans-serif'; g.fillText(`${p.label}${p.closure !== undefined ? `  (lid ${p.closure})` : ''}`, x + 6, y + 18);
    });
    return sheet.toDataURL('image/png');
  };
  /** How many screen pixels one texel of each face part covers (median over front triangles), at the camera as it is. */
  L.texels = () => {
    const cam = L.last.camera, W = r.domElement.width, H = r.domElement.height, out = {};
    for (const mesh of L.face) {
      const material = [mesh.material].flat()[0], map = material.map, uv = mesh.geometry.attributes.uv, index = mesh.geometry.index;
      if (!map?.image || !uv || !index) continue;
      const tw = map.image.width, th = map.image.height, p = [0, 1, 2].map(() => cam.position.clone()), ratios = [];
      for (let t = 0; t < index.count; t += 3) {
        const ids = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        ids.forEach((id, k) => { mesh.getVertexPosition(id, p[k]); p[k].applyMatrix4(mesh.matrixWorld).project(cam); });
        const sx = k => (p[k].x + 1) / 2 * W, sy = k => (1 - p[k].y) / 2 * H;
        const screen = ((sx(1) - sx(0)) * (sy(2) - sy(0)) - (sx(2) - sx(0)) * (sy(1) - sy(0))) / 2;
        if (!(screen > 0.5)) continue;
        const u = k => uv.getX(ids[k]) * tw, v = k => uv.getY(ids[k]) * th;
        const texel = Math.abs((u(1) - u(0)) * (v(2) - v(0)) - (u(2) - u(0)) * (v(1) - v(0))) / 2;
        if (texel > 1e-6) ratios.push(Math.sqrt(screen / texel));
      }
      ratios.sort((a, b) => a - b);
      if (ratios.length) out[material.name.replace(' (Instance)', '').replace('N00_000_00_', '')] = { texture: `${tw}x${th}`, pxPerTexel: Math.round(ratios[Math.floor(ratios.length / 2)] * 100) / 100, p90: Math.round(ratios[Math.floor(ratios.length * 0.9)] * 100) / 100, minFilter: map.minFilter, mipmaps: map.generateMipmaps, anisotropy: map.anisotropy };
    }
    return out;
  };
  /** Watches her frames: the deepest lid closure seen (the closure metric on the weights she shows), and the frames past shut. */
  L.watch = (label, onDeepest) => {
    const w = L.watching = { label, frames: 0, past: 0, deepest: -1, at: null, differ: 0, hist: [0, 0, 0, 0, 0] };
    L.onFrame = () => {
      w.frames++;
      const weights = L.skin.morphTargetInfluences;
      if (!EYE.some(i => weights[i] > 1e-3) && !(weights[2] > 1e-3) && !(weights[3] > 1e-3)) { w.hist[0]++; return; }
      const c = L.closure([...weights]);
      w.hist[Math.min(4, Math.floor(c / 0.3) + (c > 0 ? 1 : 0))]++;
      if (c > 1.02) w.past++;
      if (L.face.some(m => m.morphTargetInfluences.some((x, i) => Math.abs(x - weights[i]) > 1e-6))) w.differ++;
      if (c > w.deepest + 0.01) { w.deepest = c; w.at = L.weightsNow(); if (onDeepest) onDeepest(c); }
    };
    return w;
  };
  return 'ok';
}

const LIDS = [
  { label: 'model: open (all 0)', weights: {} },
  { label: 'model: blink=1', weights: { 13: 1 } },
  // I-281 step 3: her winks (VRoid's Fcl_EYE_Close_R, _L), redrawn at load like the blink.
  { label: 'model: wink R=1', weights: { 14: 1 } },
  { label: 'model: wink L=1', weights: { 15: 1 } },
  { label: 'model: joy eyes=1', weights: { 17: 1 } },
  { label: 'blink 1 + joy 1 (stacked)', weights: { 13: 1, 17: 1 } },
  { label: 'model: happy=1', weights: { 3: 1 } },
  { label: 'happy 1 + blink 1', weights: { 3: 1, 13: 1 } },
  { label: 'model: fun eyes=1', weights: { 16: 1 } },
  { label: 'blink .5 + joy .5', weights: { 13: 0.5, 17: 0.5 } },
  // I-280: what the engine writes when she smiles (smile eyes 0.3) and closes her eyes: the old rule (every share 1) and the share rule (One 0.43).
  { label: 'smile .3 + blink .70 (old rule)', weights: { 13: 0.7, 17: 0.3 } },
  { label: 'smile .3 + blink .87 (share rule)', weights: { 13: 0.87, 17: 0.3 } },
];
const CLOSE = { meters: 0.25, fov: 28 };

/** The live watcher: on each deeper closure, the frame as the engine drew it and as the model's own blink, at the page's camera and close. */
async function live(page, name, seconds, during) {
  await page.evaluate(shoot => {
    const L = window.__look; L.liveShots = null;
    L.watch('live', shoot && (() => {
      const as = { label: 'engine as written' }, pure = { label: 'same frame, model blink=1', weights: { 13: 1 } };
      const far = L.variants([as, pure], [4.2, 1.9, 0.25]), near = L.variants([as, pure], [4.8, 1.9, 0.2], { meters: 0.25, fov: 28 });
      L.liveShots = { far: L.sheet(far.panels, 2, Math.max(1, 360 / far.box.w)), near: L.sheet(near.panels, 2, Math.min(1, 900 / near.box.w)), farBox: far.box, weights: L.weightsNow() };
    }));
  }, !during); // during a kiss nothing is drawn extra while she moves (a capture holds the page up): only the held frame, below
  if (during) await during(); else await pause(seconds * 1000);
  const r = await page.evaluate(() => { const L = window.__look, w = L.watching, shots = L.liveShots; L.onFrame = null; return { watch: { ...w }, shots, error: L.error }; });
  if (r.shots) { await savePng(`${name}-far`, r.shots.far); await savePng(`${name}-near`, r.shots.near); }
  note(name, { ...r.watch, weightsAtDeepest: r.shots?.weights ?? null, farBox: r.shots?.farBox ?? null, error: r.error });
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
  note('display', await app.evaluate(({ screen }) => { const d = screen.getPrimaryDisplay(); return { scaleFactor: d.scaleFactor, size: d.size, workArea: d.workAreaSize }; }));
  const cards = await controls.evaluate(() => window.desktop.getCharacterCards()), list = cards.cards ?? cards.characters ?? [];
  const card = list.find(c => new RegExp(model, 'i').test(`${c.name ?? c.card?.name ?? ''} ${c.id}`));
  if (!card) throw new Error(`no card for ${model}`);
  await controls.evaluate(id => window.desktop.activateCharacterCard(id), card.id);
  await app.evaluate(({ ipcMain }) => { globalThis.__cursor = { x: 0.1, y: 0.2 }; ipcMain.removeHandler('desk:pointer'); ipcMain.handle('desk:pointer', () => globalThis.__cursor); });
  await pause(5000);
  note('soft-layer-settings', await controls.evaluate(() => window.desktop.getSettings().then(s => s.modelPhysics?.deform ?? s.physics?.deform ?? null)).catch(e => String(e)));
  await controls.evaluate(() => window.desktop.setUnbound({ active: true }));
  const out = await poll(async () => app.windows().find(p => /unbound[\\/]index\.html/.test(p.url())), 30_000);
  const ready = out && await poll(() => out.evaluate(() => !!window.__unboundProbe && window.__unboundProbe.stats().heightM !== null), 40_000);
  if (!ready) throw new Error('full screen did not start');
  await poll(async () => !(await out.evaluate(() => window.__unboundProbe.perf().testing)), 40_000, 500); // the first-open self-test may change the pixel ratio
  await pause(3000);
  note('install', await out.evaluate(installLook));
  await poll(() => out.evaluate(() => !!window.__look?.last), 10_000, 100);
  note('found', await out.evaluate(() => window.__look.find()));
  note('perf', await out.evaluate(() => { const gl = window.__look.r.getContext(); return { ...window.__unboundProbe.perf(), antialias: gl.getContextAttributes().antialias, samples: gl.getParameter(gl.SAMPLES), maxAnisotropy: window.__look.r.capabilities.getMaxAnisotropy(), cssFilter: window.__look.r.domElement.style.filter || null }; }));
  note('texels-page-camera', await out.evaluate(() => window.__look.texels()));
  note('texels-close-25cm', await out.evaluate(() => { const L = window.__look, undo = L.closeCamera(0.25, 28); try { return L.texels(); } finally { undo(); } }));
  note('closure-table', await out.evaluate(lids => Object.fromEntries(lids.map(v => [v.label, window.__look.closure(Object.assign(new Array(window.__look.skin.morphTargetInfluences.length).fill(0), v.weights))])), LIDS));

  // 1. The model's own lids, at the close camera and at the page's own camera.
  // lids-close-dense: the same at the screen's own pixel ratio (the model at its best on this screen), shown at the screen's density.
  for (const [name, camera, boxArgs, zoom, dense] of [['lids-close', CLOSE, [4.8, 1.9, 0.2], 0.75, false], ['lids-close-dense', CLOSE, [4.8, 1.9, 0.2], 0.3, true], ['lids-page', null, [4.2, 1.9, 0.25], 0, false]]) {
    const r = await out.evaluate(([list, cam, b, z, d]) => {
      const L = window.__look, dpr = window.devicePixelRatio || 1, k = dpr / L.r.getPixelRatio(), v = L.variants(d ? list.map(x => ({ ...x, pixelRatio: dpr })) : list, b, cam);
      if (d) v.panels.forEach(p => { p.scale = p.scale / k; });
      return { png: L.sheet(v.panels, 4, z || Math.max(1, 300 / v.box.w)), box: v.box };
    }, [LIDS, camera, boxArgs, zoom, dense]);
    await savePng(name, r.png); note(name, { box: r.box });
  }
  // 2. Quality: one close frame drawn several ways (eyes open, then the model's blink).
  for (const [tag, weights] of [['open', {}], ['blink', { 13: 1 }]]) {
    const r = await out.evaluate(([w, cam]) => {
      const L = window.__look, ratio = L.r.getPixelRatio(), dpr = window.devicePixelRatio || 1;
      const list = [{ label: `as drawn (pixel ratio ${ratio})`, weights: w }, { label: `screen's own (${dpr})`, weights: w, pixelRatio: dpr }, { label: `2x screen (${Math.min(4, dpr * 2)})`, weights: w, pixelRatio: Math.min(4, dpr * 2) },
        { label: 'outlines off', weights: w, outline: 'off' }, { label: 'outlines x12.5 (metres)', weights: w, outline: 'metre' }];
      const v = L.variants(list, [4.8, 1.9, 0.2], cam), scale = dpr / ratio; // shown at the screen's density
      v.panels.forEach(p => { p.scale = p.scale / scale; });
      return { png: L.sheet(v.panels, 3, 1), box: v.box, ratio, dpr };
    }, [weights, CLOSE]);
    await savePng(`quality-${tag}`, r.png); note(`quality-${tag}`, { box: r.box, ratio: r.ratio, dpr: r.dpr });
  }
  // 3. The engine's own frames: natural blinks while she idles.
  await live(out, 'live-idle', watchSeconds);
  // 4. A kiss (the director's own plan, as the host sends it): the deepest closure during it, and the held frame as the user sees it (with the lens softness).
  if (!has('--skip-kiss')) {
    const phase = () => out.evaluate(() => window.__unboundProbe.peek());
    // Wait until the last performance has fully ended (the director plays one at a time and drops a start while one is still settling).
    await poll(async () => { const p = await phase(); return !p.active && (p.phase == null || p.phase === 'done'); }, 30_000);
    const plan = planCloseMoment({ kind: 'kiss', after: 'grin', via: 'own', mood: { ...NEUTRAL_MOOD, O: 78, E: 65, D: 60 }, label: 'close' }, () => 0.3);
    await live(out, 'live-kiss', 0, async () => {
      await app.evaluate(({ BrowserWindow }, command) => { for (const win of BrowserWindow.getAllWindows()) if (win.webContents.getURL().includes('unbound')) win.webContents.send('unbound:peek', command); }, { type: 'start', id: 'one-close-look', plan, trial: true, armAfterMs: 0 });
      // The held frame is taken inside the page (a poll from here can miss a short hold): 0.6 s into the hold, once; the phases on the way are logged.
      await out.evaluate(() => {
        const L = window.__look, watch = L.onFrame;
        L.held = null; L.phases = [];
        let since = null;
        L.onFrame = (s, c) => {
          watch?.(s, c);
          const peek = window.__unboundProbe.peek(), now = performance.now();
          if (L.phases.at(-1)?.phase !== peek.phase) L.phases.push({ phase: peek.phase, at: Math.round(now), lid: L.closure([...L.skin.morphTargetInfluences]) });
          if (peek.phase !== 'hold' || L.held) { since = peek.phase === 'hold' ? since : null; return; }
          since ??= now;
          if (now - since < 600) return;
          const blur = parseFloat((L.r.domElement.style.filter.match(/blur\(([\d.]+)px\)/) ?? [])[1] ?? '0'), dpr = window.devicePixelRatio || 1, ratio = L.r.getPixelRatio();
          const weights = L.weightsNow(), texels = L.texels();
          const v = L.variants([{ label: 'kiss held: engine as written' }, { label: 'same frame, model blink=1', weights: { 13: 1 } }, { label: 'same frame, eyes open', weights: {} },
            { label: `as written, at the screen's ${dpr}`, pixelRatio: dpr }, { label: `model blink=1, at the screen's ${dpr}`, weights: { 13: 1 }, pixelRatio: dpr }], [5.0, 3.6, 0.7]);
          const zoom = Math.min(1, 700 / v.box.w);
          const plain = L.sheet(v.panels.slice(0, 3), 3, zoom), seen = L.sheet(v.panels.slice(0, 3).map(p => ({ ...p, blur: true })), 3, zoom, blur * dpr);
          const k = dpr / ratio, dense = L.sheet([v.panels[0], v.panels[3], v.panels[1], v.panels[4]].map(p => ({ ...p, scale: p.scale / k })), 2, 1);
          L.held = { plain, seen, dense, blurCssPx: blur, box: v.box, weights, texels, eyeDistanceM: peek.eyeDistanceM, softPx: peek.softPx, ratio, dpr };
        };
      });
      const held = await poll(() => out.evaluate(() => window.__look.held), 30_000, 200);
      if (held) {
        await savePng('kiss-held', held.plain); await savePng('kiss-held-with-lens-blur', held.seen); await savePng('kiss-held-screen-density', held.dense);
        const { plain, seen, dense, ...rest } = held; note('kiss-held', rest);
      } else note('kiss-held', { reached: false, peek: await phase() });
      await poll(async () => !(await phase()).active, 30_000);
      note('kiss-phases', await out.evaluate(() => window.__look.phases));
    });
  }
  // 5. Mipmaps and anisotropy on the face's textures (last: it is not put back), at the page's camera.
  note('mipmaps', await out.evaluate(() => {
    const L = window.__look, before = L.variants([{ label: 'textures as loaded' }], [4.2, 1.9, 0.25]);
    for (const mesh of L.face) for (const m of [mesh.material].flat()) for (const key of ['map', 'shadeMultiplyTexture']) { const t = m[key]; if (t) { t.minFilter = 1008; t.generateMipmaps = true; t.anisotropy = L.r.capabilities.getMaxAnisotropy(); t.needsUpdate = true; } }
    L.draw(L.last.scene, L.last.camera);
    const after = L.variants([{ label: 'mipmapped + anisotropic' }], [4.2, 1.9, 0.25]);
    return { png: L.sheet([...before.panels, ...after.panels], 2, Math.max(1, 360 / before.box.w)), box: before.box };
  }).then(async r => { await savePng('mipmaps-page', r.png); return { box: r.box }; }));
  note('perf-end', await out.evaluate(() => window.__unboundProbe.perf()));
  await controls.evaluate(() => window.desktop.setUnbound({ active: false })).catch(() => {});
  await pause(2500);
} catch (error) { report.errors.push(String(error?.stack ?? error)); console.error(error); }
finally {
  await closeElectron(app);
  disarm();
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  if (!has('--keep')) await rm(temp, { recursive: true, force: true }).catch(() => {});
  console.log('errors', report.errors.length, report.errors.slice(0, 8));
  console.log('report', path.join(output, 'report.json'));
}
