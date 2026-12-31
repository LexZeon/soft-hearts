// I-263: the blind left / right pictures for the user, from the shots of ./real-window.ts. Neither the file name nor the picture says which side
// is the new one; only <out>/key.txt does.
//   node scripts/dev/i263-hurt/pairs.mjs <pairs.json> <out folder>
// pairs.json: { "pairs": [{ "name", "title", "before": file, "after": file }], "sheets": [{ "name", "pictures": [{ "label", "file" }] }], "crop": [x, y, w, h] (parts of the picture) }
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openPage } from '../i292-standing/page.mjs';

const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), out = path.resolve(process.argv[3]);
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../i263-hurt/observe.ts');
const data = file => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
async function side(name, title, pictures) {
  const url = await page.evaluate(async ({ title, pictures, crop: [cx, cy, cw, ch] }) => {
    const images = []; for (const p of pictures) { const i = new Image(); i.src = p.src; await i.decode(); images.push(i); }
    const h = 760, w = Math.round(h * (images[0].width * cw) / (images[0].height * ch)), gap = 12, top = title ? 44 : 12, foot = 46;
    const c = document.createElement('canvas'); c.width = gap + images.length * (w + gap); c.height = top + h + foot; const g = c.getContext('2d');
    g.fillStyle = '#e9ebe6'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#222'; g.textAlign = 'center';
    g.font = '22px "Microsoft YaHei", sans-serif'; if (title) g.fillText(title, c.width / 2, 30);
    images.forEach((i, n) => { const x = gap + n * (w + gap); g.fillStyle = '#c3cad6'; g.fillRect(x, top, w, h);
      g.drawImage(i, i.width * cx, i.height * cy, i.width * cw, i.height * ch, x, top, w, h); g.fillStyle = '#222'; g.fillText(pictures[n].label, x + w / 2, top + h + 32); });
    return c.toDataURL('image/png');
  }, { title, pictures: pictures.map(p => ({ label: p.label, src: data(p.file) })), crop: plan.crop ?? [0, 0, 1, 1] });
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
}
try {
  const key = [];
  for (const pair of plan.pairs ?? []) {
    const newLeft = randomInt(2) === 1, left = newLeft ? pair.after : pair.before, right = newLeft ? pair.before : pair.after;
    await side(pair.name, pair.title, [{ label: '左', file: left }, { label: '右', file: right }]);
    key.push(`${pair.name}.png：改后（委屈开关打开）在${newLeft ? '左' : '右'}边`);
  }
  for (const sheet of plan.sheets ?? []) await side(sheet.name, sheet.title, sheet.pictures);
  if (key.length) fs.writeFileSync(path.join(out, 'key.txt'), `${key.join('\n')}\n`);
} finally { await close(); }
process.exit(0);
