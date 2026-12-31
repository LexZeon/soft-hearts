// I-308 window-inertia: films of her window dragged, off and on, for someone to look at. Headless Edge, bundled models only: no app, no profile.
//   node scripts/dev/heavy.mjs --label inertia-film -- node scripts/dev/window-inertia/make.mjs <out folder> [ids, comma separated]
import fs from 'node:fs';
import path from 'node:path';
import { modelUrl, openPage } from '../i292-standing/page.mjs';

const out = path.resolve(process.argv[2]), only = process.argv[3]?.split(','); fs.mkdirSync(out, { recursive: true });
const OFF = { title: '以前：像挪一张贴纸', ride: false }, ON = { title: '现在：她有分量', ride: true }, size = { w: 340, h: 460, fps: 60, bitrate: 4_000_000 };
const usual = [{ at: 0.6, over: 0.7, dx: 440 }, { at: 2.7, over: 0.7, dx: -440 }], yank = [{ at: 0.6, over: 0.26, dx: 500 }], stills = Array.from({ length: 16 }, (_, i) => 0.5 + i * 0.1);
const LIVELY = { lively: 90, restrained: 20, shy: 25 }, QUIET = { lively: 25, restrained: 85, shy: 75 };
const three = [{ title: '活泼的她', ride: true, who: LIVELY }, { title: '安静的她', ride: true, who: QUIET }, { title: '困着的她', ride: true, A: 0.68 }];
const JOBS = [
  ...['one', 'gene', 'mumi'].flatMap(model => [{ id: `usual-${model}`, model, rows: [OFF, ON], path: usual, seconds: 4.8, wide: 840, left: 20, stills, ...size }, { id: `yank-${model}`, model, rows: [OFF, ON], path: yank, seconds: 3.2, wide: 900, left: 20, stills, ...size }]),
  { id: 'slow-one', model: 'one', rows: [OFF, { ...ON, title: '现在：慢慢挪，她也纹丝不动' }], path: [{ at: 0.4, over: 3.6, dx: 200 }], seconds: 4.4, wide: 600, left: 20, ...size },
  { id: 'updown-one', model: 'one', rows: [OFF, ON], path: [{ at: 0.6, over: 0.35, dx: 0, dy: -200 }, { at: 2.4, over: 0.35, dx: 0, dy: 200 }], seconds: 4.2, wide: 380, left: 20, top: 210, tall: 680, across: true, stills, ...size },
  ...['one', 'gene', 'mumi'].map(model => ({ id: `three-${model}`, model, rows: three, path: yank.map(m => ({ ...m, dx: 150, over: 0.12 })), seconds: 3.4, wide: 480, left: 0, across: true, stills: [...stills, 2.1, 2.4], ...size })),
  ...['one', 'gene', 'mumi'].map(model => ({ id: `face-${model}`, model, rows: three, path: yank, seconds: 3.4, wide: 400, left: 0, across: true, close: true, stills: [0.5, 0.8, 0.95, 1.1, 1.3, 1.5, 1.7, 2, 2.4, 3], ...size, w: 400, h: 440 })),
];
const { page, close } = await openPage('../window-inertia/film.ts');
try {
  for (const { id, ...job } of JOBS.filter(j => !only || only.includes(j.id))) {
    const began = Date.now(), film = await page.evaluate(ask => window.inertiaFilm(ask), { ...job, url: modelUrl(job.model) });
    fs.writeFileSync(path.join(out, `${id}.webm`), Buffer.from(film.video, 'base64')); fs.writeFileSync(path.join(out, `${id}.json`), JSON.stringify(film.numbers));
    film.stills.forEach((s, i) => fs.writeFileSync(path.join(out, `${id}-${String(i).padStart(2, '0')}.jpg`), Buffer.from(s.image.split(',')[1], 'base64')));
    console.log(id, `${film.width}x${film.height}`, film.stills.length, 'stills', Date.now() - began, 'ms');
  }
} finally { await close(); }
process.exit(0);
