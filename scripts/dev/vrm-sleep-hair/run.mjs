// Pictures of her head, standing and asleep (./shots.ts). Headless Edge: no app, no profile, no network.
//   node scripts/dev/vrm-sleep-hair/run.mjs <out.jpg> <file.vrm | one> [--poses side,desk] [--hair on|off] [--times 0.9,26] [--views user,front,back,left,right,top] [--size 420] [--across 46] [--plain: no words over them]
// One row for each way she sleeps; in it, for each time, every view.
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const args = process.argv.slice(2), opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i > 0 ? args[i + 1] : fallback; };
const FROM = { user: 'user', front: [0, 0.5, 1], back: [0, 0.5, -1], left: [1, 0.35, 0.1], right: [-1, 0.35, 0.1], top: [0, 1, 0.02], topfront: [0.3, 1, 0.8] };
const [out, model] = [path.resolve(args[0]), args[1]], size = Number(opt('size', 420)), views = Object.fromEntries(opt('views', 'user,back,left').split(',').map(v => [v, FROM[v]])), times = opt('times', '0.9,26').split(',').map(Number);
fs.mkdirSync(path.dirname(out), { recursive: true });
const own = model === 'one' ? null : { outside: path.dirname(path.resolve(model)) }, page = await openPage('../vrm-sleep-hair/shots.ts', [], own);
try {
  const rows = [];
  for (const pose of opt('poses', 'side,desk').split(',')) {
    const shots = await page.page.evaluate(a => window.heads(a), { url: own ? `https://trial.invalid/outside/${encodeURIComponent(path.basename(model))}` : modelUrl('one'), pose, hair: opt('hair', 'on') === 'on', times, views, size, fps: Number(opt('fps', 30)), across: Number(opt('across', 46)) });
    rows.push(shots.map(s => ({ image: s.image, says: args.includes('--plain') ? '' : `${pose} ${s.t.toFixed(2)} s ${s.view}` })));
  }
  const wrap = Number(opt('wrap', 0)), lines = wrap ? rows.flatMap(r => Array.from({ length: Math.ceil(r.length / wrap) }, (_, i) => r.slice(i * wrap, (i + 1) * wrap))) : rows;
  fs.writeFileSync(out, Buffer.from(await page.page.evaluate(([a, s]) => window.sheet(a, s), [lines, size]), 'base64')); console.log(out);
} finally { await page.close(); }
process.exit(0);
