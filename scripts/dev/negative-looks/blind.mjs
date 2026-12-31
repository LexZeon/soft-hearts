// Unlabelled sheets for somebody who does not know the answers (same page as film.mjs; bundled models only).
//   node scripts/dev/negative-looks/blind.mjs <out folder> [--at 0.3,0.7,1.2,2.2,4,6] [--off] [--only angry,sad,...] [--seed 1]
// c01.png … in a shuffled order; the answers go to <out folder>-answers.json, beside it, never inside.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { at: { type: 'string', default: '0.3,0.7,1.2,2.2,4,6' }, off: { type: 'boolean', default: false }, only: { type: 'string' }, models: { type: 'string', default: 'gene,one,mumi' }, seed: { type: 'string', default: '1' }, others: { type: 'boolean', default: true } } });
const out = path.resolve(positionals[0]), at = a.at.split(',').map(Number), T0 = 3; fs.mkdirSync(out, { recursive: true });
let n = +a.seed * 7919; const random = () => { n = (n * 48271) % 2147483647; return n / 2147483647; };
const list = [];
for (const model of a.models.split(',')) {
  for (const [mood, plays] of Object.entries({ angry: ['angry', 'angry', 'angry', 'angry'], sad: ['cry', 'sad', 'cry', 'sad'], surprise: ['surprise', 'surprise', 'surprise', 'surprise'], hurt: ['hurt', 'hurt'] })) if (!a.only || a.only.split(',').includes(mood))
    plays.forEach((play, i) => list.push({ model, mood, play, view: i % 2 ? 'full' : 'small', seed: 11 + 17 * i + +a.seed }));
  for (const mood of ['calm', 'shy', 'happy', 'longing']) list.push({ model, mood, play: mood, view: random() < 0.5 ? 'full' : 'small', seed: 5 + +a.seed });
}
for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
const { page, close } = await openPage('../negative-looks/in-page.ts');
try {
  for (const [i, c] of list.entries()) {
    const made = await page.evaluate(q => window.negative(q), { model: c.model, url: modelUrl(c.model), on: !a.off, view: c.view, runs: [{ t: 0, mood: 'calm' }, { t: T0, mood: c.play }], seed: c.seed, at: at.map(t => T0 + t) });
    const data = await page.evaluate(async ({ shots, W, H, at }) => { const h = 460, w = Math.round(W * h / H), g = new OffscreenCanvas(w * shots.length, h).getContext('2d'); g.font = '14px sans-serif';
      for (let k = 0; k < shots.length; k++) { g.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shots[k]}`)).blob()), k * w, 0, w, h); g.fillStyle = '#fff'; g.fillText(`${at[k]}s`, k * w + 4, 15); }
      const u = new Uint8Array(await (await g.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()); let s = ''; for (let k = 0; k < u.length; k += 32768) s += String.fromCharCode(...u.subarray(k, k + 32768)); return btoa(s); }, { shots: made.shots, W: made.W, H: made.H, at });
    c.id = `c${String(i + 1).padStart(2, '0')}`; fs.writeFileSync(path.join(out, `${c.id}.jpg`), Buffer.from(data, 'base64'));
  }
} finally { await close(); }
fs.writeFileSync(`${out}-answers.json`, JSON.stringify(list, null, 1)); console.log(list.length, 'sheets'); process.exit(0);
