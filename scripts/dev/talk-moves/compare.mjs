// The before / after films: the same body, the same moments, the same camera; left the captured clip as shipped, right her own move. Nothing is
// posed: what plays is what the window plays.
//   node scripts/dev/heavy.mjs --label talk-moves -- node scripts/dev/talk-moves/compare.mjs <out folder> [models]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from './page.mjs';
import { summary } from './summary.mjs';

const out = path.resolve(process.argv[2]), models = (process.argv[3] ?? 'gene,mumi,one').split(','); fs.mkdirSync(out, { recursive: true });
const START = 0.5, EXPLAIN = { old: { clip: 'explain', strength: 0.46 }, move: 'shape' }, UPBEAT = { old: { clip: 'upbeat', strength: 0.58 }, move: 'together' };
const FILMS = [
  { name: '讲解和开心', seconds: 11.2, scenes: [{ at: 0, ...EXPLAIN }, { at: 6.2, ...UPBEAT }] },
  { name: '想一想', seconds: 7, scenes: [{ at: 0, old: { clip: 'explain', strength: 0.3 }, move: 'chin' }] },
  { name: '另一种讲解和开心', seconds: 11.2, scenes: [{ at: 0, ...EXPLAIN, move: 'offer' }, { at: 6.2, ...UPBEAT, move: 'yay' }] },
];
const { page, close } = await openPage('film.ts'), stats = {};
try {
  for (const model of models) for (const { name, seconds, scenes } of FILMS) {
    const r = await page.evaluate(a => window.film(a), { model, url: modelUrl(model), playAt: START, seconds, speaking: scenes.map(s => [START + s.at, START + s.at + 4]), view: 'front', near: true, w: 600, h: 600, fps: 30, film: true, strip: { from: 0.8, to: seconds - 0.5, count: 12, perRow: 12 },
      columns: [{ title: '以前', script: scenes.map(s => ({ at: START + s.at, old: s.old })) }, { title: '现在', script: scenes.map(s => ({ at: START + s.at, move: { id: s.move, side: 'right' } })) }] });
    fs.writeFileSync(path.join(out, `${model}-${name}.mp4`), Buffer.from(r.video, 'base64')); fs.writeFileSync(path.join(out, `${model}-${name}.png`), Buffer.from(r.image, 'base64'));
    stats[`${model}-${name}`] = { old: summary(r.numbers[0]), now: summary(r.numbers[1]) }; console.log(model, name, (r.video.length * 0.75 / 1e6).toFixed(1), 'MB');
  }
} finally { fs.writeFileSync(path.join(out, 'degrees-per-frame.json'), JSON.stringify(stats, null, 1)); await close(); }
process.exit(0);
