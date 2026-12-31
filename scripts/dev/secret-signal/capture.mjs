// 只有你们懂的暗号: films and stills of her answers on the bundled models (./film.ts), in headless Edge. No app, no profile, no network.
//   node scripts/dev/heavy.mjs --label secret-film -- node scripts/dev/secret-signal/capture.mjs <out folder> [names, comma separated]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), only = process.argv[3]?.split(','); fs.mkdirSync(out, { recursive: true });
const LINE = '收到。过来。', range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s);
const col = (title, model, act, now = {}) => ({ title, model, url: modelUrl(model), act, now, line: act ? LINE : undefined });
const base = { tapAt: 3, seconds: 8, from: 2.6, fps: 30, w: 440, h: 560, zoom: 1.15, aim: 0.8, bitrate: 1_800_000, stills: range(2.8, 10.4, 0.4) };
const JOBS = {
  main: { ...base, columns: [col('没约好（现在）', 'gene'), col('约好了暗号', 'gene', 'hush-pinky')] },
  models: { ...base, columns: ['gene', 'mumi', 'one'].map((m, i) => col(['Gene', 'Mumi', 'One（手指画不出，点头加慢眨眼）'][i], m, 'hush-pinky')) },
  characters: { ...base, columns: [col('害羞的', 'gene', 'hush-pinky', { character: { shy: 80, lively: 40, restrained: 50 } }), col('外向的', 'gene', 'hush-pinky', { character: { shy: 20, lively: 85, restrained: 20 } }), col('克制的', 'gene', 'hush-pinky', { character: { shy: 40, lively: 30, restrained: 85 } })] },
  moods: { ...base, columns: [col('平常', 'gene', 'hush-pinky'), col('困了', 'gene', 'hush-pinky', { A: 0.85 }), col('还委屈着', 'gene', 'hush-pinky', { hurt: true })] },
  close: { ...base, w: 560, h: 560, zoom: 0.6, aim: 0.9, columns: [col('Gene', 'gene', 'hush-pinky'), col('Mumi', 'mumi', 'hush-pinky')] },
  side: { ...base, w: 560, h: 560, zoom: 0.6, aim: 0.9, angle: 50, columns: [col('Gene 侧面', 'gene', 'hush-pinky'), col('Mumi 侧面', 'mumi', 'hush-pinky')] },
};
const { page, close } = await openPage('../secret-signal/film.ts');
page.on('console', m => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
try {
  for (const [name, job] of Object.entries(JOBS)) {
    if (only && !only.includes(name)) continue;
    const { video, stills, told } = await page.evaluate(ask => window.signalFilm(ask), job);
    fs.writeFileSync(path.join(out, `${name}.webm`), Buffer.from(video, 'base64'));
    for (const s of stills) fs.writeFileSync(path.join(out, `${name}-${s.t.toFixed(1)}.jpg`), Buffer.from(s.image, 'base64'));
    console.log(name, JSON.stringify(told));
  }
} finally { await close(); }
process.exit(0);
