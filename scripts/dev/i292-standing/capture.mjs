// I-292: renders jobs of ./observe.ts in headless Edge (./page.mjs).
//   node scripts/dev/heavy.mjs --label i292-render -- node scripts/dev/i292-standing/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "name": "...", "model": "gene|mumi|one", "scene", "proposal", "character", "fps", "every", "from", "to", "w", "h", "views" }]
// Writes <out>/<name>-<view>-NNN.jpg and <out>/<name>.json (the numbers of the shown frames).
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from './page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('observe.ts');
try {
  for (const job of jobs) {
    const started = Date.now(), { images, frames } = await page.evaluate(ask => window.standRender(ask), { character: 'neutral', fps: 30, every: 3, w: 300, h: 460, views: ['front'], ...job, url: modelUrl(job.model) });
    images.forEach((shot, i) => { for (const [view, data] of Object.entries(shot)) fs.writeFileSync(path.join(out, `${job.name}-${view}-${String(i).padStart(3, '0')}.jpg`), Buffer.from(data.split(',')[1], 'base64')); });
    fs.writeFileSync(path.join(out, `${job.name}.json`), JSON.stringify({ job, frames }));
    console.log(job.name, images.length, 'shots', Date.now() - started, 'ms');
  }
} finally { await close(); }
process.exit(0);
