// The press-time hair check on the three bundled models in a real (headless, isolated) browser page, with the real hair pictures.
// Run through the gate when the tray says present:  node scripts/dev/heavy.mjs --label hair-press -- node scripts/dev/measure-hair-press-browser.mjs
// Each model and camera side gets a fresh page, so "first" really is the first press of a page. Nothing is read or written outside the repo's bundled assets.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const bundled = path.resolve('assets/bundled');
const dirs = { Gene: 'mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model', Mumi: 'mumi', One: 'one' };
const source = (await build({ entryPoints: ['scripts/dev/hair-press-browser-entry.ts'], write: false, bundle: true, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' })).outputFiles[0].text;
const server = await chromium.launchServer({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined, args: ['--disable-background-networking', '--no-first-run'] });
const browser = await chromium.connect(server.wsEndpoint());
const ctx = await browser.newContext({ viewport: { width: 900, height: 670 }, serviceWorkers: 'block' });
await ctx.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.origin !== 'http://trial.local') return route.abort();
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8>' });
  const file = path.resolve(bundled, '.' + decodeURIComponent(url.pathname));
  return file.startsWith(bundled + path.sep) && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
});
const f = n => n.toFixed(1), med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
try {
  for (const name of ['Gene', 'Mumi', 'One']) for (const yaw of [38, -38]) {
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('page error', e.message.slice(0, 160)));
    await page.goto('http://trial.local/');
    await page.addScriptTag({ content: source });
    const r = await page.evaluate(([n, b, y]) => window.measure(n, b, y), [name, '/' + dirs[name], yaw]);
    const all = [...r.times, ...r.again];
    console.log(`${name} ${yaw > 0 ? '+' : ''}${yaw}: warm-up ${f(r.warm)} ms in the background (longest single slice of main-thread work ${f(r.longestSlice)} ms, ${r.hairMaps} hair textures); first press ${f(r.first)}, median ${f(med(all))}, worst ${f(Math.max(...all))} ms over ${all.length} presses; picture reads during presses ${r.readsDuring}, memory built during presses ${r.buildsDuring}; blocked ${r.blocked}/15; old per-press picture read ${r.legacy.map(f).join('/')} ms`);
    await page.close();
  }
} finally { await ctx.close().catch(() => {}); await server.close(); }
