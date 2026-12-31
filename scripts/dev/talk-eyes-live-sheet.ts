// A row per folder of talk-eyes-live.mjs pictures (one stage), cropped to her face, every n-th picture from one on.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/talk-eyes-live-sheet.ts <out.png> <window|full> <x,y,w,h as shares of the picture> <first> <step> <count> <scale> <folder> …
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng, type Picture } from '../../tests/helpers/soft-render';
import { row, stack } from './pout-picture';
import { shrink } from './talk-eyes-picture';
const [out, stage, box, first, step, count, scale, ...folders] = process.argv.slice(2), [bx, by, bw, bh] = box.split(',').map(Number);
const crop = (p: Picture): Picture => {
  const x = Math.round(p.width * bx), y = Math.round(p.height * by), w = Math.round(p.width * bw), h = Math.round(p.height * bh), rgba = new Uint8Array(w * h * 4);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) { const s = ((y + v) * p.width + x + u) * 4, d = (v * w + u) * 4, a = p.rgba[s + 3] > 8 ? 1 : 0; for (let c = 0; c < 3; c++) rgba[d + c] = p.rgba[s + c] * a + [154, 160, 171][c] * (1 - a); rgba[d + 3] = 255; }
  return { width: w, height: h, rgba };
};
writeFileSync(out, encodePng(stack(folders.map(folder => { const files = readdirSync(folder).filter(f => f.startsWith(`${stage}-`)).sort(); return row(Array.from({ length: Number(count) }, (_, i) => shrink(crop(decodePng(readFileSync(path.join(folder, files[Math.min(files.length - 1, Number(first) + i * Number(step))])))!), Number(scale)))); }))));
console.log(out);
