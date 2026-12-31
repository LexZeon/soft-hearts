// I-302 round 1 compare page: Gene, Mumi and One (assets/bundled) in every case of ./cases.ts on MEASURE_SCENE, rendered in a headless
// browser page (./observe.ts, bundled here) with nothing but the bundled files reachable. Writes frames, per-frame curves, the numbers
// (copied from numbers.json when ./measure.ts wrote one there) and a compare page (left: today, right: the case; the companion window and
// full screen side by side; a frame slider and play) to the folder given (default: this checkout's .local/motion-style). Heavy: through the gate,
//   node scripts/dev/heavy.mjs --label motion-style-capture -- node scripts/dev/motion-style/capture.mjs [out]
// Never a user profile, never the app: a throw-away browser profile inside `out`, removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const out = path.resolve(process.argv[2] ?? path.join(root, '.local/motion-style'));
const framesDir = path.join(out, 'frames');
fs.mkdirSync(framesDir, { recursive: true });
const assets = path.join(root, 'assets/bundled');
const ALL_SOURCES = { Gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', Mumi: 'mumi/model.pmx', One: 'one/one.vrm' };
// A quick look: a third argument `Gene:today,lively` renders only those (to check the page before the whole run).
const [onlyModel, onlyCases] = (process.argv[3] ?? '').split(':');
const SOURCES = Object.fromEntries(Object.entries(ALL_SOURCES).filter(([name]) => !onlyModel || name === onlyModel));
const CASES = ['today', 'off', 'neutral', 'lively', 'restrained', 'volatile', 'clingy', 'liveliest', 'quietest', 'joinOnly'].filter(id => !onlyCases || onlyCases.split(',').includes(id));
const EVERY = 5;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const noAmmo = { name: 'no-ammo', setup(b) {
  b.onResolve({ filter: /ammo.*\?url$/ }, () => ({ path: 'unused', namespace: 'noammo' }));
  b.onLoad({ filter: /.*/, namespace: 'noammo' }, () => ({ contents: 'export default ""' }));
} };
const js = (await build({ plugins: [noAmmo], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/motion-style/observe.ts')],
  write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;

const profile = path.join(out, 'browser-profile-temp');
const index = { cases: CASES, every: EVERY, models: {}, labels: {} };
const curves = {};
const DEG = 180 / Math.PI, r3 = v => Math.round(v * 1000) / 1000;
let context;
try {
  context = await chromium.launchPersistentContext(profile, { headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined,
    args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'], viewport: { width: 900, height: 600 }, acceptDownloads: false, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'trial.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const file = path.resolve(assets, decodeURIComponent(url.pathname.slice(1)));
    if (!file.startsWith(assets + path.sep) || !/\.(png|jpg|jpeg|bmp|tga|pmx|vrm|vmd|spa|sph|json|f32)$/i.test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 300)));
  page.on('console', message => { if (message.type() === 'error') console.log('console', message.text().slice(0, 300)); });
  await page.goto('https://trial.invalid/');
  await page.addScriptTag({ content: js });
  for (const [name, url] of Object.entries(SOURCES)) {
    index.models[name] = {};
    for (const caseId of CASES) {
      const id = `${name}-${caseId}`;
      const { images, frames, metadata } = await page.evaluate(args => window.styleRun(args), [name, `https://trial.invalid/${url}`, caseId, EVERY]);
      for (const image of images) for (const view of ['win', 'full', 'near']) fs.writeFileSync(path.join(framesDir, `${id}-${view}-${String(image.i).padStart(3, '0')}.jpg`), Buffer.from(image[view].split(',')[1], 'base64'));
      index.models[name][caseId] = { images: images.map(image => image.i), own: metadata.style?.own ?? null, join: metadata.style?.join ?? null };
      curves[id] = { headPitch: frames.map(f => r3(f.goal.head.pitch * DEG)), headYaw: frames.map(f => r3(f.goal.head.yaw * DEG)), headRoll: frames.map(f => r3(f.goal.head.roll * DEG)),
        chestPitch: frames.map(f => r3(f.goal.torso.pitch * DEG)), chestRoll: frames.map(f => r3(f.goal.torso.roll * DEG)), hipsMm: frames.map(f => r3(f.goal.lateral * 1000)),
        smile: frames.map(f => r3(f.goal.smile)), blink: frames.map(f => r3(f.blink)), hz: frames.map(f => r3(f.hz)) };
      console.log(id, images.length, 'images');
    }
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1));
  fs.copyFileSync(path.join(root, 'scripts/dev/motion-style/compare.html'), path.join(out, 'compare.html'));
  const numbers = fs.existsSync(path.join(out, 'numbers.json')) ? fs.readFileSync(path.join(out, 'numbers.json'), 'utf8') : 'null';
  fs.writeFileSync(path.join(out, 'index.js'), `window.STYLE_INDEX = ${JSON.stringify(index)};\nwindow.STYLE_CURVES = ${JSON.stringify(curves)};\nwindow.STYLE_NUMBERS = ${numbers};`);
} finally {
  if (context) await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
