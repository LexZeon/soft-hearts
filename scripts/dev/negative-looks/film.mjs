// The negative looks and surprise, before and after (headless Edge, bundled models or one file; no app, no profile).
//   node scripts/dev/negative-looks/film.mjs <out folder> [--models gene,one,mumi] [--moods angry,...] [--view small|full|face] [--off] [--at 0,0.5,1,...] [--film 8] [--seed n] [--file <a.vrm|.pmx|.pmd not ours: each of --models' characters on it>]
// One sheet a model and mood (times are from the moment it begins), or with --film a silent mp4 of that many seconds from 1 s before it.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'gene,one,mumi' }, moods: { type: 'string', default: 'angry' }, view: { type: 'string', default: 'small' }, off: { type: 'boolean', default: false },
  at: { type: 'string', default: '-0.1,0.4,0.7,1,1.5,2.5,4,6' }, film: { type: 'string' }, seed: { type: 'string' }, name: { type: 'string', default: '' }, chart: { type: 'string' }, file: { type: 'string' } } });
const out = path.resolve(positionals[0]), T0 = 3; fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../negative-looks/in-page.ts', [], { outside: a.file ? path.dirname(path.resolve(a.file)) : null });
page.on('console', m => { if (m.type() === 'error') console.log('page:', m.text().slice(0, 300)); });
try {
  const chart = a.chart ? JSON.parse(fs.readFileSync(a.chart, 'utf8')) : null, at = a.at.split(',').map(Number);
  if (chart) a.models = Object.keys(chart).join(',');
  for (const model of a.models.split(',')) for (const mood of a.moods.split(',')) for (const view of a.view.split(',')) {
    if (chart) at.splice(0, at.length, ...chart[model].map((_, i) => i));
    const began = Date.now(), ask = { model, url: a.file ? `https://trial.invalid/outside/${encodeURIComponent(path.basename(a.file))}` : modelUrl(model), outside: !!a.file, on: !a.off, view, runs: [{ t: 0, mood: 'calm' }, { t: T0, mood }], ...(a.seed ? { seed: +a.seed } : {}), ...(a.film ? { film: { from: T0 - 1, to: T0 + +a.film, fps: 30 } } : { at: at.map(t => (chart ? 2.95 : T0) + t) }), ...(chart ? { chart: chart[model], runs: [{ t: 0, mood: 'calm' }] } : {}) };
    const made = await page.evaluate(q => window.negative(q), ask), name = [model, mood, view, a.off ? 'before' : '', a.name].filter(Boolean).join('-');
    if (a.film) fs.writeFileSync(path.join(out, `${name}.mp4`), Buffer.from(made.film, 'base64'));
    else {
      const data = await page.evaluate(async ({ shots, W, H, at, names }) => { const k = Math.min(1, 1900 / at.length / W * (at.length > 6 ? 2 : 1)), w = Math.round(W * k), h = Math.round(H * k), per = at.length > 6 ? Math.ceil(at.length / 2) : at.length, c = new OffscreenCanvas(w * per, h * Math.ceil(at.length / per)), g = c.getContext('2d');
        for (let i = 0; i < shots.length; i++) { const b = await createImageBitmap(await (await fetch(`data:image/png;base64,${shots[i]}`)).blob()), x = i % per * w, y = Math.floor(i / per) * h; g.drawImage(b, x, y, w, h); g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.fillText(names ? names[i] : `${at[i]}s`, x + 5, y + 16); }
        const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, { shots: made.shots, W: made.W, H: made.H, at, names: chart?.[model].map(c => JSON.stringify({ ...c.expr, ...c.named }).replace(/[{}"]/g, '').slice(0, 60)) }).catch(e => { console.log(String(e).slice(0, 300)); return ''; });
      fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64')); fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ notes: made.notes, names: made.names, ms: made.ms }, null, 1));
    }
    console.log(name, `${((Date.now() - began) / 1000).toFixed(0)}s`, JSON.stringify(made.ms));
  }
} finally { await close(); }
process.exit(0);
