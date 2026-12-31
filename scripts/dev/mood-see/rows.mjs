// Sheets under each other, small, for looking at many at once: 8 faces (and 4 whole bodies) a row, the file's name before it.
//   node scripts/dev/mood-see/rows.mjs <out.png> <sheet.png> [<sheet.png> ...]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const [to, ...sheets] = process.argv.slice(2);
if (!sheets.length) { console.log('rows.mjs <out.png> <sheet.png> ...'); process.exit(0); }
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined });
try {
  const page = await browser.newPage();
  const made = await page.evaluate(async rows => {
    const S = 170, W = 100, c = document.createElement('canvas'); c.width = 8 * S + 4 * W; c.height = rows.length * (S + 20); const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.font = '15px sans-serif'; g.fillStyle = '#000';
    for (const [y, row] of rows.entries()) {
      const i = await createImageBitmap(new Blob([Uint8Array.from(atob(row.data), x => x.charCodeAt(0))])), h = i.height - 320, at = y * (S + 20) + 20, slot = i.width / 8;
      g.fillText(row.name, 4, at - 5);
      for (let n = 0; n < 8; n++) g.drawImage(i, n * 320, h, 320, 320, n * S, at, S, S);
      for (let n = 0; n < 4; n++) { const wide = Math.min(slot, h * W / S); g.drawImage(i, (n * 2 + 0.5) * slot - wide / 2, 0, wide, h, 8 * S + n * W, at, W, S); }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, sheets.map(f => ({ name: path.basename(f, '.png'), data: fs.readFileSync(f).toString('base64') })));
  fs.writeFileSync(to, Buffer.from(made, 'base64'));
} finally { await browser.close(); }
process.exit(0);
