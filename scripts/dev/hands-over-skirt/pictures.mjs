// Hands over a skirt: before and after, the same moments, on models of this machine (docs/claude/2026-12-28-hands-over-skirt.md).
//   node scripts/dev/hands-over-skirt/pictures.mjs <out folder> <folder of models> <name=file under it, comma separated> [moments: seconds, comma separated] [mood] [after]
// The page and the loop of ../hand-in-hem; "before" is this same tree with src/unbound/hands-on-cloth.ts taken out. `after`: only the new one.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, modelUrl, SOURCES } from '../i292-standing/page.mjs';

const [out, own, names, times = '4,10,13.9,18', mood = '', only = ''] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const before = { name: 'before', setup(b) { b.onLoad({ filter: /hands-on-cloth\.ts$/ }, () => ({ contents: 'export const HANDS_ON_CLOTH = { arm: { reach: 0, ease: 0 } }; export class HandsOnCloth { static of() { return null; } }', loader: 'ts' })); } };
for (const [row, plugins] of only ? [['after', []]] : [['before', [before]], ['after', []]]) {
  const { page, close } = await openPage('../hand-in-hem/picture.ts', plugins, own);
  try {
    for (const entry of names.split(',')) {
      const [name, file] = entry.split('='), url = SOURCES[name] ? modelUrl(name) : `https://trial.invalid/own/${file}`;
      const shots = await page.evaluate(a => window.handPictures(a), { model: name, url, scene: 'chat', stance: true, character: 'neutral', ...(mood ? { mood } : {}), fps: 30, w: 420, h: 480, times: times.split(',').map(Number), views: ['whole', 'front', 'side'] });
      shots.forEach((shot, i) => Object.entries(shot).forEach(([view, data]) => fs.writeFileSync(path.join(out, `${name}-${mood || 'calm'}-${times.split(',')[i]}-${view}-${row}.jpg`), Buffer.from(data.split(',')[1], 'base64'))));
      console.log(row, name);
    }
  } finally { await close(); }
}
process.exit(0);
