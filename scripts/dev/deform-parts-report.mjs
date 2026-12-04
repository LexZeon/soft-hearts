// Offline report of the soft layer's part finders (src/stage/deform/parts/) on the three bundled models (assets/bundled/**: Gene, Mumi, One):
// for every part, found or not, how sure, how many points and how many milliseconds; and a picture of every part's weights
// (front and side, blue 0 to red 1, grey = not part) in .local/deform-parts/. Read-only: loads each model with inert textures, changes
// nothing. Use: node scripts/dev/deform-parts-report.mjs [gene|mumi|one ...] [--no-images]
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';
import { plotWeights } from './deform-parts-plot.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
register();
const { Texture } = await import('three');
const { loadPmxForTargets } = await import(pathUrl('tests/public-gene-fixture.ts'));
const { parseVrmModel } = await import(pathUrl('src/stage/model-adapter/vrm.ts'));
const src = name => import(pathUrl(`src/stage/deform/parts/${name}.ts`));
const { partSourceFromLoaded, partSourceFromMmd } = await src('source');
const { prepOf, groupRole } = await src('prep');
const ROLE_HAIR = 1; // roles.ts
const { findFace } = await src('face');
const { findTorso } = await src('torso');
const { findEyes } = await src('eyes');
const { findLoose } = await src('loose');
const { findSpot } = await src('spot');
function pathUrl(p) { return new URL(`file:///${join(root, p).replaceAll('\\', '/')}`).href; }

globalThis.self ??= globalThis;
const inert = () => ({ load: (_u, ok) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } });
const FILES = { gene: 'assets/bundled/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', mumi: 'assets/bundled/mumi/model.pmx', one: 'assets/bundled/one/one.vrm' };
async function load(name) {
  if (name === 'one') return partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile(FILES.one)), { textureLoader: inert, relaxArms: false }));
  return partSourceFromMmd((await loadPmxForTargets(FILES[name])).mesh);
}

const args = process.argv.slice(2), images = !args.includes('--no-images');
const names = args.filter(a => FILES[a]).length ? args.filter(a => FILES[a]) : Object.keys(FILES);
const outDir = join(root, '.local', 'deform-parts');
mkdirSync(outDir, { recursive: true });
const ms = (t) => Math.round((performance.now() - t) * 10) / 10;
const count = (weights, floor = 0.01) => weights.reduce((n, a) => n + (a ? a.reduce((k, v) => k + (v > floor ? 1 : 0), 0) : 0), 0);
const union = list => list.reduce((acc, w) => acc.map((a, i) => { const b = w[i]; if (!a && !b) return null; const o = new Float32Array((a ?? b).length); for (let k = 0; k < o.length; k++) o[k] = Math.max(a?.[k] ?? 0, b?.[k] ?? 0); return o; }), list[0].map(() => null));

function draw(source, prep, weights, label, name, box, marks = [], hideHair = false) {
  if (!images || !weights) return;
  const xs = [], ys = [], zs = [], ws = [];
  for (let g = 0; g < prep.groups; g++) {
    if (hideHair && (groupRole(prep, g) & ROLE_HAIR)) continue; // the face's weights are drawn without the hair in front of them
    const q = prep.memberList[prep.memberStart[g]], m = prep.meshOf[q];
    xs.push(prep.pos[q * 3]); ys.push(prep.pos[q * 3 + 1]); zs.push(prep.pos[q * 3 + 2]);
    ws.push(weights[m]?.[q - prep.offset[m]] ?? 0);
  }
  for (const view of ['front', 'side']) writeFileSync(join(outDir, `${name}-${label}-${view}.png`), plotWeights({ xs, ys, zs, ws }, box, view, 560, marks));
}

