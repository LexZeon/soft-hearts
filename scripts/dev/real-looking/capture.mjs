// "看"是真的看: pictures and films of ./observe.ts (headless Edge; only assets/bundled reachable, no app, no profile, no screen of anybody's).
//   node scripts/dev/heavy.mjs --label real-look -- node scripts/dev/real-looking/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "film": "name", "rows": [ask, ...] } | { "sheet": "name", "rows": [ask with "at", ...], "columns": 1 }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../real-looking/observe.ts');
const save = (name, data) => fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'));
try {
  for (const job of jobs) {
    const made = []; for (const row of job.rows) made.push(await page.evaluate(a => window.lookRender(a), { model: 'gene', on: true, ...job.all, ...row, url: modelUrl(row.model ?? job.all?.model ?? 'gene') }));
    console.log(job.film ?? job.sheet, made.map(m => m.kinds.join('>')).join(' | '));
    if (job.film) { save(`${job.film}.mp4`, await page.evaluate(([r, b]) => window.lookFilm(r, b), [made.map(m => m.images), job.bitrate ?? 900_000])); for (const [k, i] of (job.frames ?? []).entries()) made.forEach((m, y) => save(`${job.film}-${k}-${y}.jpg`, m.images[Math.round(i * 30)].split(',')[1])); continue; }
    save(`${job.sheet}.png`, (await page.evaluate(async rows => { const imgs = await Promise.all(rows.map(row => Promise.all(row.map(async src => { const i = new Image(); i.src = src; await i.decode(); return i; }))));
      const w = imgs[0][0].width, h = imgs[0][0].height, c = document.createElement('canvas'); c.width = (w + 6) * imgs[0].length - 6; c.height = (h + 6) * imgs.length - 6; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      imgs.forEach((row, y) => row.forEach((i, x) => g.drawImage(i, x * (w + 6), y * (h + 6)))); return c.toDataURL('image/png'); }, made.map(m => m.images))).split(',')[1]);
  }
} finally { await close(); }
process.exit(0);
