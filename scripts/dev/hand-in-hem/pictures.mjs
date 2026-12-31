// Hand in hem: before and after, side by side, the same moments (docs/claude/2026-12-22-hand-in-hem.md).
//   node scripts/dev/heavy.mjs --label hem-pictures -- node scripts/dev/hand-in-hem/pictures.mjs <out folder> [sheet names, comma separated]
// "Before" is this same tree with src/unbound/joined-hands.ts taken out (it finds no hands, so nothing of it runs): the arms as they were.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), only = process.argv[3]?.split(','); fs.mkdirSync(out, { recursive: true });
const NAMES = { gene: 'Gene', mumi: 'Mumi', one: 'One' }, MOMENTS = [[4, '安静站着'], [10, '听你说'], [13.9, '在想'], [17, '在说'], [25.6, '刚说完'], [31, '说完了']];
const base = { scene: 'chat', character: 'neutral', fps: 30, w: 420, h: 380, times: MOMENTS.map(m => m[0]) }, labels = MOMENTS.map(m => m[1]);
const SHEETS = [];
for (const model of ['gene', 'mumi', 'one']) for (const stance of [false, true]) {
  const where = `${NAMES[model]}-站姿开关${stance ? '开' : '关'}`;
  SHEETS.push({ name: `${where}-手`, labels, asks: [{ ...base, model, stance, views: ['front'] }] }, { name: `${where}-手-侧面`, labels, asks: [{ ...base, model, stance, views: ['side'] }] }, { name: `${where}-全身`, labels, asks: [{ ...base, model, stance, views: ['whole'], w: 320, h: 480 }] });
}
for (const model of ['gene', 'mumi', 'one']) SHEETS.push({ name: `${NAMES[model]}-别的性格-手`, labels: ['活泼·听你说', '活泼·在说', '活泼·说完了', '克制·听你说', '克制·在说', '克制·说完了'],
  asks: [['lively', 5], ['reserved', 23]].map(([character, seed]) => ({ ...base, model, stance: true, character, seed, times: [10, 17, 31], views: ['front'] })) });
// Sad: her waist and chest bend most, so her hands come nearest to her clothes.
const SAD = [[10, '听你说'], [13.9, '在想'], [18, '在说'], [21, '在说'], [25.6, '刚说完'], [31, '说完了']];
for (const model of ['gene', 'mumi', 'one']) for (const view of ['front', 'side']) SHEETS.push({ name: `${NAMES[model]}-难过-手${view === 'side' ? '-侧面' : ''}`, labels: SAD.map(m => m[1]),
  asks: [{ ...base, model, stance: true, mood: 'sad', character: 'lively', seed: 11, times: SAD.map(m => m[0]), views: [view] }] });
const wanted = SHEETS.filter(s => !only || only.some(o => s.name.includes(o)));
const before = { name: 'before', setup(b) { b.onLoad({ filter: /joined-hands\.ts$/ }, () => ({ contents: 'export class JoinedHands { static of() { return null; } }', loader: 'ts' })); } };
const rows = {};
for (const [row, plugins] of [['修之前', [before]], ['修之后', []]]) {
  const { page, close } = await openPage('../hand-in-hem/picture.ts', plugins);
  try { for (const s of wanted) { const shots = []; for (const ask of s.asks) shots.push(...(await page.evaluate(a => window.handPictures(a), { ...ask, url: modelUrl(ask.model) })).map(shot => Object.values(shot)[0])); (rows[s.name] ??= {})[row] = shots; console.log(row, s.name); } } finally { await close(); }
}
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), page = await browser.newPage({ viewport: { width: 3000, height: 1400 } });
for (const s of wanted) {
  const cell = (row, i) => `<figure><img src="${rows[s.name][row][i]}"><figcaption>${row} · ${s.labels[i]}</figcaption></figure>`;
  await page.setContent(`<style>body{margin:0;background:#fff}main{display:inline-grid;grid-template-columns:repeat(${s.labels.length},auto);gap:4px}figure{margin:0;font:18px "Microsoft YaHei",sans-serif;text-align:center}figcaption{padding:3px 0 8px}img{display:block}</style><main>${['修之前', '修之后'].flatMap(row => s.labels.map((_, i) => cell(row, i))).join('')}</main>`);
  await page.locator('main').screenshot({ path: path.join(out, `${s.name}.png`) });
}
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]); process.exit(0);
