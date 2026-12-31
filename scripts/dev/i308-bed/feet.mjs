// Her feet as she kneels and gets up, before / after, drawn for real in a headless page (./shots.ts), close on them (docs/claude/2026-12-30-foot-turn.md).
//   node scripts/dev/i308-bed/feet.mjs <out folder> <src/stage/sleep-feet.ts as it was> [gene,mumi,one] [sheet|film] [front|beside]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { modelUrl, openPage, root } from '../i292-standing/page.mjs';

const [target, was, who = 'gene,mumi,one', kind = 'film', from = 'front'] = process.argv.slice(2), out = path.resolve(target), W = kind === 'film' ? 640 : 300, H = W * 0.75; fs.mkdirSync(out, { recursive: true });
// The layer as it was, given this frame's numbers the way it was called then.
const before = { name: 'before', setup(b) { b.onLoad({ filter: /[\\/]stage[\\/]sleep-feet\.ts$/ }, () => ({ loader: 'ts', resolveDir: path.join(root, 'src/stage'),
  contents: `${fs.readFileSync(path.resolve(was), 'utf8').replace('export function feetOnFloor(', 'function wasOnFloor(')}\nexport const feetOnFloor = (rig: any, progress: number, remember: any) => { if (progress > 0.02) wasOnFloor(rig, remember); };` })); } };
const DOWN = kind === 'film' ? [2, 6.5] : [3, 4.95], UP = kind === 'film' ? [23.5, 30] : [25.5, 28.4], FPS = kind === 'film' ? 30 : 8, times = [DOWN, UP].flatMap(([a, b]) => Array.from({ length: Math.round((b - a) * FPS) + 1 }, (_, i) => a + i / FPS));
const cutter = (await build({ entryPoints: [path.join(path.dirname(fileURLToPath(import.meta.url)), 'feet-page.ts')], write: false, platform: 'browser', format: 'iife', bundle: true, logLevel: 'warning' })).outputFiles[0].text;
for (const model of who.split(',')) {
  const sides = [];
  for (const plugins of [[before], []]) { const page = await openPage('../i308-bed/shots.ts', plugins); try {
    const r = await page.page.evaluate(a => window.shots(a), { model, url: modelUrl(model), on: true, depthM: 4.4, xM: 0.3, phases: [[0, 'awake'], [1, 'falling-asleep'], [14, 'asleep'], [16, 'awake']], times, bed: ['side', 'desk'], w: W, h: H, close: 260, ...(from === 'beside' ? { beside: 1.7 } : {}), focus: 'ankles', fps: 30 });
    sides.push(r.images.map(i => i.near)); sides.notes = r.notes; } finally { await page.close(); } }
  const page = await openPage('../i308-bed/shots.ts'); try { await page.page.addScriptTag({ content: cutter });
    const heads = sides.notes.map(n => /^(t\S+) \S+ (p\S+)/.exec(n).slice(1).join(' '));
    fs.writeFileSync(path.join(out, `${model}-${from}.${kind === 'film' ? 'mp4' : 'png'}`), Buffer.from(await page.page.evaluate(([a, b, c, w, h, k]) => k === 'film' ? window.feet.film([a, b], w, h, 15) : window.sheet(Array.from({ length: Math.ceil(c.length / 8) * 2 }, (_, i) => { const at = (i >> 1) * 8, cut = l => l.slice(at, at + 8); return { name: i % 2 ? '现在' : '以前', images: cut(i % 2 ? b : a), heads: cut(c) }; }), w, h), [sides[0], sides[1], heads, W, H, kind]), 'base64')); // ui-zh-ok: words on a developer picture
    console.log(model, sides[0].length, 'pictures');
  } finally { await page.close(); }
}
process.exit(0);
