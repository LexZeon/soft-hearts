// A headless Edge page for her talk moves (docs/claude/2026-12-30-talk-moves.md): one bundled entry, only assets/bundled and the physics runtime
// reachable. No app, no user profile, no window. (../i292-standing/page.mjs with the Ammo runtime let in, so sleeves, skirts and hair move.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const assets = path.join(root, 'assets/bundled'), libs = path.join(root, 'node_modules/three/examples/jsm/libs'), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const SOURCES = { gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', mumi: 'mumi/model.pmx', one: 'one/one.vrm' };
export const modelUrl = model => `https://trial.invalid/${SOURCES[model]}`;
const ammo = { name: 'ammo-url', setup(b) { b.onResolve({ filter: /ammo.*\?url$/ }, args => ({ path: path.basename(args.path).replace('?url', ''), namespace: 'ammo-url' }));
  b.onLoad({ filter: /.*/, namespace: 'ammo-url' }, args => ({ contents: `export default "https://trial.invalid/__libs/${args.path}"` })); } };

export async function openPage(entry, plugins = []) {
  const js = (await build({ plugins: [ammo, ...plugins], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/talk-moves', entry)],
    write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined, args: ['--mute-audio', '--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'] });
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, acceptDownloads: false, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'trial.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const lib = url.pathname.startsWith('/__libs/'), base = lib ? libs : assets, file = path.resolve(base, decodeURIComponent(url.pathname.slice(lib ? 8 : 1)));
    if (!file.startsWith(base + path.sep) || !(lib ? /ammo\.wasm\.(js|wasm)$/ : /\.(png|jpg|jpeg|bmp|tga|pmx|vrm|vmd|spa|sph|json|f32)$/i).test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file, ...(lib ? { contentType: file.endsWith('.js') ? 'text/javascript' : 'application/wasm' } : {}) });
  });
  const page = await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error' || m.text().startsWith('#')) console.log('page:', m.text().slice(0, 300)); });
  await page.goto('https://trial.invalid/'); await page.addScriptTag({ content: js });
  return { page, close: () => Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))]) };
}
