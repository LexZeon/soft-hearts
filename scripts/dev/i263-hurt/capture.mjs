// I-263: contact sheets of ./observe.ts (headless Edge; only assets/bundled reachable). One row per job, one column per time.
//   node scripts/dev/heavy.mjs --label i263-look -- node scripts/dev/i263-hurt/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "sheet": "name", "rows": [{ "model", "moment", "on" }], "at": [seconds], "view": "bust|window", "w", "h" }]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../i263-hurt/observe.ts');
try {
  for (const job of jobs) {
    const { sheet, rows, w = 300, h = 300, ...rest } = job, made = [];
    for (const row of rows) made.push(await page.evaluate(ask => window.hurtRender(ask), { view: 'bust', w, h, ...rest, ...row, url: modelUrl(row.model) }));
    const data = await page.evaluate(async ({ made, w, h }) => {
      const c = document.createElement('canvas'); c.width = w * made[0].images.length; c.height = h * made.length; const g = c.getContext('2d');
      for (const [y, row] of made.entries()) for (const [x, src] of row.images.entries()) { const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, x * w, y * h); }
      return c.toDataURL('image/png');
    }, { made, w, h });
    fs.writeFileSync(path.join(out, `${sheet}.png`), Buffer.from(data.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(out, `${sheet}.json`), JSON.stringify(rows.map((row, i) => ({ ...row, notes: made[i].notes })), null, 1));
    console.log(sheet);
  }
} finally { await close(); }
process.exit(0);
