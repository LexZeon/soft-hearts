// One sheet out of many window pictures: each cut to her (its opaque pixels) and set in a grid, on a plain ground.
//   node scripts/dev/hands-over-skirt/sheet.mjs <plan.json> <out.png>
// plan: { title, note, columns: [string], rows: [{ label, cells: [file | null] }], width, height, keep } (`keep`: how much of her height, from the bottom, 1: all).
import fs from 'node:fs';
import { chromium } from 'playwright';

const [plan, out] = process.argv.slice(2), p = JSON.parse(fs.readFileSync(plan, 'utf8')), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const data = file => file && fs.existsSync(file) ? `data:image/${file.endsWith('png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}` : null;
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.setContent('<!doctype html><body style="margin:0"></body>');
await page.evaluate(async ({ title, note, columns, rows, width, height }) => {
  const cut = async src => {
    const image = new Image(); image.src = src; await image.decode(); const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const o = document.createElement('canvas'), w = x1 - x0 + 1, h = y1 - y0 + 1, k = Math.min(width / w, height / h) * 0.98; o.width = width; o.height = height;
    const t = o.getContext('2d'); t.fillStyle = '#dfe3dd'; t.fillRect(0, 0, width, height); t.imageSmoothingQuality = 'high'; t.drawImage(image, x0, y0, w, h, (width - w * k) / 2, height - h * k, w * k, h * k); return o;
  };
  const main = document.createElement('main'); main.style.cssText = 'display:inline-block;padding:24px;background:#fff;font-family:"Microsoft YaHei",sans-serif;color:#222';
  const line = (text, css) => { const e = document.createElement('div'); e.textContent = text; e.style.cssText = css; return e; };
  main.append(line(title, 'font-size:30px;font-weight:600;margin-bottom:14px'));
  const grid = document.createElement('div'); grid.style.cssText = `display:grid;grid-template-columns:110px repeat(${columns.length},${width}px);gap:8px;align-items:center`; main.append(grid);
  grid.append(document.createElement('div'), ...columns.map(c => line(c, `font-size:20px;text-align:center;padding:4px;color:#fff;background:${c.includes('修前') ? '#a85a4a' : '#3f7d5a'}`)));
  for (const { label, cells } of rows) { grid.append(line(label, 'font-size:22px;font-weight:600')); for (const src of cells) grid.append(src ? await cut(src) : document.createElement('div')); }
  main.append(line(note, 'font-size:15px;color:#666;margin-top:14px;white-space:pre-line')); document.body.append(main);
}, { ...p, rows: p.rows.map(r => ({ ...r, cells: r.cells.map(data) })) });
await page.locator('main').screenshot({ path: out }); await browser.close();
