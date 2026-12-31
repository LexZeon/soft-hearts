// 偷看你，被你抓到了: contact sheets and films of ./observe.ts (headless Edge; only assets/bundled reachable, no app, no profile).
//   node scripts/dev/heavy.mjs --label caught-look -- node scripts/dev/caught-looking/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "sheet": "name", "rows": [{ "model", "on", "comes", "at": ["peek+3", ...], ... }], "w", "h" }] or [{ "film": "name", "row": {...} }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../caught-looking/observe.ts');
const render = ask => page.evaluate(a => window.caughtRender(a), { view: 'bust', w: 300, h: 340, seconds: 22, on: true, comes: 5, ...ask, url: modelUrl(ask.model) });
const save = (name, data) => fs.writeFileSync(path.join(out, name), Buffer.from(data.split(',')[1], 'base64'));
try {
  for (const job of jobs) {
    if (job.film) {
      const made = await render({ film: true, ...job.row });
      const data = await page.evaluate(a => window.caughtFilm(a), { images: made.images, w: job.row.w ?? 300, h: job.row.h ?? 340, bitrate: job.bitrate ?? 700_000 });
      save(`${job.film}.mp4`, `,${data}`); if (job.poster !== undefined) save(`${job.film}.jpg`, made.images[job.poster]);
      if (job.frames) for (const k of job.frames) save(`${job.film}-${k}.jpg`, made.images[k]);
      fs.writeFileSync(path.join(out, `${job.film}.json`), JSON.stringify({ notes: made.notes, events: made.events })); console.log(job.film, made.images.length, made.events.join());
      continue;
    }
    const { sheet, rows, w = 300, h = 340, ...rest } = job, made = [];
    for (const row of rows) made.push(await render({ w, h, ...rest, ...row }));
    const data = await page.evaluate(async ({ made, w, h }) => {
      const c = document.createElement('canvas'); c.width = w * Math.max(...made.map(m => m.images.length)); c.height = h * made.length; const g = c.getContext('2d');
      for (const [y, row] of made.entries()) for (const [x, src] of row.images.entries()) { const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, x * w, y * h); }
      return c.toDataURL('image/png');
    }, { made, w, h });
    save(`${sheet}.png`, data); if (job.each) made.forEach((row, y) => row.images.forEach((src, x) => save(`${sheet}-${y}-${x}.png`, src)));
    console.log(sheet, JSON.stringify(made.map(m => ({ events: m.events, notes: m.notes }))));
  }
} finally { await close(); }
process.exit(0);
