// The old motions the app plays by itself, on the three bundled models: a strip of moments each, and how far wrists and elbows turn per frame.
//   node scripts/dev/heavy.mjs --label talk-moves -- node scripts/dev/talk-moves/survey.mjs <out folder> [models]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from './page.mjs';
import { summary } from './summary.mjs';

const out = path.resolve(process.argv[2]), models = (process.argv[3] ?? 'gene,mumi,one').split(','); fs.mkdirSync(out, { recursive: true });
const JOBS = [
  { id: 'explain', seconds: 11.2, columns: [{ title: 'explain 0.5', old: { clip: 'explain', strength: 0.5 } }], strip: { from: 4, to: 10.4, count: 24, perRow: 8 } },
  { id: 'consider', seconds: 11.2, columns: [{ title: 'consider 0.3', old: { clip: 'explain', strength: 0.3 } }], strip: { from: 4, to: 10.4, count: 16, perRow: 8 } },
  { id: 'upbeat', seconds: 8.2, columns: [{ title: 'upbeat 0.6', old: { clip: 'upbeat', strength: 0.6 } }], strip: { from: 4, to: 7.5, count: 16, perRow: 8 } },
  { id: 'held', seconds: 9, columns: [{ title: 'stand' }, { title: 'thinking', held: { clip: 'thinking', frame: 90, weight: 0.8 } }, { title: 'sleepy', held: { clip: 'sleepy', frame: 90, weight: 0.8 } }], strip: { from: 8, to: 9, count: 2, perRow: 2 } },
];
const { page, close } = await openPage('film.ts'), stats = {};
try {
  for (const model of models) for (const job of JOBS) {
    const r = await page.evaluate(a => window.film(a), { model, url: modelUrl(model), playAt: 4, speaking: [[3.4, job.seconds - 1]], view: 'front', w: 200, h: 290, fps: 30, ...job });
    fs.writeFileSync(path.join(out, `${model}-${job.id}.png`), Buffer.from(r.image, 'base64'));
    if (job.id !== 'held') { stats[`${model}-${job.id}`] = summary(r.numbers[0]); console.log(model, job.id, JSON.stringify(stats[`${model}-${job.id}`])); } else console.log(model, job.id);
  }
} finally { fs.writeFileSync(path.join(out, 'survey.json'), JSON.stringify(stats, null, 1)); await close(); }
process.exit(0);
