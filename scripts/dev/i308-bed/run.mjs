// I-308: sheets of her way to bed and her sleeping poses, before / after (./shots.ts). Bundled models only.
//   node scripts/dev/i308-bed/run.mjs <out folder> <jobs.json> [only names]
// jobs: [{ name, w, h, rows: [{ name, crop: 'full' | 'near', ask (Ask without url, w, h), heads? }] }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), only = process.argv.slice(4), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).filter(j => !only.length || only.includes(j.name));
fs.mkdirSync(out, { recursive: true });
const page = await openPage('../i308-bed/shots.ts');
try {
  for (const job of jobs) {
    const rows = [];
    for (const row of job.rows) {
      const r = await page.page.evaluate(a => window.shots(a), { ...row.ask, url: modelUrl(row.ask.model), w: job.w, h: job.h });
      for (const crop of [].concat(row.crop ?? 'near')) rows.push({ name: row.name, images: r.images.map(i => i[crop]), heads: row.heads ?? row.ask.times.map(t => `${t} s`) });
      console.log(job.name, row.name, `slowest frame ${Math.round(r.slowest)} ms`); if (!job.quiet) for (const n of r.notes) console.log('  ', n);
    }
    // Rows of one picture each go side by side.
    const line = job.across ? [...new Set(rows.map(r => r.name.split(' ')[0]))].map(k => { const mine = rows.filter(r => r.name.split(' ')[0] === k); return { name: k, images: mine.flatMap(r => r.images), heads: mine.map(r => r.name.split(' ').slice(1).join(' ')) }; }) : rows;
    fs.writeFileSync(path.join(out, `${job.name}.png`), Buffer.from(await page.page.evaluate(([a, w, h]) => window.sheet(a, w, h), [line, job.w, job.h]), 'base64'));
  }
} finally { await page.close(); }
process.exit(0);
