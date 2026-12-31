// The films of ./scene.ts (I-318). Headless Edge: no app, no profile, no network.
//   node scripts/dev/heavy.mjs --label spring-film -- node scripts/dev/mmd-spring/make.mjs <out folder> <name> <gene | mumi | file.pmx> [--scenes turn,sit,drag,walk] [--ways stiff,spring,own] [--w 400 --h 600] [--yaw 25] [--close] [--plain: her pictures are not there] [--stills 5] | --sleep
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, SOURCES, openPage } from '../i128-body/page.mjs';

const args = process.argv.slice(2), opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i > 0 ? args[i + 1] : fallback; };
const [out, name, model] = [path.resolve(args[0]), args[1], args[2]], given = !SOURCES[model];
fs.mkdirSync(out, { recursive: true });
const { page, close } = await openPage('../mmd-spring/film.ts', given ? path.dirname(path.resolve(model)) : null);
try {
  const film = args.includes('--sleep') ? await page.evaluate(ask => window.springSleepFilm(ask), { url: given ? `${ORIGIN}/extra/${encodeURIComponent(path.basename(model))}` : `${ORIGIN}/${SOURCES[model]}`, w: Number(opt('w', 420)), h: Number(opt('h', 640)), fps: 60, bitrate: 5_000_000, plain: args.includes('--plain'), keep: [[1, 14], [21, 24], [31, 38]], stills: [6, 9, 12, 16, 23, 31.9, 32.5, 33, 34, 36] }) : await page.evaluate(ask => window.springFilm(ask), { url: given ? `${ORIGIN}/extra/${encodeURIComponent(path.basename(model))}` : `${ORIGIN}/${SOURCES[model]}`, stand: `${ORIGIN}/${SOURCES.gene.replace('model/gene.pmx', 'motions/pose/stand.vmd')}`,
    ways: opt('ways', 'stiff,spring,own').split(','), scenes: opt('scenes', 'turn,sit,drag,walk').split(','), w: Number(opt('w', 400)), h: Number(opt('h', 600)), fps: Number(opt('fps', 60)), bitrate: Number(opt('bitrate', 6_000_000)), yaw: Number(opt('yaw', 25)), close: args.includes('--close'), plain: args.includes('--plain'), stills: Number(opt('stills', 0)) });
  fs.writeFileSync(path.join(out, `${name}.webm`), Buffer.from(film.video, 'base64'));
  for (const s of film.stills) fs.writeFileSync(path.join(out, `${name}-${s.name}.jpg`), Buffer.from(s.image.split(',')[1], 'base64'));
  console.log(name, (fs.statSync(path.join(out, `${name}.webm`)).size / 1e6).toFixed(1), 'MB', film.stills.length, 'stills');
} finally { await close(); }
process.exit(0);
