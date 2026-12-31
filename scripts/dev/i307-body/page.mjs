// I-307: a headless Edge page at http://127.0.0.1:47307 (answered by this script's own route, no server): only assets/bundled, the vendored
// Ammo files and one extra model folder are reachable. No app, no profile, no network. (After scripts/dev/i128-body/page.mjs.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const assets = path.join(root, 'assets/bundled'), libs = path.join(root, 'node_modules/three/examples/jsm/libs'), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const ORIGIN = 'http://127.0.0.1:47307';
export const SOURCES = { gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', mumi: 'mumi/model.pmx', one: 'one/one.vrm' };
const ammo = { name: 'ammo-url', setup(b) { b.onResolve({ filter: /ammo.*\?url$/ }, a => ({ path: `/ammo/${path.basename(a.path).replace('?url', '')}`, namespace: 'ammo' })); b.onLoad({ filter: /.*/, namespace: 'ammo' }, a => ({ contents: `export default ${JSON.stringify(a.path)}` })); } };
const TYPES = { js: 'text/javascript', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', json: 'application/json' };

export async function openPage(entry, extra = null) {
  const js = (await build({ plugins: [ammo], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/i307-body', entry)],
    write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"http://127.0.0.1:47307/src/unbound/index.js"' }, logLevel: 'error' })).outputFiles[0].text;
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined, args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, acceptDownloads: false, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname === '/src/unbound/index.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><head></head><body></body>' });
    const name = decodeURIComponent(url.pathname.slice(1)), [base, rest] = name.startsWith('ammo/') ? [libs, name.slice(5)] : name.startsWith('extra/') && extra ? [path.resolve(extra), name.slice(6)] : [assets, name.replace(/^assets\/bundled\//, '')];
    const file = path.resolve(base, rest), ext = path.extname(file).slice(1).toLowerCase();
    if (!file.startsWith(base + path.sep) || !(base === libs ? /^ammo\.wasm\.(js|wasm)$/.test(rest) : /^(png|jpg|jpeg|bmp|tga|pmx|pmd|vrm|vmd|spa|sph|json|f32)$/.test(ext)) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file, contentType: TYPES[ext] ?? 'application/octet-stream' });
  });
  const page = await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.stack ?? error.message).slice(0, 800)));
  page.on('console', m => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
  await page.goto(`${ORIGIN}/src/unbound/index.html`); await page.addScriptTag({ content: js });
  return { page, close: () => Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))]) };
}
