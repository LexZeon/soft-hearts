// Before and after for the person who decides: one silent film a model (before left, now right, what she feels written under it) and one sheet of stills.
//   node scripts/dev/negative-looks/compare.mjs <out folder> [--models gene,one,mumi] [--view full|small] [--no-film] [--no-sheet]      (headless Edge, bundled models only)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: 'string', default: 'gene,one,mumi' }, view: { type: 'string', default: 'full' }, 'no-film': { type: 'boolean', default: false }, 'no-sheet': { type: 'boolean', default: false } } });
const out = path.resolve(positionals[0]), models = a.models.split(','); fs.mkdirSync(out, { recursive: true });
const SAYS = { calm: '平静', angry: '生气', surprise: '惊讶', cry: '难过', hurt: '委屈' };
const RUNS = [[0, 'calm'], [3, 'angry'], [11, 'calm'], [12.5, 'surprise'], [16.5, 'cry'], [24.5, 'calm'], [26, 'hurt'], [32, 'calm']].map(([t, mood]) => ({ t, mood }));
const { page, close } = await openPage('../negative-looks/in-page.ts');
const save = (name, base64) => { fs.writeFileSync(path.join(out, name), Buffer.from(base64, 'base64')); console.log(name); };
try {
  if (!a['no-film']) for (const model of models) {
    let made; for (const on of [false, true]) made = await page.evaluate(q => window.negative(q), { model, url: modelUrl(model), on, view: a.view, runs: RUNS, film: { from: 2, to: 32.5, fps: 30, keep: true } });
    save(`${model}-${a.view === 'full' ? '近看' : '小窗'}.mp4`, await page.evaluate(q => window.pair(q), { W: made.W, H: made.H, fps: 30, from: 2, heads: ['以前', '现在'], says: RUNS.map(r => ({ t: r.t, text: SAYS[r.mood] })) }));
  }
  if (!a['no-sheet']) {
    const cells = []; for (const model of models) for (const view of ['full', 'small']) for (const [mood, t] of [['angry', 1], ['cry', 2.6], ['surprise', 0.7], ['hurt', 1.2]]) for (const on of [false, true])
      cells.push({ model, view, mood, on, shot: (await page.evaluate(q => window.negative(q), { model, url: modelUrl(model), on, view, runs: [{ t: 0, mood: 'calm' }, { t: 3, mood }], at: [3 + t] })).shots[0] });
    save('静帧总表.png', await page.evaluate(async ({ cells, says }) => {
      const w = 250, tall = { full: 250, small: 381 }, top = 60, g = new OffscreenCanvas(w * 8, top + (cells.length / 16) * (250 + 381)).getContext('2d'); g.fillStyle = '#26313b'; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.textAlign = 'center';
      let y = top; for (let i = 0; i < cells.length; i++) { const c = cells[i], x = i % 8 * w; g.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${c.shot}`)).blob()), x + 1, y + 1, w - (i % 2 ? 6 : 2), tall[c.view] - 2);
        if (i < 8) { g.fillStyle = '#fff'; g.font = '17px "Microsoft YaHei"'; g.fillText(c.on ? '现在' : '以前', x + w / 2, 52); if (i % 2 === 0) { g.font = '21px "Microsoft YaHei"'; g.fillText(says[c.mood], x + w, 25); } } if (i % 8 === 7) y += tall[c.view]; }
      const u = new Uint8Array(await (await g.canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, { cells, says: SAYS }));
  }
} finally { await close(); }
process.exit(0);