/** Steepest weight change per eye spacing over every edge: a step or a crease shows as a big number. */
function steepest(source, weights, unit) {
  let worst = 0;
  source.meshes.forEach((mesh, m) => {
    const w = weights[m], index = mesh.mesh.geometry.index;
    if (!w || !index) return;
    for (let t = 0; t < index.count; t += 3) for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) {
      const i = index.getX(t + a), j = index.getX(t + b);
      const length = Math.hypot(mesh.rest[i * 3] - mesh.rest[j * 3], mesh.rest[i * 3 + 1] - mesh.rest[j * 3 + 1], mesh.rest[i * 3 + 2] - mesh.rest[j * 3 + 2]) / unit;
      if (length > 1e-9) worst = Math.max(worst, Math.abs(w[i] - w[j]) / length);
    }
  });
  return worst;
}
const rows = [];
for (const name of names) {
  const source = await load(name);
  const t0 = performance.now();
  const prep = prepOf(source), tPrep = ms(t0);
  const timed = (fn) => { const t = performance.now(); const r = fn(source); return [r, ms(t)]; };
  const [face, tFace] = timed(findFace), [torso, tTorso] = timed(findTorso), [eyes, tEyes] = timed(findEyes), [loose, tLoose] = timed(findLoose);
  const total = Math.round((tPrep + tFace + tTorso + tEyes + tLoose) * 10) / 10;
  const row = (part, found, sure, points, time, why) => rows.push({ model: name, part, found: found ? '找到' : '没找到', sure: found ? sure.toFixed(2) : '-', points, ms: time, why });
  row('头', face.head.part, face.head.sure, face.head.part ? count(face.head.part.weights, 0.05) : 0, tFace, face.head.why);
  const spacing = face.marks?.spacing ?? 1;
  row('脸颊', face.cheeks.part, face.cheeks.sure, face.cheeks.part ? count(union(face.cheeks.part.map(c => c.weights)), 0.05) : 0, '(含在头里)', face.cheeks.why + (face.cheeks.part ? `；最陡 ${steepest(source, union(face.cheeks.part.map(c => c.weights)), spacing).toFixed(1)}/眼距` : ''));
  row('上身', torso.part, torso.sure, torso.part ? count(torso.part.weights, 0.05) : 0, tTorso, torso.why + (torso.part ? `；最陡 ${steepest(source, torso.part.weights, spacing).toFixed(1)}/眼距` : ''));
  row('眼睛高光', eyes.part, eyes.sure, eyes.part ? count(union(eyes.part.map(e => e.highlight)), 0.5) : 0, tEyes, eyes.why);
  row('头发/衣摆', loose.part, loose.sure, loose.part ? count(union(loose.part.map(l => l.weights)), 0.05) : 0, tLoose, loose.why);
  rows.push({ model: name, part: '(准备)', found: '', sure: '', points: prep.n, ms: tPrep, why: `${prep.groups} 个位置（接缝合并后）；合计 ${total} 毫秒` });

  const marks = face.marks;
  const faceBox = marks ? { cx: marks.midX, cy: marks.eyeMid[1] - 0.2 * marks.spacing, cz: marks.eyeMid[2] - 0.5 * marks.headWidth, half: marks.headWidth * 0.9 } : null;
  const bodyBox = { cx: 0, cy: prep.height * 0.5 + minY(prep), cz: 0, half: prep.height * 0.58 };
  if (face.head.part && faceBox) { draw(source, prep, face.head.part.weights, 'head', name, { ...faceBox, half: faceBox.half * 1.9 }); draw(source, prep, face.head.part.hang, 'hang', name, { ...faceBox, half: faceBox.half * 1.9 }); }
  if (face.cheeks.part && faceBox) draw(source, prep, union(face.cheeks.part.map(c => c.weights)), 'cheeks', name, faceBox, face.cheeks.part.map(c => ({ x: c.center[0], y: c.center[1], z: c.center[2], color: [0, 0, 0] })), true);
  if (torso.part) draw(source, prep, torso.part.weights, 'torso', name, bodyBox);
  if (eyes.part && faceBox) draw(source, prep, union(eyes.part.map(e => e.highlight)), 'eyes', name, { ...faceBox, half: faceBox.half * 0.5, cy: marks.eyeMid[1] }, eyes.part.map(e => ({ x: e.center[0], y: e.center[1], z: e.center[2], color: [0, 120, 0] })), true);
  if (loose.part) { draw(source, prep, union(loose.part.map(l => l.weights)), 'loose', name, bodyBox); draw(source, prep, union(loose.part.map(l => l.hang)), 'loose-hang', name, bodyBox); }
  // A spot: on the left upper arm, halfway to the elbow, a bite a tenth of the arm's length across.
  const arm = source.bone('armLeft'), elbow = source.bone('elbowLeft');
  if (arm >= 0 && elbow >= 0) {
    const a = source.bones[arm].rest, e = source.bones[elbow].rest, mid = a.map((v, i) => (v + e[i]) / 2);
    const r = 0.45 * Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]);
    // the surface point: the model's nearest point to the arm's middle, pushed out in x
    let best = Infinity, at = null;
    for (let g = 0; g < prep.n; g++) { const d = (prep.pos[g * 3] - mid[0]) ** 2 + (prep.pos[g * 3 + 1] - mid[1]) ** 2 + (prep.pos[g * 3 + 2] - mid[2]) ** 2; if (d < best) { best = d; at = [prep.pos[g * 3], prep.pos[g * 3 + 1], prep.pos[g * 3 + 2]]; } }
    const t = performance.now(), spot = findSpot(source, { point: at, radius: r }), tSpot = ms(t);
    row('抓一小块(左上臂)', spot.part, spot.sure, spot.part ? count(spot.part.weights, 0.01) : 0, tSpot, spot.why);
    if (spot.part) draw(source, prep, spot.part.weights, 'spot', name, bodyBox, [{ x: at[0], y: at[1], z: at[2], color: [0, 0, 0] }]);
  }
}
function minY(prep) { let m = Infinity; for (let g = 0; g < prep.n; g++) m = Math.min(m, prep.pos[g * 3 + 1]); return m; }

const pad = (s, n) => { s = String(s); const w = [...s].reduce((k, ch) => k + (ch.charCodeAt(0) > 255 ? 2 : 1), 0); return s + ' '.repeat(Math.max(0, n - w)); };
console.log(['模型', '部位', '结果', '把握', '点数', '毫秒', '说明'].map((h, i) => pad(h, [6, 20, 8, 6, 8, 8, 0][i])).join(''));
for (const r of rows) console.log([r.model, r.part, r.found, r.sure, r.points, r.ms, r.why].map((v, i) => pad(v, [6, 20, 8, 6, 8, 8, 0][i])).join(''));
if (images) console.log(`图在 ${outDir}`);
