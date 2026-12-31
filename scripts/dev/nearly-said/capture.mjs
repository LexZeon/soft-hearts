// 话到嘴边: contact sheets and films of ./observe.ts (headless Edge; only assets/bundled reachable, no app, no profile).
//   node scripts/dev/heavy.mjs --label nearly-look -- node scripts/dev/nearly-said/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "sheet": "name", "rows": [{ "model", "on", "at": [seconds, ...], ... }], "w", "h" }] or [{ "film": "name", "row": {...} }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../nearly-said/observe.ts');
const save = (name, data) => fs.writeFileSync(path.join(out, name), Buffer.from(data.split(',')[1], 'base64'));
try {
  for (const job of jobs) {
    const { sheet, film, rows, row, w = 300, h = 386, ...rest } = job;
    const render = ask => page.evaluate(a => window.nearlyRender(a), { view: 'bust', w, h, seconds: 18, on: true, ...rest, ...ask, url: modelUrl(ask.model) });
    if (film) {
      const made = await render({ film: true, ...row });
      save(`${film}.mp4`, `,${await page.evaluate(a => window.nearlyFilm(a), { images: made.images, w, h, bitrate: job.bitrate ?? 700_000 })}`); save(`${film}.jpg`, made.images[job.poster ?? 0]);
      console.log(film, made.images.length); continue;
    }
    const made = []; for (const one of rows) made.push(await render(one));
    const data = await page.evaluate(async ({ made, w, h }) => {
      const c = document.createElement('canvas'); c.width = w * Math.max(...made.map(m => m.images.length)); c.height = h * made.length; const g = c.getContext('2d');
      for (const [y, one] of made.entries()) for (const [x, src] of one.images.entries()) { const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, x * w, y * h); }
      return c.toDataURL('image/png');
    }, { made, w, h });
    save(`${sheet}.png`, data); console.log(sheet, JSON.stringify(made.map(m => m.notes)));
  }
} finally { await close(); }
process.exit(0);
