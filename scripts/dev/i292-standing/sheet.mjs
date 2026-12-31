// I-292: a contact sheet of rendered shots (headless Edge draws it): node sheet.mjs <out.jpg or out.png> <columns> <label=file.jpg>...
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const [out, columns, ...items] = process.argv.slice(2), EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const cells = items.map(item => { const [label, file] = item.split('='); return `<figure><img src="data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}"><figcaption>${label}</figcaption></figure>`; }).join('');
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.setContent(`<style>body{margin:0;background:#fff}main{display:inline-grid;grid-template-columns:repeat(${columns},auto);gap:4px}figure{margin:0;font:13px sans-serif;text-align:center}img{display:block}</style><main>${cells}</main>`);
await page.locator('main').screenshot({ path: path.resolve(out), ...(out.endsWith('.png') ? { type: 'png' } : { type: 'jpeg', quality: 85 }) }); await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); process.exit(0);
