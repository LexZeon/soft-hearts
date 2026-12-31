// Two booth folders side by side, a picture a character: a row a state, the old look left, the new one right (four faces and four bodies each).
//   node scripts/dev/mood-see/before-after.mjs <old booth folder> <new booth folder> <pictures folder> [--models one,gene,mumi]
// Writes <pictures folder>/before-after-<model>.png, for the owner to look at. Only what the booth drew is in it.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'one,gene,mumi' } } }), [old, now, to] = positionals.map(p => path.resolve(p));
if (!to) { console.log('before-after.mjs <old booth folder> <new booth folder> <pictures folder>'); process.exit(0); }
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const STATES = { calm: '平静', happy: '开心', sad: '难过', upset: '不满（带着委屈）', 'upset-plain': '不满（没有委屈）', longing: '想念你', sleepy: '困', bored: '无聊', shy: '紧张害羞' }, HEADS = ['改前', '改后']; // ui-zh-ok: words in a picture for the owner, not interface text
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), page = await browser.newPage(); fs.mkdirSync(to, { recursive: true });
try {
  for (const model of args.models.split(',')) {
    const rows = Object.entries(STATES).filter(([id]) => [old, now].every(d => fs.existsSync(path.join(d, `${model}-${id}.png`)))).map(([id, name]) => ({ name, both: [old, now].map(d => fs.readFileSync(path.join(d, `${model}-${id}.png`)).toString('base64')) }));
    if (!rows.length) { console.log(`${model}: nothing in both`); continue; }
    const made = await page.evaluate(async ({ rows, heads }) => {
      const S = 200, W = 120, LABEL = 150, HALF = 4 * S + 4 * W, GAP = 24, TOP = 44, c = document.createElement('canvas'); c.width = LABEL + 2 * HALF + GAP; c.height = TOP + rows.length * (S + 6);
      const g = c.getContext('2d'); g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.fillStyle = '#333'; g.textBaseline = 'middle'; g.font = '600 24px "Microsoft YaHei", sans-serif';
      heads.forEach((h, k) => g.fillText(h, LABEL + k * (HALF + GAP) + 8, TOP / 2));
      for (const [y, row] of rows.entries()) {
        const at = TOP + y * (S + 6); g.fillStyle = '#333'; g.font = '600 20px "Microsoft YaHei", sans-serif';
        const [name, more] = row.name.split(/(?=（)/); g.fillText(name, 12, at + S / 2 - (more ? 12 : 0)); if (more) { g.font = '15px "Microsoft YaHei", sans-serif'; g.fillText(more, 6, at + S / 2 + 14); }
        for (const [k, data] of row.both.entries()) {
          const i = await createImageBitmap(new Blob([Uint8Array.from(atob(data), x => x.charCodeAt(0))])), h = i.height - 320, x = LABEL + k * (HALF + GAP);
          for (let n = 0; n < 4; n++) { const from = n * 2; g.drawImage(i, from * 320, h, 320, 320, x + n * S, at, S, S); const cut = Math.min(h, 460), wide = cut * W / S; g.drawImage(i, from * 320 + (320 - wide) / 2, 0, wide, cut, x + 4 * S + n * W, at, W, S); }
        }
      }
      return c.toDataURL('image/png').split(',')[1];
    }, { rows, heads: HEADS });
    fs.writeFileSync(path.join(to, `before-after-${model}.png`), Buffer.from(made, 'base64')); console.log(`before-after-${model}.png: ${rows.length} states`);
  }
} finally { await browser.close(); }
process.exit(0);
