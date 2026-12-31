// I-292: a headless Edge page with one bundled entry loaded and only assets/bundled reachable (as https://trial.invalid/): no app, no user profile.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const assets = path.join(root, 'assets/bundled'), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const SOURCES = { gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model/gene.pmx', mumi: 'mumi/model.pmx', one: 'one/one.vrm' };
export const modelUrl = model => `https://trial.invalid/${SOURCES[model]}`;
const noAmmo = { name: 'no-ammo', setup(b) { b.onResolve({ filter: /ammo.*\?url$/ }, () => ({ path: 'unused', namespace: 'noammo' })); b.onLoad({ filter: /.*/, namespace: 'noammo' }, () => ({ contents: 'export default ""' })); } };

/** `plugins`: more esbuild plugins (a before picture swaps one module for what it was). `own`: a folder of models on this machine, served as
 *  https://trial.invalid/own/; `{ outside }`: the same as https://trial.invalid/outside/ (a model that is not ours). */
export async function openPage(entry, plugins = [], own = null) {
  const folders = typeof own === 'string' ? { 'own/': own } : own?.outside ? { 'outside/': own.outside } : {};
  const js = (await build({ plugins: [noAmmo, ...plugins], loader: { '.wasm': 'empty', '.css': 'empty', '.woff2': 'empty' }, entryPoints: [path.join(root, 'scripts/dev/i292-standing', entry)],
    write: false, platform: 'browser', format: 'iife', bundle: true, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text;
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined, args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'] });
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, acceptDownloads: false, permissions: [] });
  await context.route(/^https?:/, async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'trial.invalid') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const name = decodeURIComponent(url.pathname.slice(1)), [at, folder] = Object.entries(folders).find(([start]) => name.startsWith(start)) ?? ['', assets];
    const home = path.resolve(folder), file = path.resolve(home, name.slice(at.length));
    if (!file.startsWith(home + path.sep) || !/\.(png|jpg|jpeg|bmp|tga|pmx|pmd|vrm|vmd|spa|sph|json|f32)$/i.test(file) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  const page = await context.newPage();
  page.on('pageerror', error => console.log('pageerror', String(error.message).slice(0, 300)));
  await page.goto('https://trial.invalid/'); await page.addScriptTag({ content: js });
  return { page, close: () => Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))]) };
}
