// 表演层 step 1: before/after renders of Gene, One and Mumi (assets/bundled) on the same scripts the Gene frame tests play, rendered in a
// headless browser page (./observe.ts, bundled here) with nothing but the bundled files reachable. Writes frames, per-frame numbers, a compare
// page (left before, right after, a frame slider) and key-frame PNGs to the folder given (default: this checkout's
// .local/prototypes/performance-step1; from a worktree, give the main checkout's). Heavy: run it through the gate,
//   node scripts/dev/heavy.mjs --label perf-step1 -- node scripts/dev/perf-step1/capture.mjs [out]
// Never a user profile, never the app: a throw-away browser profile inside `out`, removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const out = path.resolve(process.argv[2] ?? path.join(root, '.local/prototypes/performance-step1'));
const framesDir = path.join(out, 'frames'), keyDir = path.join(out, 'key-frames');
fs.mkdirSync(framesDir, { recursive: true }); fs.mkdirSync(keyDir, { recursive: true });
const assets = path.join(root, 'assets/bundled');
const SOURCES = { Gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', One: 'one/one.vrm', Mumi: 'mumi/model.pmx' };
const SCENES = ['idle', 'smile-laugh', 'look', 'speech'];
const KEYS = { idle: [90, 180, 270, 345], 'smile-laugh': [60, 95, 205, 250], look: [140, 165, 190, 240], speech: [50, 75, 145, 205] };
const LABEL = { idle: '待机 6 秒', 'smile-laugh': '暖笑（0.5 秒）然后大笑（3 秒）', look: '转头看你（先看左边的鼠标 2.5 秒，再看你）', speech: '说一句话时的表演（0.2 秒大笑，1.2 秒开口；声音提前 0.5 秒告知）' };
const EVERY = 5;
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const noAmmo = { name: 'no-ammo', setup(b) {
  b.onResolve({ filter: /ammo.*\?url$/ }, () => ({ path: 'unused', namespace: 'noammo' }));
  b.onLoad({ filter: /.*/, namespace: 'noammo' }, () => ({ contents: 'export default ""' }));
} };
const js = (await build({ plugins: [noAmmo], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/perf-step1/observe.ts')],
  write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;

const profile = path.join(out, 'browser-profile-temp');
const index = { scenes: SCENES, labels: LABEL, every: EVERY, models: {}, keys: KEYS };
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
    if (!file.startsWith(assets + path.sep) || !/\.(png|jpg|jpeg|bmp|tga|pmx|vrm|vmd|spa|sph)$/i.test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  const page = context.pages()[0] ?? await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 300)));
  page.on('console', message => { if (message.type() === 'error') console.log('console', message.text().slice(0, 300)); });
  await page.goto('https://trial.invalid/');
  await page.addScriptTag({ content: js });
  for (const [name, url] of Object.entries(SOURCES)) {
    index.models[name] = {};
    for (const sceneName of SCENES) {
      const pair = {};
      for (const on of [false, true]) {
        const id = `${name}-${sceneName}-${on ? 'after' : 'before'}`;
        const { images, frames, metadata } = await page.evaluate(args => window.perfRun(args), [name, `https://trial.invalid/${url}`, sceneName, on, EVERY]);
        for (const image of images) for (const view of ['close', 'full']) fs.writeFileSync(path.join(framesDir, `${id}-${view}-${String(image.i).padStart(3, '0')}.jpg`), Buffer.from(image[view].split(',')[1], 'base64'));
        fs.writeFileSync(path.join(framesDir, `${id}.json`), JSON.stringify({ metadata, frames }));
        pair[on ? 'after' : 'before'] = { images: images.map(image => image.i), frames: frames.length };
        // The goals handed to her body (deg; hips mm) and her centre's side-to-side (mm), for the page's chart.
        curves[id] = { headPitch: frames.map(f => r3(f.goal.head.pitch * DEG)), headRoll: frames.map(f => r3(f.goal.head.roll * DEG)), chestPitch: frames.map(f => r3(f.goal.torso.pitch * DEG)),
          chestYaw: frames.map(f => r3(f.goal.torso.yaw * DEG)), chestRoll: frames.map(f => r3(f.goal.torso.roll * DEG)), hipsMm: frames.map(f => r3(f.goal.lateral * 1000)),
          smile: frames.map(f => r3(f.goal.smile)), eyes: frames.map(f => r3(f.goal.eyes)), mouthA: frames.map(f => r3(f.goal.a)), centreMm: frames.map(f => r3(f.centre[0] - frames[0].centre[0])) };
        console.log(id, images.length, 'images');
      }
      index.models[name][sceneName] = pair;
      // Key frames: before | after side by side, one PNG each.
      for (const i of KEYS[sceneName]) {
        const read = side => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(framesDir, `${name}-${sceneName}-${side}-close-${String(i).padStart(3, '0')}.jpg`)).toString('base64');
        const png = await page.evaluate(async ([a, b, label]) => {
          const load = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
          const [l, r] = await Promise.all([load(a), load(b)]), c = document.createElement('canvas');
          c.width = l.width + r.width + 6; c.height = l.height + 28;
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          g.drawImage(l, 0, 28); g.drawImage(r, l.width + 6, 28);
          g.fillStyle = '#222'; g.font = '16px sans-serif'; g.fillText('之前', 8, 20); g.fillText('之后（表演层）', l.width + 14, 20); g.fillText(label, c.width - 170, 20);
          return c.toDataURL('image/png');
        }, [read('before'), read('after'), `${name} · ${(i / 60).toFixed(2)} s`]);
        fs.writeFileSync(path.join(keyDir, `${name}-${sceneName}-${String(i).padStart(3, '0')}.png`), Buffer.from(png.split(',')[1], 'base64'));
      }
    }
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1));
  fs.copyFileSync(path.join(root, 'scripts/dev/perf-step1/compare.html'), path.join(out, 'compare.html'));
  fs.writeFileSync(path.join(out, 'index.js'), `window.PERF_INDEX = ${JSON.stringify(index)};\nwindow.PERF_CURVES = ${JSON.stringify(curves)};`);
} finally {
  if (context) await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
