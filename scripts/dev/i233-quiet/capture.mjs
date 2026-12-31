// I-233: contact sheets of ./observe.ts (headless Edge; only assets/bundled reachable), and a small clip.
//   node scripts/dev/heavy.mjs --label i233-look -- node scripts/dev/i233-quiet/capture.mjs <out folder> <jobs.json>
// jobs.json: [{ "sheet": "name", "rows": [{ "model", "on", "scene"? }], "at": [seconds], "view": "bust|window", "w", "h" }
//   or { "clip": "name", "rows": …, "from", "to", "fps", … }: the rows side by side, played in real time into name.mp4 (or .webm) ]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
/** Plays the rows side by side on a canvas at `fps` and records it (runs in the page). */
async function film({ made, w, h, fps, labels }) {
  const c = document.createElement('canvas'), gap = 8, top = labels ? 40 : 0; c.width = w * made.length + gap * (made.length - 1); c.height = h + top; const g = c.getContext('2d');
  const rows = []; for (const row of made) { const images = []; for (const src of row) { const i = new Image(); i.src = src; await i.decode(); images.push(i); } rows.push(images); }
  const draw = n => { g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#333'; g.font = '20px "Microsoft YaHei", sans-serif'; g.textAlign = 'center';
    rows.forEach((r, x) => { g.drawImage(r[n], x * (w + gap), top); if (labels) g.fillText(labels[x], x * (w + gap) + w / 2, 27); }); };
  draw(0); const stream = c.captureStream(fps), chunks = [], rec = new MediaRecorder(stream, { mimeType: ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9'].find(t => MediaRecorder.isTypeSupported(t)), videoBitsPerSecond: 1_800_000 });
  rec.ondataavailable = e => chunks.push(e.data); const done = new Promise(r => { rec.onstop = r; }); rec.start();
  const start = performance.now(); for (let n = 0; n < rows[0].length; n++) { draw(n); const wait = start + (n + 1) * 1000 / fps - performance.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
  rec.stop(); await done;
  return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob(chunks, { type: rec.mimeType.split(';')[0] })); });
}
const { page, close } = await openPage('../i233-quiet/observe.ts');
try {
  for (const job of jobs) {
    const { sheet, clip, labels, from, to, fps = 15, rows, w = 300, h = 300, ...rest } = job, made = [];
    if (clip) { rest.at = Array.from({ length: Math.round((to - from) * fps) }, (_, i) => Math.round((from + i / fps) * 30) / 30); rest.jpeg = true; }
    for (const row of rows) made.push(await page.evaluate(ask => window.quietRender(ask), { view: 'bust', w, h, ...rest, ...row, url: modelUrl(row.model) }));
    if (clip) { const url = await page.evaluate(film, { made: made.map(m => m.images), w, h, fps, labels }); fs.writeFileSync(path.join(out, `${clip}.${url.slice(11, url.indexOf(';'))}`), Buffer.from(url.slice(url.indexOf('base64,') + 7), 'base64')); console.log(clip); continue; }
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
