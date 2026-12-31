// Before and after the user's pick, as one page: two booth folders (../mood-see/booth.ts, the real small window of a throw-away profile, one
// folder a build), each bundled model with its own card, calm, happy and sad (docs/claude/2026-12-24-calm-face-b.md).
//   node scripts/dev/calm-face/picked.mjs <folder with raw/before and raw/after> [<html file to put under the heading>]
// Writes img/<model>-<state>-<before|after>-<face|body>.png, numbers.json, index.html and look.png (the page as it is seen, for checking it).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const out = path.resolve(process.argv[2]), intro = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : '';
const MODELS = { mumi: 'Mumi', one: 'One', gene: 'Gene' }, STATES = { calm: '平静', happy: '开心', sad: '难过' }, SIDES = { before: '以前', after: '现在（B）' }; // ui-zh-ok: words on a page for the owner, not interface text
const SHAPES = { brow: '困る', smile: 'にっこり', eyes: '笑い' }, BLINK = 'まばたき', OPEN = 'あ', CELL = 320, SHOTS = 8, SECONDS = 12; // ui-zh-ok: MMD morph names inside the model files
const raw = (side, model, state, ext) => path.join(out, 'raw', side, `${model}-${state}.${ext}`);
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(EDGE) ? EDGE : undefined }), page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
fs.mkdirSync(path.join(out, 'img'), { recursive: true });
const numbers = {};
try {
  for (const model of Object.keys(MODELS)) for (const state of Object.keys(STATES)) {
    // The two pictures of a pair are the two moments whose heads point most alike with the eyes open alike and the mouth closed (she looks about in both runs): what differs is
    // the face. The first moment of a run is left out: the mood is still arriving. The numbers are all of every run from its second second on.
    const runs = state === 'calm' ? ['calm', 'calm-2', 'calm-3'] : [state], seen = {};
    for (const side of Object.keys(SIDES)) {
      const rows = [], shots = [];
      for (const run of runs) {
        const got = JSON.parse(fs.readFileSync(raw(side, model, run, 'json'), 'utf8')).rows; rows.push(...got.filter(r => r.t > 2000));
        for (let i = 1; i < SHOTS; i++) { const at = (i + 0.5) / SHOTS * SECONDS * 1000, r = got.reduce((x, y) => Math.abs(y.t - at) < Math.abs(x.t - at) ? y : x); shots.push({ run, i, lids: r.m[BLINK] ?? 0, eyes: r.m[SHAPES.eyes] ?? 0, open: r.m[OPEN] ?? 0, head: r.b.head.slice(3) }); }
      }
      seen[side] = shots; numbers[`${model}-${state}-${side}`] = { ...Object.fromEntries(Object.entries(SHAPES).map(([id, name]) => [id, Math.round(rows.reduce((sum, r) => sum + (r.m[name] ?? 0), 0) / rows.length * 100) / 100])), frames: rows.length };
    }
    let pair = null, best = Infinity;
    for (const p of seen.before) for (const q of seen.after) { const turn = 2 * Math.acos(Math.min(1, Math.abs(p.head.reduce((sum, v, k) => sum + v * q.head[k], 0)))) * 180 / Math.PI, cost = turn + 40 * (p.lids + q.lids + Math.abs(p.eyes - q.eyes) + p.open + q.open); if (cost < best) { best = cost; pair = { before: p, after: q }; } }
    for (const [side, shot] of Object.entries(pair)) {
      numbers[`${model}-${state}-${side}`].shot = `${shot.run} ${shot.i}`;
      const made = await page.evaluate(async ({ data, pick, CELL }) => {
        const i = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))])), h = i.height - CELL;
        const cut = (y, high) => { const c = document.createElement('canvas'); c.width = CELL; c.height = high; c.getContext('2d').drawImage(i, pick * CELL, y, CELL, high, 0, 0, CELL, high); return c.toDataURL('image/png').split(',')[1]; };
        return { body: cut(0, h), face: cut(h, CELL) };
      }, { data: fs.readFileSync(raw(side, model, shot.run, 'png')).toString('base64'), pick: shot.i, CELL });
      for (const [part, data] of Object.entries(made)) fs.writeFileSync(path.join(out, 'img', `${model}-${state}-${side}-${part}.png`), Buffer.from(data, 'base64'));
    }
  }
  fs.writeFileSync(path.join(out, 'numbers.json'), JSON.stringify(numbers, null, 1));
  const cell = (model, state, big = '') => `<td class="${big}"><div class="pair">${Object.entries(SIDES).map(([side, name]) => { const n = numbers[`${model}-${state}-${side}`]; return `<figure><img src="img/${model}-${state}-${side}-face.png" alt="${MODELS[model]} ${STATES[state]} ${name}"><figcaption><b>${name}</b><br>愁眉 ${n.brow.toFixed(2)}，嘴角 ${n.smile.toFixed(2)}，笑眼 ${n.eyes.toFixed(2)}</figcaption></figure>`; }).join('')}</div></td>`; // ui-zh-ok: words on a page for the owner
  const bodies = model => `<div class="bodies">${Object.keys(STATES).flatMap(state => Object.keys(SIDES).map(side => `<figure><img src="img/${model}-${state}-${side}-body.png" alt=""><figcaption>${STATES[state]}，${SIDES[side]}</figcaption></figure>`)).join('')}</div>`; // ui-zh-ok: words on a page for the owner
  fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>平静时的脸，选了 B 以后</title><style>
body{font:16px/1.6 "Microsoft YaHei",sans-serif;margin:0 auto;max-width:1460px;padding:24px;background:#fafaf8;color:#222}h1{font-size:26px;margin:0 0 8px}h2{font-size:20px;margin:30px 0 6px}
table{border-collapse:collapse}th,td{padding:6px;text-align:center;vertical-align:middle}thead th{font-size:18px}.pair{display:flex;gap:4px}figure{margin:0}figcaption{font-size:13px;color:#444;line-height:1.45}
td img{width:290px;height:290px;display:block;border-radius:6px}td.big img{width:320px;height:320px}.bodies{display:flex;gap:6px}.bodies img{width:226px;display:block;border-radius:6px}</style>
<h1>平静时的脸，选了 B 以后</h1>${intro}
<h2>平静</h2><table><tbody>${Object.keys(MODELS).map(m => `<tr><th>${MODELS[m]}</th>${cell(m, 'calm', 'big')}</tr>`).join('')}</tbody></table>
<h2>开心和难过</h2><table><thead><tr><th></th><th>开心</th><th>难过</th></tr></thead><tbody>${Object.keys(MODELS).map(m => `<tr><th>${MODELS[m]}</th>${['happy', 'sad'].map(s => cell(m, s)).join('')}</tr>`).join('')}</tbody></table>
${Object.keys(MODELS).map(m => `<h2>${MODELS[m]}，全身</h2>${bodies(m)}`).join('')}</html>`);
  await page.goto('file:///' + path.join(out, 'index.html').replaceAll('\\', '/')); await page.waitForFunction(() => [...document.images].every(i => i.complete));
  console.log('pictures missing', await page.evaluate(() => [...document.images].filter(i => !i.naturalWidth).length)); await page.screenshot({ path: path.join(out, 'look.png'), fullPage: true });
} finally { await browser.close(); }
console.log(JSON.stringify(numbers)); process.exit(0);
