// I-078 step 4: pictures and films of her falling asleep, called and woken, before / after.
//   node scripts/dev/heavy.mjs --label asleep -- node scripts/dev/i078-asleep/run.mjs <out folder> <jobs.json>
// jobs: [{ name, title?, ask (shots.ts Ask without url), rows?: 'columns' (a row per column) , names: row names, heads: [per time] }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const page = await openPage('../i078-asleep/shots.ts');
try {
  for (const job of jobs) {
    const started = Date.now(), r = await page.page.evaluate(a => window.shots(a), { ...job.ask, url: modelUrl(job.ask.model) });
    if (job.ask.film) fs.writeFileSync(path.join(out, `${job.name}.webm`), Buffer.from(r.video, 'base64'));
    if (job.ask.times.length) {
      const rows = job.ask.columns.map((_, k) => ({ name: job.names?.[k] ?? String(k), images: r.images.map(row => row[k]) })), h = job.ask.h * (/^(both|bedface)$/.test(job.ask.crop) ? 2 : 1);
      fs.writeFileSync(path.join(out, `${job.name}.png`), Buffer.from(await page.page.evaluate(a => window.sheet(a), { title: job.title ?? '', columns: job.heads ?? job.ask.times.map(t => `${t} 秒`), rows, w: job.ask.w, h }), 'base64'));
    }
    console.log(job.name, `${Math.round((Date.now() - started) / 1000)} s`); for (const [i, row] of r.notes.entries()) console.log(' ', job.ask.times[i], row.join(' | '));
  }
} finally { await page.close(); }
process.exit(0);
