// T-790 分级倾听: the same-camera comparison on the shared scenario (./scenario.ts), Gene, One and Mumi from assets/bundled, rendered in a
// headless browser page (./observe.ts, bundled here) with nothing but the bundled files reachable. Writes frames, per-frame curves and
// wrist numbers to the folder given (default: this checkout's .local/prototypes/t790-graded; from a worktree, give the main checkout's). Heavy: run it through the gate,
//   node scripts/dev/heavy.mjs --label t790-proto -- node scripts/dev/t790/capture.mjs [out]
// Never a user profile, never the app: a throw-away browser profile inside `out`, removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const out = path.resolve(process.argv[2] ?? path.join(root, '.local/prototypes/t790-graded'));
const framesDir = path.join(out, 'frames');
fs.mkdirSync(framesDir, { recursive: true });
const assets = path.join(root, 'assets/bundled');
const SOURCES = { Gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', One: 'one/one.vrm', Mumi: 'mumi/model.pmx' };
const RUNS = [['off', false], ['absorbed', false], ['absorbed', true], ['calm', false], ['calm', true]];
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const noAmmo = { name: 'no-ammo', setup(b) {
  b.onResolve({ filter: /ammo.*\?url$/ }, () => ({ path: 'unused', namespace: 'noammo' }));
  b.onLoad({ filter: /.*/, namespace: 'noammo' }, () => ({ contents: 'export default ""' }));
} };
const js = (await build({ plugins: [noAmmo], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/t790/observe.ts')],
  write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;

const profile = path.join(out, 'browser-profile-temp');
let context;
const summary = { models: {}, curves: null };
try {
  context = await chromium.launchPersistentContext(profile, { headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined,
    args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'], viewport: { width: 860, height: 540 }, acceptDownloads: false, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'trial.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const file = path.resolve(assets, decodeURIComponent(url.pathname.slice(1)));
    if (!file.startsWith(assets + path.sep) || !/\.(png|jpg|jpeg|bmp|tga|pmx|vrm|vmd|spa|sph)$/i.test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 200)));
  page.on('console', message => { if (message.type() === 'error') console.log('console', message.text().slice(0, 200)); });
  await page.goto('https://trial.invalid/');
  await page.addScriptTag({ content: js });
  const curves = {}; let leanRad = null;
  for (const [name, url] of Object.entries(SOURCES)) {
    const model = summary.models[name] = {};
    for (const [mode, cut] of RUNS) {
      const id = `${name}-${mode}${cut ? '-cut' : ''}`;
      const { images, frames, metadata } = await page.evaluate(args => window.testRun(args), [name, `https://trial.invalid/${url}`, mode, cut]);
      for (const [label, image] of Object.entries(images)) fs.writeFileSync(path.join(framesDir, `${id}-${label}.jpg`), Buffer.from(image.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(framesDir, `${id}.json`), JSON.stringify({ metadata, frames }));
      leanRad = metadata.leanRad;
      const mm = metadata.mmPerUnit, w = i => frames[i].wrist, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * mm;
      let drift = 0; for (let i = 130; i <= 245; i++) drift = Math.max(drift, d(w(i), w(130)));
      model[id] = { wristDrift130to245mm: +drift.toFixed(2), headZ197mm: +(frames[197].head[2] * mm).toFixed(2), images: Object.keys(images).length };
      if (mode !== 'off' && !curves[`${mode}${cut ? '-branch' : ''}`]) curves[`${mode}${cut ? '-branch' : ''}`] = frames.map(f => ({ i: f.i, advance: f.advance, look: f.look, turn: f.turn, lean: f.lean, level: f.level, phase: f.phase, rate: f.rate, signal: f.signal, blocked: f.blocked }));
      console.log(id, JSON.stringify(model[id]));
    }
  }
  summary.curves = Object.keys(curves);
  fs.writeFileSync(path.join(out, 'claude-curves.json'), JSON.stringify({ about: 'T-790 graded listening (Claude), per frame of the shared scenario (60 Hz, i = 0..397): advance = seconds the hand activity advances this frame; look, turn, lean 0..1 (lean × leanRad rad: torso +, head -0.7 of it). From the real WindowListening, not hand-written. "absorbed" reads the scenario\'s absorbed:true at 1.0; "calm" is the same talk with idle sway (0); "-branch": the outside owner takes over at frame 171.', leanRad, variants: curves }, null, 1));
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
} finally {
  if (context) await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
