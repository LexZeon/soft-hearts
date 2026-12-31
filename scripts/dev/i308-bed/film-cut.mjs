// The recordings of ./film.ts put together: node scripts/dev/i308-bed/film-cut.mjs <list.json> <recordings folder> <out folder>
// list: { films?: [{ out, w, h, mb, scenes: [{ name, sides: [{ label, file, crop, pieces }] }] }], sheets?: [{ out, w, h, size?, rows }] } (./film-cut-page.ts)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url)), [listFile, source, target] = process.argv.slice(2), list = JSON.parse(fs.readFileSync(listFile, 'utf8')); fs.mkdirSync(target, { recursive: true });
const code = (await build({ entryPoints: [path.join(here, 'film-cut-page.ts')], write: false, platform: 'browser', format: 'iife', bundle: true, logLevel: 'warning' })).outputFiles[0].text;
const browser = await chromium.launch({ headless: true, channel: 'msedge' });
// Served from this computer only: a recording is too large to hand over the browser's own channel.
const server = http.createServer((q, r) => { if (q.url === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><body></body>'); } const file = path.join(source, ...decodeURIComponent(q.url).split('/').filter(p => p && p !== '..')); if (!file.endsWith('.mp4') || !fs.existsSync(file)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'video/mp4'); fs.createReadStream(file).pipe(r); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const page = await browser.newPage(); page.on('pageerror', e => console.log('pageerror', e.message)); await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.addScriptTag({ content: code });
for (const s of list.sheets ?? []) { fs.writeFileSync(path.join(target, s.out), Buffer.from(await page.evaluate(a => window.filmCut.sheet(a.rows, a.w, a.h, a.size), s), 'base64')); console.log(s.out); }
for (const f of list.films ?? []) {
  const seconds = f.scenes.reduce((n, s) => n + Math.max(...s.sides.map(x => x.pieces.reduce((k, [a, b]) => k + b - a, 0))), 0), made = await page.evaluate(([a, b]) => window.filmCut.cut(a.scenes, a.w, a.h, b), [f, Math.min(8e6, Math.floor(f.mb * 0.92 * 8 * 2 ** 20 / seconds))]), fd = fs.openSync(path.join(target, f.out), 'w');
  for (let at = 0; at < made.bytes; at += 4_000_000) fs.writeSync(fd, Buffer.from(await page.evaluate(n => window.filmCut.slice(n, 4_000_000), at), 'base64')); fs.closeSync(fd); console.log(f.out, `${made.seconds.toFixed(1)} s`, `${(made.bytes / 2 ** 20).toFixed(1)} MiB`);
}
await browser.close(); server.close(); process.exit(0);
