// Her talk moves on the three bundled models: a strip per move, and how far each joint turns per frame.
//   node scripts/dev/heavy.mjs --label talk-moves -- node scripts/dev/talk-moves/moves.mjs <out folder> [models] [moves] [view: front|three|side] [w]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from './page.mjs';
import { summary } from './summary.mjs';

const [outArg, modelsArg = 'gene,mumi,one', movesArg = 'offer,shape,one-thing,chin,find-word,together,yay', view = 'front', wide = '200'] = process.argv.slice(2);
const out = path.resolve(outArg), w = +wide; fs.mkdirSync(out, { recursive: true });
const LONG = { offer: 4.9, shape: 5, 'one-thing': 4.5, chin: 5.2, 'find-word': 5.2, together: 3.9, yay: 3.55 };
const { page, close } = await openPage('film.ts'), stats = {};
try {
  for (const model of modelsArg.split(',')) for (const id of movesArg.split(',')) {
    const r = await page.evaluate(a => window.film(a), { model, url: modelUrl(model), playAt: 3, seconds: 3 + LONG[id] + 1, columns: [{ title: id, move: { id, side: 'right' } }], view, near: w > 250, w, h: Math.round(w * 1.45), fps: 30, strip: { from: 3.2, to: 3.2 + LONG[id], count: 16, perRow: 8 } });
    fs.writeFileSync(path.join(out, `${model}-${id}-${view}.png`), Buffer.from(r.image, 'base64'));
    stats[`${model}-${id}`] = summary(r.numbers[0]); console.log(model, id, JSON.stringify(stats[`${model}-${id}`]));
  }
} finally { fs.writeFileSync(path.join(out, `moves-${view}.json`), JSON.stringify(stats, null, 1)); await close(); }
process.exit(0);
